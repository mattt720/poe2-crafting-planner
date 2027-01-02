// Turns the engine's plan, a graph of item states with one best move each, into rows to read: one per kind of item and
// the move the plan makes on it. A row has to fit only the items that move is right for.

const tally = (into, key, amount) => into.set(key, (into.get(key) ?? 0) + amount);
const ranked = (map, total) => [...map].map(([k, x]) => [k, x / total]).sort((a, b) => b[1] - a[1]);
const keyOf = (m) => `${m.type}|${m.text}`;
export const isOver = (n) => /^Start over/.test(n.action ?? '');
/** Whether a fractured modifier keeps something wanted off it for good. What else it has isn't known then. */
export const isDead = (n) => n.fractured?.brick === true;

/** The modifiers this plan can both roll and craft. The two need different moves, so a row has to say which it has. */
function eitherWay(nodes) {
  const all = nodes.flatMap((n) => n.present);
  const rolled = new Set(all.filter((m) => !m.crafted).map(keyOf));
  return new Set(all.filter((m) => m.crafted).map(keyOf).filter((k) => rolled.has(k)));
}

// ---- Fluxes. One turns a resistance into a wanted one, so a resistance that will do is as good as wanted until the item has enough.
const isFlux = (n) => / Flux$/.test(n.action ?? '');
const choicesWith = (m, say) => say.choices.find((keys) => keys.includes(keyOf(m)));
/** The wanted ones it hasn't got, nor another of the choices it could be instead. */
const missing = (n, say) => say.madeByFlux.filter((w) => !n.present.some((m) => m.text === w.text || choicesWith(m, say)?.includes(keyOf({ ...w, type: 'suffix' }))));
/** How many an item needs of these: one of each set of choices. */
const needed = (wanted, say) => new Set(wanted.map((w) => choicesWith({ ...w, type: 'suffix' }, say) ?? w)).size;
const find = (xs, m) => xs.find((x) => x.text === m.text);
/** The resistances on an item that a Flux could start from: not one a bone put there, which nobody knows to work. */
const spares = (n, say) => (n.obstacles ?? []).filter((m) => find(say.standIns, m) && m.text !== n.desecratedObstacle);
/** The desecrated "Fire and Chaos" kind on an item, where a Void Flux could make it the Chaos it lacks. They all share one place (`say.hybrid`). */
const hybrids = (n, say) => (missing(n, say).some((w) => w.text === say.hybrid?.makes) ? (n.obstacles ?? []).filter((m) => m.text === say.hybrid.text) : []);
/** How many of those count as wanted: the plain ones, and all of them. */
const plainly = (n, say) => Math.min(spares(n, say).length, needed(missing(n, say), say) - hybrids(n, say).length);
const counted = (n, say) => plainly(n, say) + hybrids(n, say).length;
const resistances = (n, say) => needed(say.madeByFlux, say) - needed(missing(n, say), say) + counted(n, say);
/** The resistances a move brings that take an item nearer to what's wanted, by name. A Flux itself only changes which it has. */
const nearer = (from, to, say) => (to.isGoal || isFlux(from) ? [] : moreOf(from, to, say));
/** Those that `to` has and `from` hasn't, if it has more of what's wanted or a Flux could start from. */
function moreOf(from, to, say) {
  if (resistances(to, say) <= resistances(from, say)) return [];
  const [had, has] = [from, to].map((n) => [...n.present, ...spares(n, say), ...hybrids(n, say)]);
  had.push(...(from.obstacles ?? []).filter((m) => m.text === say.hybrid?.text)); // it was there, even where Chaos beside it meant it didn't count
  return [...say.madeByFlux, ...say.standIns, ...(say.hybrid ? [say.hybrid] : [])].filter((r) => find(has, r) && !find(had, r)).map((r) => r.label);
}
/** Which of its resistances those are doesn't matter, as they all take the same Flux. */
const spareWords = (count, { standIns, anyOf }) => (count === 0 ? [] : count === standIns.length ? standIns.map((r) => r.label) : [`${count > 1 ? 'two of ' : ''}${anyOf(standIns.map((r) => r.label))}`]);

/** The closed Forgemarks on an item: they say what the next move can be, so a row always names them. */
function closedWords({ closed: { prefixes = 0, suffixes = 0 } = {} }) {
  const some = (count, side) => (count ? [`${count > 1 ? count : 'a'} closed ${side} mark${count > 1 ? 's' : ''}`] : []);
  return [...some(prefixes, 'prefix'), ...some(suffixes, 'suffix')];
}

/** The Mark an Essence of the Abyss puts on, for the bone after it to replace. */
const LORDS_MARK = 'Mark of the Abyssal Lord';

/** The rune that lets an item hold a second crafted modifier. Two items can have the same on them and need another move by whether it's in. */
const SOCKETED = "Astrid's Creativity (socketed)";

/** The choices of which one is enough (`say.choices`) that an item has more than one of: the rest of them are junk. */
const doubles = (n, say) => say.choices.map((keys) => n.present.filter((m) => keys.includes(keyOf(m)))).filter((both) => both.length > 1);

/** What is wanted on an item, by name, with any that can't be changed marked, and any crafted one of `either`. */
function onItem(n, say, either) {
  const marked = (m) => {
    const mark = n.fractured?.mods.includes(m.text) ? 'fractured' : n.desecratedTarget === m.text ? 'desecrated' : m.crafted && either.has(keyOf(m)) ? 'crafted' : '';
    return `${say.mod(m)}${mark && ` (${mark})`}`;
  };
  const both = doubles(n, say);
  const room = n.fractured?.room ? [`+1 ${n.fractured.room === 'prefix' ? 'Prefix' : 'Suffix'} Modifier allowed`] : [];
  return [...room, ...(n.runeIn ? [SOCKETED] : []), ...(n.abyssalMark ? [LORDS_MARK] : []), ...closedWords(n), ...n.present.filter((m) => !both.flat().includes(m)).map(marked), ...both.map((all) => `${all.map(marked).join(' and ')} (only one counts, the rest is junk)`),
    ...spareWords(plainly(n, say), say), ...hybrids(n, say).map(() => `${say.hybrid.label} (desecrated)`)];
}

/** The modifiers of the plan `to` has that `from` hadn't. */
function added(from, to) {
  const left = from.present.map(keyOf);
  return to.present.filter((m) => { const k = left.indexOf(keyOf(m)); if (k >= 0) left.splice(k, 1); return k < 0; });
}
/** Those of them that are wanted: not another of the choices `from` already had one of. */
export const landed = (from, to, say) => added(from, to).filter((m) => !from.present.some((x) => choicesWith(m, say)?.includes(keyOf(x))));

/** What a move did that the craft wants, by name: modifiers that land, resistances that take it `nearer`, ones that get locked in, room for a third, and Astrid's Creativity `socketed`. A Flux that has more to do hasn't landed anything, unless it could take a hybrid or an element: then which it took matters, and Chaos has landed either way. */
function gained(from, to, say) {
  const got = landed(from, to, say).filter((m) => (isFlux(from) ? !counted(to, say) || hybrids(from, say).length > 0 : !find(say.madeByFlux, m)));
  const locked = (to.fractured?.mods ?? []).filter((t) => !from.fractured?.mods.includes(t) && !got.some((m) => m.text === t));
  const roomier = say.room && to.fractured?.room === say.room && !from.fractured?.room;
  return { lands: got.map(say.mod), nearer: nearer(from, to, say), locks: locked.map((text) => say.mod({ text })), room: roomier ? say.room : undefined, socketed: (to.runeIn && !from.runeIn) || undefined };
}
/** The same in words, for a row. `either` names every resistance that would have done as well. */
function gains(from, to, say, either) {
  if (to.isGoal) return ["it's finished"];
  const { lands, nearer: close, locks, room, socketed } = gained(from, to, say);
  return [...(socketed ? ["it's in the socket"] : []), ...(room ? [`it makes room for a third ${room}`] : []), ...lands.map((m) => `${m} lands`), ...(close.length ? [`${either} lands`] : []), ...locks.map((m) => `${m} is fractured`)];
}
/** What it took off, by name: what the craft wants (`loses`), also where a Flux made another wanted one of it, and what a Flux could have started from (`farther`). */
function lost(from, to, say) {
  if (to.isGoal || isDead(to)) return { loses: [], farther: [] };
  const names = landed(to, from, say).map(say.mod);
  return { loses: names, farther: moreOf(to, from, say).filter((label) => !names.includes(label)) };
}
const taken = (from, to, say) => { const { loses, farther } = lost(from, to, say); return [...loses, ...farther]; };
/** Both sides of a move, by name. After a Flux, or where something wanted goes, everything wanted it brings is said, also where that isn't the end of it. */
export function changed(from, to, say) {
  const [got, gone] = [gained(from, to, say), lost(from, to, say)];
  const also = gone.loses.length || isFlux(from) ? landed(from, to, say).map(say.mod).filter((label) => !got.lands.includes(label) && !got.nearer.includes(label)) : [];
  return { ...got, lands: [...got.lands, ...also], ...gone, dead: isDead(to) };
}
/** What's left to pay from a state, and for the time it takes where that counts (pace.mjs): what goes between moves. What he sees is `expectedCost`. */
export const weightLeft = (n) => n.weight ?? n.expectedCost;
/** How many of the things he wants are on it, a choice he has twice counted once. */
const wantedOn = (n, say) => new Set(n.present.map((m) => choicesWith(m, say) ?? keyOf(m))).size;
/**
 * Whether a move gets him nowhere: whatever comes of it takes something wanted off, changes nothing or only changes which wanted resistance he has, and none
 * leaves less to pay than the `toGo` there was. So a Flux that makes one wanted resistance of another, unless the other is the harder one to get.
 */
export const getsNowhere = (from, leads, toGo, say) => leads.every(([to]) => (to === from || isDead(to) || taken(from, to, say).length > 0 || (isFlux(from) && wantedOn(to, say) <= wantedOn(from, say))) && weightLeft(to) >= toGo * (1 - AS_GOOD));

// ---- Telling items apart. Two items that need different moves must never fit the same row, so a row says as little as it can
// get away with: first only how much junk there is, then what is fractured, then what is blocked, then the exact counts.
const AS_GOOD = 0.01; // this much less to pay is no nearer: one resistance is always a hair easier to get than another
const RARE = 0.02; // counts seen in under 2% of a row's uses are left out of it, and fit no row
const TOLD_APART = 0.005; // an item that needs another move is let into a row if it comes up under once per 200 uses of it
const SIDES = ['prefixes', 'suffixes', 'desecrated', 'lockedPrefixes', 'lockedSuffixes'];
const usesOf = (states) => states.reduce((sum, s) => sum + s.visits, 0);
const by = (states, key) => [...Map.groupBy(states, key).values()];
const looks = (s) => JSON.stringify([SIDES.map((k) => s[k]), [...s.blocked].sort()]); // all a row can say of an item
const run = (xs) => { const u = [...new Set(xs)].sort(); return u.length > 1 && u.at(-1) - u[0] === u.length - 1 ? `${u[0]}-${u.at(-1)}` : u.join(','); };
const pair = (p, s) => `${p}P/${s}S`;
const DESECRATED = { 1: 'a prefix desecrated', 2: 'a suffix desecrated', '1,2': 'one desecrated' };

/** The usual counts in these states: the smallest box round every combination seen more than rarely. */
function boxOf(states) {
  const usual = by(states, (s) => SIDES.map((k) => s[k]).join()).filter((same) => usesOf(same) > usesOf(states) * RARE).map(([s]) => s);
  const box = Object.fromEntries(SIDES.map((k) => [k, [Math.min(...usual.map((s) => s[k])), Math.max(...usual.map((s) => s[k]))]]));
  return { usual, box: box.desecrated[0] === 0 && box.desecrated[1] > 0 ? { ...box, desecrated: [0, 2] } : box }; // sometimes desecrated goes unsaid, so it fits either side
}
const inside = (s, box, sides = SIDES) => sides.every((k) => s[k] >= box[k][0] && s[k] <= box[k][1]);

/** The junk on these items in words. `rivals` are the items that need another move, and `all` counts those split off already. */
function junkWords(states, rivals, all, exact) {
  const { usual, box } = boxOf(states);
  const near = (xs) => xs.filter((s) => inside(s, box, ['prefixes', 'suffixes']));
  const flags = (d) => [
    box.lockedPrefixes[1] + box.lockedSuffixes[1] === 0 && near(all).some((s) => s.lockedPrefixes + s.lockedSuffixes > 0) && 'none fractured',
    DESECRATED[d] ?? (d === 0 && near(rivals).some((s) => s.desecrated) && 'none desecrated'),
  ].filter(Boolean).map((x) => `, ${x}`).join('');
  const range = (k) => (box[k][0] === box[k][1] ? box[k][0] : box[k].join('-'));
  const locked = box.lockedPrefixes[1] + box.lockedSuffixes[1] > 0 ? `fractured junk ${pair(range('lockedPrefixes'), range('lockedSuffixes'))}, ` : '';
  if (!exact) return `${locked}${box.prefixes[1] + box.suffixes[1] ? `${locked ? 'other ' : ''}junk ${pair(range('prefixes'), range('suffixes'))}` : `no ${locked ? 'other ' : ''}junk`}${flags(box.desecrated[0] === box.desecrated[1] ? box.desecrated[0] : box.desecrated.join())}`;
  const parts = by(usual, (s) => s.desecrated).map((same) => {
    const bySuffixes = by(by(same, (s) => s.prefixes).map((ps) => ({ p: ps[0].prefixes, s: run(ps.map((x) => x.suffixes)) })), (x) => x.s);
    return { counts: bySuffixes.map((xs) => pair(run(xs.map((x) => x.p)), xs[0].s)).join(' or '), flag: flags(same[0].desecrated) };
  });
  return `${locked}${locked ? 'other ' : ''}junk ${by(parts, (x) => x.counts).map((same) => `${same[0].counts}${same.map((x) => x.flag).join(' or ').replace(/ or , /g, ' or ')}`).join('; or ')}`;
}

/**
 * What's fractured can rule out some of the essences that clear a desecrated modifier, and then another move is right. If that tells these states from
 * the `rivals` nothing else does: the states it splits into, which rivals are left for each, and how to say it. An item counts by how many are ruled out, cheapest first.
 */
function byClearing(states, rivals) {
  const ruled = (s) => s.ruledOut.length;
  const names = [...states, ...rivals].map((s) => [...s.ruledOut, ...(s.stillWorks ? [s.stillWorks] : [])]).sort((a, b) => b.length - a.length)[0];
  const [low, high] = [Math.min, Math.max].map((most) => most(...states.map(ruled)));
  const [under, over] = [rivals.some((s) => ruled(s) < low), rivals.some((s) => ruled(s) > high)];
  const between = rivals.some((s) => ruled(s) >= low && ruled(s) <= high);
  if (low < high && between && names.length) return by(states, ruled).flatMap((mine) => byClearing(mine, rivals) ?? [{ mine, theirs: () => true }]);
  if (!under && !over) return undefined;
  const words = [under && `${listed(names.slice(0, low))} ruled out`, over && `${names.slice(low, high + 1).join(' or ')} usable`].filter(Boolean).join(', ');
  return [{ mine: states, theirs: (s) => ruled(s) >= low && ruled(s) <= high, words }];
}
const listed = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** These states, which all get the same move, as few rows as keep `rivals` out. Each: `{ states, junk, blocked, unblocked, clearing }`. */
export function apart(states, rivals, all = rivals) {
  const known = (xs) => by(xs, looks).filter((same) => usesOf(same) > usesOf(states) * TOLD_APART).flat();
  const matter = known(rivals);
  const clash = (mine, theirs) => theirs.some((s) => inside(s, boxOf(mine).box));
  if (!clash(states, matter)) return [{ states, junk: junkWords(states, matter, known(all)), blocked: [] }];
  const lockedOf = (s) => `${s.lockedPrefixes}|${s.lockedSuffixes}`;
  const byLocked = by(states, lockedOf);
  if (byLocked.length > 1) return byLocked.flatMap((mine) => apart(mine, rivals.filter((s) => lockedOf(s) === lockedOf(mine[0])), all));
  const counts = (s) => SIDES.map((k) => s[k]).join();
  const same = (mine, theirs) => { const usual = new Set(boxOf(mine).usual.map(counts)); return theirs.some((s) => usual.has(counts(s))); };
  const keyed = (words) => (s) => JSON.stringify([...s[words]].sort());
  const alike = by(states, keyed('blocked')).map((mine) => [mine, matter.filter((s) => keyed('blocked')(s) === keyed('blocked')(mine[0]))]);
  const told = byClearing(states, alike.flatMap(([mine, theirs]) => (same(mine, theirs) ? theirs.filter((s) => inside(s, boxOf(mine).box)) : [])));
  if (told) return told.flatMap(({ mine, theirs, words: clearing }) => apart(mine, rivals.filter(theirs), all).map((row) => ({ ...row, ...(clearing && { clearing }) })));
  const split = (mine, words) => {
    const keyOf = keyed(words);
    return by(mine, keyOf).flatMap((alike) => {
      const theirs = matter.filter((s) => keyOf(s) === keyOf(alike[0]));
      if (words === 'blocked' && same(alike, theirs)) return split(alike, 'blockedExactly'); // even exact counts wouldn't do
      return { states: alike, junk: junkWords(alike, theirs, known(all), clash(alike, theirs)), blocked: alike[0][words], unblocked: !alike[0].blocked.length && matter.some((s) => s.blocked.length && inside(s, boxOf(alike).box)) };
    });
  };
  return split(states, 'blocked');
}

/**
 * When to use Abyssal Echoes: `Infinity` if every offer without a wanted modifier (`plain`) goes back, else the cost to go that is too much. `bar` is the engine's, which has the time in it where that
 * counts. Then it's said halfway between the dearest of them it keeps and the cheapest it doesn't, or at the first where a dear one it keeps is quicker.
 */
function echoes(bar, plain) {
  if (bar === undefined) return undefined;
  const [kept, back] = [true, false].map((is) => plain.filter((n) => (weightLeft(n) <= bar) === is).map((n) => n.expectedCost));
  if (!kept.length) return Infinity;
  if (plain.every((n) => n.weight === undefined)) return bar;
  const [dearest, next] = [kept.reduce((a, b) => Math.max(a, b)), back.reduce((a, b) => Math.min(a, b), Infinity)]; // a row can have too many to spread
  return next > dearest && next < Infinity ? (dearest + next) / 2 : dearest;
}
/** The same for one item: `leads` is where its move can leave it. */
export const echoesOf = (n, leads, say) => echoes(n.rerollAbove && Math.min(...Object.values(n.rerollAbove)), leads.filter(([to]) => !to.isGoal && !hasGain(n, to, say)).map(([to]) => to));
export const hasGain = (from, to, say) => gains(from, to, say, '').length > 0;

/** Everything a row says about a set of states: how often they come up, what they cost and what comes of them. */
function sumUp({ states, junk, blocked, unblocked, clearing }, { out, white, say, act }) {
  const [{ n: first, have, action }] = states;
  const uses = usesOf(states);
  const brings = new Set(states.flatMap(({ n }) => out.get(n.key).flatMap(([to]) => nearer(n, to, say))));
  const either = say.anyOf([...say.madeByFlux, ...say.standIns, ...(say.hybrid ? [say.hybrid] : [])].map((r) => r.label).filter((label) => brings.has(label)));
  const g = { cost: 0, lose: 0, gone: new Map(), lands: new Map(), next: new Map(), plain: [], rerollAbove: undefined };
  for (const { n, visits } of states) {
    g.cost += isOver(n) ? 0 : visits * n.actionCost; // new bases are added up by themselves
    if (n.rerollAbove) g.rerollAbove = Math.min(g.rerollAbove ?? Infinity, ...Object.values(n.rerollAbove));
    for (const [to, prob] of out.get(n.key)) {
      const got = gains(n, to, say, either);
      if (got.length) tally(g.lands, got.join(' and '), visits * prob);
      else {
        tally(g.next, to.key === white || isOver(to) ? 'start over on a new base' : to === n || act(to) === action ? 'same again' : act(to), visits * prob);
        if (n.rerollAbove) g.plain.push(to);
      }
      const gone = isOver(to) || to.key === white ? [] : taken(n, to, say);
      if (gone.length) g.lose += visits * prob;
      for (const what of gone) tally(g.gone, what, visits * prob);
    }
  }
  return {
    onHybrid: states.every(({ n }) => isFlux(n) && hybrids(n, say).length > 0 && plainly(n, say) === 0 && !n.present.some((m) => find(say.madeByFlux, m))), // so the tier of an element doesn't come into it
    rarity: first.rarity, closed: closedWords(first), have, junk, clearing, blocked, unblocked, action, keepsOne: first.keepsOne === true, echoes: echoes(g.rerollAbove, g.plain), uses, cost: g.cost, lose: g.lose / uses, gone: ranked(g.gone, uses),
    lands: ranked(g.lands, uses), next: ranked(g.next, uses),
  };
}

/** The plan's graph to look things up in: its nodes by key, where each leads (`out`), which modifiers it has both rolled and crafted, and a node's move in words (`act`). */
export function mapOf(graph, say) {
  const nodes = new Map(graph.nodes.map((n) => [n.key, n]));
  const out = new Map(graph.nodes.map((n) => [n.key, []]));
  for (const e of graph.edges) out.get(e.from).push([nodes.get(e.to), e.prob]);
  return { nodes, out, say, either: eitherWay(graph.nodes), act: (n) => (n.action ? say.action(n.action, out.get(n.key).flatMap(([to]) => added(n, to)), n.charged) : undefined) };
}

/** What can be said of an item in each of these `[node, visits]`: what it has that's wanted, its junk, and the plan's move for it. */
export function statesOf(some, { say, either, act }) {
  return some.map(([n, visits]) => {
    const have = onItem(n, say, either);
    const inTheWay = (n.obstacles ?? []).filter((m) => !hybrids(n, say).includes(m)); // unwanted, but the plan has to know it's there: it keeps something wanted off
    const named = (m) => (m.text === say.hybrid?.text ? 'a "Fire and Chaos" kind in the way' : `${m.text.replace(/[+-]?#%? (to |increased )?/g, '').replace(/\n/g, ' / ')}${m.crafted ? ' (crafted)' : ''} in the way`);
    const [spare, others] = [true, false].map((way) => inTheWay.filter((m) => Boolean(find(say.standIns, m)) === way));
    const [low, blocks] = [true, false].map((way) => n.blocked.filter((m) => Boolean(find([...say.standIns, ...say.madeByFlux], m)) === way)); // a Flux could pick a low one too, or be kept off by it
    const some = (count, what) => (count > 0 ? [`${count > 1 ? count : 'a'} ${what}${count > 1 ? 's' : ''} in the way`] : []);
    const extra = some(spare.length - plainly(n, say), 'spare resistance');
    const blockedExactly = [...blocks.map(say.mod), ...others.map(named), ...low.map((m) => `a low ${named(m)}`), ...extra];
    const blocked = low.length ? [...blocks.map(say.mod), ...others.map(named), ...some(low.length, 'low resistance'), ...extra] : blockedExactly;
    const spareChoices = doubles(n, say).flatMap((all) => all.slice(1));
    const onSide = (type) => [...n.blocked, ...inTheWay, ...spareChoices].filter((m) => m.type === type).length - (type === 'suffix' ? plainly(n, say) : 0); // a low tier of something wanted is junk too
    return {
      n, visits, have, action: act(n), blocked, blockedExactly, kind: JSON.stringify([n.rarity, [...have].sort()]),
      prefixes: n.junkPrefixes + onSide('prefix'), suffixes: n.junkSuffixes + onSide('suffix'), desecrated: hybrids(n, say).length ? 0 : { prefix: 1, suffix: 2 }[n.desecratedJunk ?? n.blocked.find((m) => m.text === n.desecratedTarget)?.type] ?? 0,
      lockedPrefixes: n.fractured?.junkPrefixes ?? 0, lockedSuffixes: n.fractured?.junkSuffixes ?? 0,
      ruledOut: (n.fractured?.ruledOut ?? []).map(say.clearer), stillWorks: n.fractured?.stillWorks && say.clearer(n.fractured.stillWorks),
    };
  });
}

/**
 * The plan's states grouped by what is on the item and what the plan plays there: how often (`visits`), at what cost, and
 * what comes of it. `say.mod` names a wanted modifier and `say.action` a move, given the modifiers it can land.
 */
export function rowsOf(graph, visits, white, say) {
  const map = mapOf(graph, say);
  const { out, act } = map;
  const states = statesOf(graph.nodes.flatMap((n, i) => (!n.action || (isOver(n) && !n.fractured?.ruledOut) || visits[i] < 1e-9 ? [] : [[n, visits[i]]])), map);
  return by(states, (s) => s.kind).flatMap((alike) => by(alike, (s) => s.action).flatMap((mine) => apart(mine, alike.filter((s) => s.action !== mine[0].action))))
    .map((row) => sumUp(row, { out, white, say, act }));
}

/** The steps with a Forgemark that waits, as the engine names them. */
export const isMarkMove = (action) => /leave it closed$|reforge the closed marks$/i.test(action);
const totalUses = (rows) => rows.reduce((sum, r) => sum + r.uses, 0);
/** Several rows with one move, as one: it fits whatever they fitted. */
function blend(rows) {
  const uses = totalUses(rows);
  const shares = (key) => { const into = new Map(); for (const r of rows) for (const [what, p] of r[key]) tally(into, what, p * r.uses); return ranked(into, uses); };
  return { ...rows[0], have: rows[0].closed, junk: 'and no other row fits', blocked: [], unblocked: false, uses, cost: rows.reduce((sum, r) => sum + r.cost, 0), lose: rows.reduce((sum, r) => sum + r.lose * r.uses, 0) / uses, lands: shares('lands'), next: shares('next'), anyOther: true };
}

/**
 * An item with a closed Forgemark can't be pasted yet, so the rows have to say what to do with every one. Nearly always that's the same thing, whatever
 * else is on it: another mark, or opening them. That becomes one row for each number of marks, for any item no other row fits.
 */
export function foldMarks(rows) {
  const folded = by(rows.filter((r) => r.closed.length), (r) => r.closed.join()).flatMap((alike) => {
    const [most] = by(alike.filter((r) => isMarkMove(r.action)), (r) => r.action).sort((a, b) => totalUses(b) - totalUses(a));
    return most ? [...alike.filter((r) => !most.includes(r)), blend(most)] : alike;
  });
  const all = totalUses(folded);
  return { plain: rows.filter((r) => !r.closed.length), marked: folded, needed: folded.filter((r) => r.uses >= all * RARE) };
}

/** Whether an item has a fractured modifier nobody wanted. */
export const hasLockedJunk = (n) => (n.fractured?.junkPrefixes ?? 0) + (n.fractured?.junkSuffixes ?? 0) > 0;

/** The share of finished items that are `such`, going by what they were just before or are now. */
export function atTheEnd(graph, visits, such) {
  const at = new Map(graph.nodes.map((n, i) => [n.key, i]));
  const node = (key) => graph.nodes[at.get(key)];
  const ends = graph.edges.filter((e) => node(e.to).isGoal && !node(e.from).isGoal).map((e) => [visits[at.get(e.from)] * e.prob, such(node(e.from)) || such(node(e.to))]);
  return ends.reduce((sum, [x, it]) => sum + (it ? x : 0), 0) / ends.reduce((sum, [x]) => sum + x, 0);
}
