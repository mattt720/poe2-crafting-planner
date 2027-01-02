// The stages of a plan: what it holds on to, one after another, what's left to pay at each and how it gets on from there. What he uses in one is lines.mjs's.
// Works on the plan's graph and only adds up what the engine worked out. Everything here is an average over every way there.
import { isOver } from './rows.mjs';

const KEPT = 0.2; // a stage the plan gets on from, and doesn't lose again, at least this often is one it holds on to
const EXACT = 1e-7; // of the walks still going when it stops adding up
const ROUGH = 1e-4; // the same where only the order of things hangs on it
const LONGEST = 5000; // rounds of adding up, at most
export const [NEW_BASE, DONE] = ['base', 'done'];

const sum = (xs, of = (x) => x) => xs.reduce((all, x) => all + of(x), 0);
const add = (into, key, amount) => into.set(key, (into.get(key) ?? 0) + amount);
const mean = (pairs, of) => sum(pairs, ([n, share]) => share * of(n)) / sum(pairs, ([, share]) => share);
const toGoOf = (n) => n.expectedCost ?? 0;

/**
 * What a move is called here. Whether it takes something off with it hangs on the item, not on what he clicks, so that isn't another move.
 */
export function moveOf(map, n) {
  const move = map.act(n).replace(/ · (replaces|removes) .*$/, '');
  const marked = n.abyssalMark ? [] : (map.out.get(n.key) ?? []).filter(([to]) => to.abyssalMark); // an Essence of the Abyss: the bone on its Mark always comes next, so the two read as one
  return marked.length ? `${move}, then a ${moveOf(map, marked.reduce((a, b) => (b[1] > a[1] ? b : a))[0])}` : move;
}

// ---- What's on an item
const keyOf = (m) => `${m.type}|${m.text}`;
/** The wanted ones on an item, one name for each: any of a choice (`say.choices`) counts as that choice. */
const wantedOn = (n, say) => [...new Set(n.present.map((m) => say.choices.find((keys) => keys.includes(keyOf(m)))?.join() ?? keyOf(m)))].sort();
/** The wanted one that's fractured on it, or ''. It stays whatever happens, so an item that has one is further on than any that hasn't. */
const lockedOn = (n, say) => wantedOn({ present: n.present.filter((m) => n.fractured?.mods.includes(m.text)) }, say).join(';');
/** Where an item is in the plan: what's wanted on it, and which of that is fractured. */
export const stageOf = (n, say) => JSON.stringify([wantedOn(n, say), lockedOn(n, say)]);
/** Whether an item that got from one of these to the other is nearer: something more is on it with nothing lost, or something wanted got fractured. */
function isNearer(from, to) {
  const [[had, wasLocked], [has, locked]] = [from, to].map((stage) => JSON.parse(stage));
  return locked !== wasLocked ? wasLocked === '' : has.length > had.length && had.every((one) => has.includes(one));
}

/** Whether an item at one of these has all that the other has, and the same fractured if that's fractured. */
function isPartOf(some, all) {
  const [[has, locked], [whole, wholeLocked]] = [some, all].map((stage) => JSON.parse(stage));
  return (locked === '' || locked === wholeLocked) && has.every((one) => whole.includes(one));
}

// ---- Walking the plan
/** The ways on from a state. The bone on the lord's Mark is part of the move that put the Mark on, like `moveOf` says it, so an item in between is only met where he's holding one. */
const waysOn = ({ out }, n) => out.get(n.key).flatMap(([to, p]) => (to.abyssalMark && !n.abyssalMark ? out.get(to.key).map(([next, q]) => [next, p * q]) : [[to, p]]));

/**
 * The states of a plan as numbers, so that a walk over thousands of them is quick: the way on from state `i` is `to` and `odds` from `first[i]` up to `first[i + 1]`, and `stays` is
 * how often it's still that one. Getting to the `white` one again is a new base.
 */
function numbered(map, white) {
  const nodes = [...map.nodes.values()];
  const index = new Map(nodes.map((n, i) => [n.key, i]));
  const ways = nodes.map((n) => (n.isGoal ? [] : waysOn(map, n)));
  const first = new Int32Array(nodes.length + 1);
  for (const [i, way] of ways.entries()) first[i + 1] = first[i] + way.length;
  const [to, odds, stays] = [new Int32Array(first.at(-1)), new Float64Array(first.at(-1)), new Float64Array(nodes.length)];
  for (const [i, way] of ways.entries()) for (const [k, [n, p]] of way.entries()) { to[first[i] + k] = index.get(n.key); odds[first[i] + k] = p; if (to[first[i] + k] === i) stays[i] += p; }
  return { nodes, index, first, to, odds, stays, white: index.get(white), stage: nodes.map((n) => (n.isGoal ? DONE : isOver(n) ? NEW_BASE : stageOf(n, map.say))) };
}

/** How often each state comes up from `start` (`Map` of state to share) while it's `inside`, and in what share of walks it leaves for each of the others. Stops when under `exact` of them are still going. */
function walked({ nodes, first, to, odds, stays, white }, start, inside, exact = EXACT) {
  const here = new Uint8Array(nodes.length); // 1 for a state it can come by, 2 for the white base: it can start there, and getting back to it is another base
  const order = [];
  const enter = (i, as = 1) => { here[i] = as; order.push(i); };
  for (const i of start.keys()) if (inside(i)) enter(i, i === white ? 2 : 1);
  for (let at = 0; at < order.length; at++) for (let k = first[order[at]]; k < first[order[at] + 1]; k++) if (!here[to[k]] && to[k] !== white && inside(to[k])) enter(to[k]);
  const [visits, waiting, left] = [new Float64Array(nodes.length), new Float64Array(nodes.length), new Float64Array(nodes.length)];
  for (const [i, share] of start) (here[i] ? waiting : left)[i] += share;
  for (let [round, going] = [0, 1]; going > exact && round < LONGEST; round++) {
    for (const i of order) {
      const now = waiting[i] / (1 - stays[i]);
      if (!now) continue;
      waiting[i] = 0;
      visits[i] += now;
      for (let k = first[i]; k < first[i + 1]; k++) if (to[k] !== i) (here[to[k]] === 1 ? waiting : left)[to[k]] += now * odds[k];
    }
    going = order.reduce((all, i) => all + waiting[i], 0);
  }
  const some = (xs) => new Map([...xs.entries()].filter(([, x]) => x > 0));
  return { visits: some(visits), ends: some(left) };
}

/** The chance to finish from each state without another base. */
function finishing({ nodes, first, to, odds, stays, white }) {
  const wins = Float64Array.from(nodes, (n) => (n.isGoal ? 1 : 0));
  const live = nodes.flatMap((n, i) => (n.isGoal || isOver(n) ? [] : [i])).reverse();
  for (let [round, moved] = [0, 1]; moved > ROUGH && round < LONGEST; round++) {
    moved = 0;
    for (const i of live) {
      let now = 0;
      for (let k = first[i]; k < first[i + 1]; k++) if (to[k] !== white && to[k] !== i) now += odds[k] * wins[to[k]];
      now /= 1 - stays[i];
      moved = Math.max(moved, now - wins[i]);
      wins[i] = now;
    }
  }
  return wins;
}

/**
 * The stages the plan holds on to, out of all it comes by from `start`: what lands while it's still throwing Chaos Orbs, and is gone with the next one, is no stage. Each item is
 * put in the furthest one it's still part of: `plan` with those as its `stage`s, and how often it `comesBy` each item on one base.
 */
function heldOn(plan, start) {
  const { first, to, odds, stage } = plan;
  const isOut = (i) => stage[i] === DONE || stage[i] === NEW_BASE;
  const { visits, ends } = walked(plan, start, (i) => !isOut(i), ROUGH);
  const isGone = (i) => i === plan.white || stage[i] === NEW_BASE;
  const flow = new Map(); // from one stage to the next, and how often
  for (const [i, share] of visits) for (let k = first[i]; k < first[i + 1]; k++) {
    if (stage[to[k]] === stage[i] || isGone(to[k])) continue;
    if (!flow.has(stage[i])) flow.set(stage[i], new Map());
    add(flow.get(stage[i]), stage[to[k]], share * odds[k]);
  }
  const all = [...new Set(stage.filter((s, i) => !isOut(i)))];
  let held = new Set(all);
  const underOf = (one) => all.filter((s) => held.has(s) && isPartOf(s, one)).reduce((a, b) => (a === undefined || isNearer(a, b) ? b : a), undefined) ?? NOTHING;
  for (let before = Infinity; held.size < before;) {
    before = held.size;
    const onwards = (from) => { const on = [...flow.get(from) ?? []].map(([next, x]) => [next === DONE || (held.has(next) && isNearer(from, next)), x]); return sum(on.filter(([is]) => is), ([, x]) => x) / (sum(on, ([, x]) => x) || 1); };
    held = new Set([...held].filter((s) => s === NOTHING || !flow.has(s) || onwards(s) >= KEPT));
  }
  const under = new Map(all.map((s) => [s, underOf(s)]));
  return { ...plan, under: underOf, stage: stage.map((s, i) => (isOut(i) ? s : under.get(s))), comesBy: new Map([...visits, ...ends].filter(([i]) => !isGone(i))) };
}
const NOTHING = JSON.stringify([[], '']);

// ---- How one ends
/** Every wanted one's name, by what `wantedOn` calls it. */
function namesIn({ nodes }, say) {
  const names = new Map();
  for (const m of nodes.flatMap((n) => n.present)) { const [key] = wantedOn({ present: [m] }, say); if (!names.has(key)) names.set(key, new Set()); names.get(key).add(say.mod(m)); }
  return new Map([...names].map(([key, all]) => [key, say.anyOf([...all])]));
}
/** How a stage can end well, likeliest first: how often, what `lands` and what gets fractured (`locks`), how often that one `wins` on this base, and the items `at` that point. */
function endsOf(plan, ends, { stage, wins, names, say }) {
  const [had, wasLocked] = JSON.parse(stage);
  const endOf = ([to, at]) => {
    const [has, locked] = to === DONE ? [wantedOn(plan.nodes[at[0][0]], say), ''] : JSON.parse(to);
    const named = (keys) => keys.map((key) => names.get(key));
    return { stage: to, chance: sum(at, ([, share]) => share), wins: sum(at, ([i, share]) => share * wins[i]), at, lands: named(has.filter((key) => !had.includes(key))), locks: named(locked && locked !== wasLocked ? [locked] : []) };
  };
  const onwards = [...ends].filter(([i, share]) => share > 0 && i !== plan.white && (plan.stage[i] === DONE || (plan.stage[i] !== NEW_BASE && isNearer(stage, plan.stage[i]))));
  return [...Map.groupBy(onwards, ([i]) => plan.stage[i])].map(endOf).sort((x, y) => y.chance - x.chance);
}

// ---- What he can see of one
/** What he can see of an item at a glance: its rarity, which sides have room, which of the others are taken by something he doesn't want, and whether Astrid's Creativity is in it. */
export function lookOf(s, limits) {
  const { n } = s;
  const side = (type, junk, locked, closed = 0) => {
    const most = (limits[n.rarity]?.[type] ?? 0) + (n.fractured?.room === type ? 1 : 0);
    const dead = junk + locked + closed + (n.abyssalMark === type ? 1 : 0);
    return { open: most - dead - n.present.filter((m) => m.type === type).length > 0, dead: dead > 0 };
  };
  const [prefix, suffix] = [side('prefix', s.prefixes, s.lockedPrefixes, n.closed?.prefixes), side('suffix', s.suffixes, s.lockedSuffixes, n.closed?.suffixes)];
  const closed = (n.closed?.prefixes ?? 0) + (n.closed?.suffixes ?? 0) > 0;
  return { rarity: n.rarity, prefix, suffix, closed, isMarked: Boolean(n.abyssalMark), isSocketed: Boolean(n.runeIn), key: [n.rarity, closed, Boolean(n.abyssalMark), Boolean(n.runeIn), prefix.open, suffix.open].join() };
}

// ---- All of them
/** A plan ready to be told in stages: `root` is where it starts, `white` its white base, and `limits` how many affixes it can have, by rarity and side. The same for every item, so it's worth keeping. */
export function planned(map, { root, white, limits }) {
  const bare = numbered(map, white);
  const starts = [root, white].filter((key) => bare.index.has(key)).map((key) => [bare.index.get(key), 1]);
  const plan = { ...heldOn(bare, new Map(starts)), limits };
  return { map, plan, wins: finishing(plan), names: namesIn(plan, map.say) };
}

/**
 * The stages of a `planned` one from the item `at` (`[[key, share]]`) on, the way most finished crafts go: the name of each, what's `on` already, what's left `toGo`, and how it `ends`. The next one
 * starts from exactly how the one before ends. What he holds can be several things, and those that are over are none of it: there's nothing where that's all it can be.
 */
export function stagesOf({ map, plan, wins, names }, at) {
  const rows = [];
  const on = at.map(([key, share]) => [plan.index.get(key), share]).filter(([i]) => ![DONE, NEW_BASE, undefined].includes(plan.stage[i]));
  let start = new Map(on.map(([i, share]) => [i, share / sum(on, ([, x]) => x)]));
  for (let stage = plan.stage[[...start.keys()][0]]; stage !== undefined && stage !== DONE && stage !== NEW_BASE;) {
    const here = stage;
    const ends = endsOf(plan, walked(plan, start, (i) => plan.stage[i] === here).ends, { stage, wins, names, say: map.say });
    const next = ends.reduce((a, b) => (b.wins > (a?.wins ?? -1) ? b : a), undefined);
    const [has, locked] = JSON.parse(stage);
    rows.push({ stage, on: has.map((key) => ({ key, name: names.get(key), fractured: key === locked })), toGo: mean([...start].map(([i, share]) => [plan.nodes[i], share]), toGoOf), ends: ends.map(({ at: to, ...e }) => ({ ...e, followed: e.stage === next.stage })) });
    if (next && next.stage !== DONE) start = new Map(next.at.map(([i, share]) => [i, share / next.chance]));
    stage = next?.stage;
  }
  return rows;
}

const RANK = { normal: 0, magic: 1, rare: 2 };
const MOST = 200; // items a click can stand for. The likeliest are nearly all of it, and he keeps every one with the step
/** The likeliest of these, with shares that add up to 1. */
export function likeliest(at) {
  const some = [...at].sort((a, b) => b[1] - a[1]).slice(0, MOST);
  const all = sum(some, ([, share]) => share);
  return some.map(([key, share]) => [key, share / all]);
}
/**
 * The items this plan comes by that have what the one `at` has, and one wanted affix more, or less where it isn't `on`: each as likely as it's come by on one base. `key` is that
 * affix, side and text. Nothing if it never has that. With all of it on, it's finished, if it can be.
 */
export function itemsWith({ map, plan }, at, key, on) {
  const { say } = map;
  const all = at.map(([from]) => map.nodes.get(from));
  const has = wantedOn(all[0], say).filter((k) => all.every((n) => wantedOn(n, say).includes(k)));
  const [type, text] = key.split('|');
  const [one] = wantedOn({ present: [{ type, text }] }, say);
  const locked = all.every((n) => lockedOn(n, say) === lockedOn(all[0], say)) ? lockedOn(all[0], say) : '';
  const wanted = JSON.stringify([[...new Set([...has.filter((k) => k !== one), ...(on ? [one] : [])])].sort(), !on && locked === one ? '' : locked]);
  const isWanted = (n) => (n.isGoal ? JSON.stringify(wantedOn(n, say)) === JSON.stringify(JSON.parse(wanted)[0]) : !isOver(n) && stageOf(n, say) === wanted); // a finished one doesn't say what's fractured
  const found = [...plan.comesBy].map(([i, share]) => [plan.nodes[i], share]).filter(([n]) => isWanted(n));
  const done = found.filter(([n]) => n.isGoal);
  if (done.length) return likeliest(done.map(([n, share]) => [n.key, share]));
  const sofar = [...Map.groupBy(at, ([from]) => { const n = map.nodes.get(from); return 2 * RANK[n.rarity] + (n.runeIn ? 1 : 0); })];
  const some = sofar.flatMap(([from, mine]) => {
    const can = found.filter(([n]) => RANK[n.rarity] >= Math.floor(from / 2) && (n.runeIn || from % 2 === 0)); // a rare item never gets magic again, and a rune that's in stays
    const all = sum(can, ([, share]) => share);
    return can.map(([n, share]) => [n.key, sum(mine, ([, x]) => x) * share / all]);
  });
  const into = new Map();
  for (const [key, share] of some) add(into, key, share);
  return into.size ? likeliest(into) : undefined;
}
