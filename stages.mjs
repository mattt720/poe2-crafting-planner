// The whole plan at a glance: a row per affix still to land, with what ends it, what's left to pay after each, and the moves it takes by what he's holding.
// Works on the plan's graph and only adds up what the engine worked out. Everything here is an average over every way there, so it costs a second for the biggest.
import { isOver, statesOf } from './rows.mjs';

const CERTAIN = 0.99; // a column that says one move is right for at least this share of its plays
const OFTEN = 0.05; // under this share of a column's plays a move isn't named there, and under it of a row's a column isn't drawn
const COLUMNS = 6;
const OTHERS = 3; // moves named beside the most used one
const HARDLY = 0.01; // an affix on fewer of the items than this is gone from them
const LOOPS = 0.5; // a column that comes back to itself this often is a loop of its own
const KEPT = 0.2; // a stage the plan gets on from, and doesn't lose again, at least this often is one it holds on to
const EXACT = 1e-7; // of the walks still going when it stops adding up
const ROUGH = 1e-4; // the same where only the order of things hangs on it
const LONGEST = 5000; // rounds of adding up, at most
export const [LANDS, LOSES, NEW_BASE, DONE] = ['lands', 'loses', 'base', 'done'];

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
const stageOf = (n, say) => JSON.stringify([wantedOn(n, say), lockedOn(n, say)]);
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
  return { ...plan, stage: stage.map((s, i) => (isOut(i) ? s : under.get(s))), comesBy: new Map([...visits, ...ends].filter(([i]) => !isGone(i))) };
}
const NOTHING = JSON.stringify([[], '']);

// ---- What ends a row
/** Every wanted one's name, by what `wantedOn` calls it. */
function namesIn({ nodes }, say) {
  const names = new Map();
  for (const m of nodes.flatMap((n) => n.present)) { const [key] = wantedOn({ present: [m] }, say); if (!names.has(key)) names.set(key, new Set()); names.get(key).add(say.mod(m)); }
  return new Map([...names].map(([key, all]) => [key, say.anyOf([...all])]));
}
/**
 * What's different from one stage to another, by name: what `lands`, what gets fractured (`locks`), what's gone (`loses`) and what's gone from only some of the items (`risks`). The plan
 * can stop holding on to one that's still there, so `shareWith` says how many of the items have an affix.
 */
function between(from, to, names, shareWith) {
  const [[had, wasLocked], [has, locked]] = [from, to].map((stage) => JSON.parse(stage));
  const named = (keys) => keys.map((key) => names.get(key));
  const left = had.filter((key) => !has.includes(key)).map((key) => [key, shareWith(key)]);
  return { lands: named(has.filter((key) => !had.includes(key))), locks: named(locked && locked !== wasLocked ? [locked] : []), loses: named(left.filter(([, x]) => x <= HARDLY).map(([key]) => key)), risks: named(left.filter(([, x]) => x > HARDLY && x < 1 - HARDLY).map(([key]) => key)) };
}

/**
 * How a row can end: finished or nearer, likeliest first, then worse off, then on a new base. Each has its `chance`, what's left `toGo` after it, how that `change`d,
 * how often it `wins`, which is on this base, and the item `at` that point: every state it could be, with its share. Being worse off is one end, with `each` way there is.
 */
function endsOf(plan, ends, { stage, toGo, wins, names, say }) {
  const [had] = JSON.parse(stage);
  const on = new Map(); // what's wanted on each, read once
  const onIt = (i) => { if (!on.has(i)) on.set(i, wantedOn(plan.nodes[i], say)); return on.get(i); };
  const kindOf = (i) => (i === plan.white || plan.stage[i] === NEW_BASE ? NEW_BASE : plan.stage[i] === DONE ? DONE : isNearer(stage, plan.stage[i]) ? LANDS : LOSES);
  const chanceOf = (at) => sum(at, ([, share]) => share);
  const endOf = (kind, at) => {
    const after = mean(at.map(([i, share]) => [plan.nodes[i], share]), toGoOf);
    const to = plan.stage[at[0][0]];
    const shareWith = (key) => sum(at, ([i, share]) => (onIt(i).includes(key) ? share : 0)) / chanceOf(at);
    return { kind, chance: chanceOf(at), toGo: after, change: after - toGo, wins: sum(at, ([i, share]) => share * wins[i]), at: at.map(([i, share]) => [plan.nodes[i].key, share]), ...(kind === LANDS && { stage: to, ...between(stage, to, names, shareWith) }), ...(kind === DONE && { lands: onIt(at[0][0]).filter((key) => !had.includes(key)).map((key) => names.get(key)) }) };
  };
  /** One way to be worse off: what's gone from the item itself, and what all of these have that wasn't on it. */
  const wayOf = (at) => {
    const [first, ...rest] = at.map(([i]) => onIt(i));
    const named = (keys) => keys.map((key) => names.get(key));
    return { ...endOf(LOSES, at), loses: named(had.filter((key) => !first.includes(key))), lands: named(first.filter((key) => !had.includes(key) && rest.every((x) => x.includes(key)))) };
  };
  const byLoss = (at) => [...Map.groupBy(at, ([i]) => had.filter((key) => !onIt(i).includes(key)).join()).values()];
  const byStage = (at) => [...Map.groupBy(at, ([i]) => plan.stage[i]).values()];
  const likeliest = (xs) => xs.sort((a, b) => b.chance - a.chance);
  const all = Map.groupBy([...ends].filter(([, share]) => share > 0), ([i]) => kindOf(i));
  const some = (kind, make) => (all.has(kind) ? make(all.get(kind)) : []);
  return [
    ...likeliest([...some(DONE, (at) => [endOf(DONE, at)]), ...some(LANDS, (at) => byStage(at).map((mine) => endOf(LANDS, mine)))]),
    ...some(LOSES, (at) => [{ ...endOf(LOSES, at), each: likeliest(byLoss(at).map(wayOf)) }]),
    ...some(NEW_BASE, (at) => [endOf(NEW_BASE, at)]),
  ];
}

// ---- The moves of a row, by what he's holding
/** What he can see of an item at a glance: its rarity, which sides have room, which of the others are taken by something he doesn't want, and whether Astrid's Creativity is in it. */
function lookOf(s, limits) {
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

/** The moves of these states, the most used first, each with its share of their plays and a state it's for (`n`). */
function movesOf(map, states) {
  const all = playsOf(states);
  return [...Map.groupBy(states, (s) => moveOf(map, s.n))].map(([move, mine]) => ({ move, n: mine.reduce((a, b) => (b.visits > a.visits ? b : a)).n, share: playsOf(mine) / all })).sort((a, b) => b.share - a.share);
}
const playsOf = (states) => sum(states, (s) => s.visits);

/** The states with one look. Those with something desecrated that he doesn't want are apart where that takes another move, because he can see that too. */
function byLook(map, states) {
  const halves = [true, false].map((desecrated) => states.filter((s) => s.desecrated > 0 === desecrated)).filter((half) => half.length);
  const mains = halves.map((half) => movesOf(map, half)[0].move);
  return mains.length > 1 && mains[0] !== mains[1] ? halves.map((half, i) => ({ states: half, desecrated: i === 0 })) : [{ states }];
}

/** The columns there could be, one for each look, and those of one rarity that `alike` gives the same put together. */
function columnsOf(map, states, limits, alike) {
  const looks = [...Map.groupBy(states.map((s) => ({ ...s, look: lookOf(s, limits) })), (s) => s.look.key).values()].flatMap((mine) => byLook(map, mine));
  const same = (c, i) => { const [{ rarity, closed, isMarked, isSocketed }, main] = [c.states[0].look, movesOf(map, c.states)[0]]; return alike(main) ? [rarity, closed, isMarked, isSocketed, c.desecrated, main.move].join() : i; };
  return [...Map.groupBy(looks.map((c, i) => ({ ...c, same: same(c, i) })), (c) => c.same).values()].map((all) => {
    const mine = all.flatMap((c) => c.states);
    const [{ rarity, closed, isMarked, isSocketed }] = mine.map((s) => s.look);
    const isShut = (side) => mine.every((s) => s.look[side].open || s.look[side].dead);
    return { rarity, closed, isMarked, isSocketed, desecrated: all[0].desecrated, looks: all.map(({ states: [{ look }] }) => ({ prefix: look.prefix.open, suffix: look.suffix.open })), dead: { prefix: isShut('prefix'), suffix: isShut('suffix') }, states: mine, plays: playsOf(mine), moves: movesOf(map, mine) };
  });
}

/** How the plays of these columns follow each other: `[from][to]`, and `[from].length` columns. */
function flowOf(plan, columns, visits) {
  const of = new Map(columns.flatMap((c, k) => c.states.map((s) => [plan.index.get(s.n.key), k])));
  const flow = columns.map(() => columns.map(() => 0));
  for (const [i, k] of of) for (let e = plan.first[i]; e < plan.first[i + 1]; e++) if (of.has(plan.to[e])) flow[k][of.get(plan.to[e])] += (visits.get(i) ?? 0) * plan.odds[e];
  return flow;
}

/** The columns in the order they come up: the likeliest way in, then each time the one that follows most often on the last. */
function inOrder(columns, flow, starts) {
  const left = new Set(columns.keys());
  const order = [];
  const best = (of) => [...left].reduce((a, b) => (of(b) > of(a) ? b : a));
  while (left.size) {
    const last = order.at(-1);
    const next = last === undefined ? best((k) => starts[k]) : best((k) => flow[last][k] * 1e3 + starts[k] + sum(order, (o) => flow[o][k]));
    order.push(next);
    left.delete(next);
  }
  return order;
}

/** The arrows: whether a column `leads` on to the one after it, and the one way `back` that most of the others take, with how many `rounds` of it there are. */
function arrowsOf(flow, reach) {
  const likeliest = (k) => { const xs = flow[k].map((x, to) => (to === k ? 0 : x)); const most = Math.max(...xs); return most > 0 ? xs.indexOf(most) : undefined; };
  const back = flow.flatMap((from, k) => from.map((x, to) => ({ from: k, to, x }))).filter(({ from, to }) => to < from).reduce((a, b) => (b.x > (a?.x ?? 0) ? b : a), undefined);
  return { leads: (k) => likeliest(k) === k + 1, back: back && back.x >= OFTEN ? { from: back.from, to: back.to, rounds: 1 + back.x / reach[back.to] } : undefined };
}

/** What a row's moves are, by what he's holding: `columns` left to right, the way `back`, and the share of plays that's in none of them (`rest`). */
function columnsIn(plan, map, start, { visits }, inside) {
  const states = statesOf([...visits].map(([i, share]) => [plan.nodes[i], share]).filter(([, share]) => share > 0), map);
  const begins = (some) => sum(some, (s) => start.get(plan.index.get(s.n.key)) ?? 0);
  const all = sum(states, (s) => s.visits);
  const firsts = new Set([...Map.groupBy(states, (s) => moveOf(map, s.n))].filter(([, mine]) => begins(mine) >= OFTEN).map(([move]) => move)); // the first moves of the ways in
  const reachOf = (c) => { const mine = new Set(c.states.map((s) => plan.index.get(s.n.key))); return sum([...walked(plan, start, (i) => inside(i) && !mine.has(i), ROUGH).ends].filter(([i]) => mine.has(i)), ([, share]) => share); };
  const worthDrawing = (alike) => columnsOf(map, states, plan.limits, alike).map((c) => ({ ...c, here: begins(c.states), reach: reachOf(c), share: c.plays / all })).filter((c) => c.share >= OFTEN || c.reach >= OFTEN);
  const exact = worthDrawing((main) => main.share >= CERTAIN);
  const some = exact.length > COLUMNS ? worthDrawing(() => true) : exact; // where there are too many, those that mostly take the same move are one
  const weight = (c) => (c.here >= OFTEN ? 1 : 0) + Math.max(c.share, c.reach); // where he can come in always stays
  const drawn = some.sort((a, b) => weight(b) - weight(a)).slice(0, COLUMNS);
  const found = flowOf(plan, drawn, visits);
  const order = inOrder(drawn, found, drawn.map((c) => c.here));
  const flow = order.map((k) => order.map((to) => found[k][to]));
  const { leads, back } = arrowsOf(flow, order.map((k) => drawn[k].reach));
  const columns = order.map((k, i) => {
    const { states: mine, moves, plays, ...c } = drawn[k];
    const first = (m) => firsts.has(m.move) && begins(mine.filter((s) => moveOf(map, s.n) === m.move)) > 0;
    const [main, ...others] = moves;
    const own = flow[i][i] / plays >= LOOPS ? plays / (plays - flow[i][i]) : undefined;
    const named = others.map((m) => ({ ...m, first: first(m) })).filter((m) => m.share >= OFTEN || m.first).sort((a, b) => b.first - a.first || b.share - a.share).slice(0, OTHERS);
    const isIts = (s) => main.share < CERTAIN || moveOf(map, s.n) === main.move; // the few that need another aren't what the column says he's holding
    const at = mine.flatMap((s) => (isIts(s) && start.has(plan.index.get(s.n.key)) ? [[s.n.key, start.get(plan.index.get(s.n.key))]] : []));
    return { ...c, at: at.length ? likeliest(at) : [], main, others: named.sort((a, b) => b.share - a.share), certain: main.share >= CERTAIN, leads: leads(i), rounds: own };
  });
  return { columns, back, rest: Math.max(0, 1 - sum(columns, (c) => c.share)) };
}

// ---- The rows
/** A plan ready to be told in rows: `root` is where it starts, `white` its white base, and `limits` how many affixes it can have, by rarity and side. The same for every item, so it's worth keeping. */
export function planned(map, { root, white, limits }) {
  const bare = numbered(map, white);
  const starts = [root, white].filter((key) => bare.index.has(key)).map((key) => [bare.index.get(key), 1]);
  const plan = { ...heldOn(bare, new Map(starts)), limits };
  return { map, plan, wins: finishing(plan), names: namesIn(plan, map.say) };
}

/**
 * The rows of a `planned` one from the item `at` (`[[key, share]]`), one per stage it still has to get to. Each follows from exactly how the one above ends in the stage most
 * finished crafts go through, or one he `picked`: `picks` are the ways he asked to see, `[from, to]`. A row says what's `on` already, what's left `toGo`, how it `ends`, and its `columns` of moves.
 */
export function stagesOf({ map, plan, wins, names }, at, picks = []) {
  const rows = [];
  let start = new Map(at.map(([key, share]) => [plan.index.get(key), share]));
  for (let stage = plan.stage[[...start.keys()][0]]; stage !== undefined && stage !== DONE && stage !== NEW_BASE;) {
    const here = stage;
    const inside = (i) => plan.stage[i] === here;
    const walk = walked(plan, start, inside);
    const toGo = mean([...start].map(([i, share]) => [plan.nodes[i], share]), toGoOf);
    const ends = endsOf(plan, walk.ends, { stage, toGo, wins, names, say: map.say });
    const onwards = ends.filter((e) => e.kind === LANDS || e.kind === DONE);
    const picked = onwards.find((e) => picks.some(([from, to]) => from === here && to === e.stage));
    const next = picked ?? onwards.reduce((a, b) => (b.wins > (a?.wins ?? -1) ? b : a), undefined);
    const [has, locked] = JSON.parse(stage);
    rows.push({ stage, on: has.map((key) => ({ name: names.get(key), fractured: key === locked })), toGo, ends: ends.map((e) => ({ ...e, followed: e === next, ...(e === picked && { picked: true }) })), ...columnsIn(plan, map, start, walk, inside) });
    if (next?.kind === LANDS) start = new Map(next.at.map(([key, share]) => [plan.index.get(key), share / next.chance]));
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
