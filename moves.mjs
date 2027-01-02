// One move at a time: what the plan does with the item in his hand, what can come of it, and what it does then. Works on the plan's graph, through
// rows.mjs, which already knows which items need different moves. After a move nobody knows which junk landed, so an item here is
// `at`: every state it could be in, with how likely each is. They all get the same move, or he'd have been asked to tell them apart.
import { looksOf } from './looks.mjs';
import { changed, echoesOf, hasLockedJunk, isOver, landed, statesOf } from './rows.mjs';
import { lookOf, moveOf } from './stages.mjs';

const RARE = 0.004; // a result rarer than this isn't offered: he can paste it. One that finishes it always is
const MOST = 8; // results on one card, for the same reason
const SIDES = ['prefix', 'suffix'];
const OFTEN_ENOUGH = 0.001; // times in one go at it: what he goes on from less often isn't looked at
const SETTLED = 1e-7; // of the crafts still on the same move once it's counted out
const LONGEST = 20_000; // goes at it, at most

const add = (into, key, amount) => into.set(key, (into.get(key) ?? 0) + amount);
const total = (pairs) => pairs.reduce((sum, [, share]) => sum + share, 0);
const mean = (pairs, of) => pairs.reduce((sum, [n, share]) => sum + share * of(n), 0) / total(pairs);
const by = (xs, key) => [...Map.groupBy(xs, key).values()];
/** The seconds left from there (pace.mjs), which a plan from before those has none of. */
const secondsFrom = (at) => (at.every(([n]) => n.isGoal || n.secondsToGo !== undefined) ? mean(at, (n) => n.secondsToGo ?? 0) : undefined);

/** The bone that comes after an Essence of the Abyss on all of these, where that's one and the same: nobody has anything to say in between, so the two are one move. */
function boneOf(map, at) {
  const marked = at.flatMap(([n]) => (n.abyssalMark || isOver(n) ? [undefined] : map.out.get(n.key).map(([to]) => (to.abyssalMark && !to.isGoal ? map.act(to) : undefined))));
  return new Set(marked).size === 1 ? marked[0] : undefined;
}
/** Where one go at the move on `n` leads, as `[node, chance]`. With a `bone` it's where that leads. */
const leadsOf = (map, n, bone) => { const out = map.out.get(n.key); return bone ? out.flatMap(([to, p]) => map.out.get(to.key).map(([end, q]) => [end, p * q])) : out; };

/**
 * A move played until something comes of it: `uses`, how many that takes on average, and `ends`, where it can leave the item. One that brings nothing
 * he wants, takes nothing he wants off and is followed by the same move again isn't something to stop for, unless it's one of the `stops`. `through` are those he goes on from.
 */
function playedOut(map, at, bone, stops = new Set()) {
  const seen = new Map(); // so that each state is described once
  const known = (n) => { if (!seen.has(n)) seen.set(n, statesOf([[n, 1]], map)[0]); return seen.get(n); };
  const [[first]] = at;
  const from = known(first);
  const isSame = (n) => !stops.has(n.key) && !n.isGoal && !isOver(n) && !isOver(first) && known(n).kind === from.kind && known(n).action === from.action;
  const [ends, through] = [new Map(), new Map()];
  let [here, uses, goes] = [new Map(at), 0, 0];
  for (let left = 1; left > SETTLED && goes < LONGEST; goes++) {
    const next = new Map();
    uses += left;
    for (const [n, share] of here) for (const [to, p] of leadsOf(map, n, bone)) add(isSame(to) ? next : ends, to, share * p);
    here = next;
    for (const [n, share] of here) add(through, n, share);
    left = [...here.values()].reduce((sum, share) => sum + share, 0);
  }
  return { uses, repeats: goes > 1, ends: [...ends], through: [...through].filter(([, share]) => share >= OFTEN_ENOUGH) };
}
/** The same, where he also stops for anything that looks like one of the answers he's given: he can't know that the plan would go on with that one. */
function playedOn(map, at, bone, limits) {
  const first = playedOut(map, at, bone);
  if (!first.repeats) return first;
  const told = new Set(answersOf(map, at, first, limits).filter((r) => playsOf(r.states) >= RARE).map(saidOf));
  const stops = answersOf(map, at, { ends: first.through, repeats: true }, limits).filter((r) => told.has(saidOf(r))).flatMap((r) => r.states.map((s) => s.n.key));
  return stops.length ? { ...playedOut(map, at, bone, new Set(stops)), repeats: true } : first;
}
const saidOf = ({ states, ...r }) => JSON.stringify(r);

/**
 * What a move did, by name. A resistance he asked for has landed, also where a Flux could have made it of another: only the other one is `nearer`. And also where it came in the place of one
 * of those, and he's no nearer for it: he can see it.
 */
export function bringing(from, to, say) {
  const { lands, nearer, ...rest } = changed(from, to, say);
  const isAsked = (label) => say.madeByFlux.some((m) => m.label === label);
  const his = landed(from, to, say).map(say.mod);
  return { ...rest, lands: [...new Set([...lands, ...nearer.filter(isAsked), ...his])], nearer: nearer.filter((label) => !isAsked(label)) };
}

// ---- What can come of it: one answer for each thing he'd see land or go. Whatever else the next move hangs on is asked after that (looks.mjs)
const NOTHING = { lands: [], nearer: [], locks: [], loses: [], farther: [], low: [], marks: 0 };
const isMiss = ({ lands, nearer, locks, loses, farther, low, room, dead, marks, isMarked }) => ![lands, nearer, locks, loses, farther, low].some((all) => all.length) && !room && !dead && !marks && !isMarked;
const isIn = (all, m) => (all ?? []).some((x) => x.type === m.type && x.text === m.text);
/** The rolls of something he wants that came on and are too low, or of what a Flux could have made that of. */
const lowOn = (from, to) => (to.isGoal ? [] : to.blocked.filter((m) => !isIn(from.blocked, m)));
const spareOf = (m, say) => say.standIns.find((r) => r.text === m.text);
/** Everything he'd see come or go, by name: also a roll of something he wants that's too `low`, a closed mark, and the lord's Mark. */
function seen(from, to, say) {
  if (isOver(from)) return NOTHING;
  const low = lowOn(from, to).filter((m) => !spareOf(m, say)).map(say.mod);
  return { ...bringing(from, to, say), low, marks: to.isGoal ? 0 : marksOn(to) - marksOn(from), ...(to.abyssalMark && !from.abyssalMark && { isMarked: true }) };
}
/** How many places are taken on each side. */
const takenOn = (s) => SIDES.map((type) => junkSides[type](s) + (s.n.closed?.[`${type}es`] ?? 0) + (s.n.abyssalMark === type ? 1 : 0) + s.n.present.filter((m) => m.type === type).length);
const TOLD = ['1,0', '0,1', '1,1', '2,0', '0,2', '-1,0', '0,-1']; // what a move can do to how many there are on each side, where there are words for it
/** A miss. One that could have been for a Flux and is too low has a name too where the next move hangs on that, and the rest is told apart by what he can see. */
function missed(map, miss, was, { repeats, limits }) {
  if (mainOf(map, pairsOf(miss.states)).isAll) return repeats ? bySight(map, miss, was, { repeats, limits }) : [miss];
  const low = (s) => lowOn(was[0].n, s.n).flatMap((m) => spareOf(m, map.say)?.label ?? []); // one that could have been for a Flux has a name too, then
  const named = by(miss.states.filter((s) => low(s).length), (s) => JSON.stringify(low(s))).map((mine) => ({ ...miss, states: mine, low: low(mine[0]) }));
  const others = miss.states.filter((s) => !low(s).length);
  return [...named, ...(others.length ? bySight(map, { ...miss, states: others }, was, { repeats, limits }) : [])];
}
/**
 * A miss, as what he can say of it without looking twice, where the next move hangs on it: of a move he uses once which side it was on (`moved`, how many more there are on each), and of one
 * he keeps using how the item looks `now`. Otherwise it's only that it missed.
 */
function bySight(map, miss, was, { repeats, limits }) {
  const split = (key, more) => by(miss.states, (s) => JSON.stringify(key(s))).map((mine) => ({ ...miss, states: mine, ...more(mine) }));
  if (repeats) return split((s) => nowOf(s, was, limits, map.say), ([s]) => ({ now: nowOf(s, was, limits, map.say) }));
  const before = new Set(was.map((s) => takenOn(s).join()));
  const moved = (s) => takenOn(s).map((n, i) => n - takenOn(was[0])[i]);
  return before.size > 1 || mainOf(map, pairsOf(miss.states)).isAll || !miss.states.every((s) => TOLD.includes(moved(s).join())) ? [miss] : split(moved, ([s]) => ({ moved: moved(s) }));
}
/** What's new about an item that he has to stop for though it brought nothing, and only the first of these: what was in the way and went (`freed`), something desecrated that came or went (`green`), a side that's `empty` now or `full`, or else how many there are on each. */
function nowOf(s, was, limits, say) {
  const [then, now] = [lookOf(was[0], limits), lookOf(s, limits)];
  const sides = (open) => SIDES.filter((type) => now[type].open === open && then[type].open !== open);
  const off = (kind) => (was[0].n[kind] ?? []).filter((m) => !isIn(s.n[kind], m) && !isIn(s.n.present, m));
  const freed = [...off('blocked').map((m) => spareOf(m, say)?.label ?? say.mod(m)), ...off('obstacles').map((m) => m.text)];
  const [empty, full] = [sides(true), sides(false)];
  if (freed.length) return { freed: freed.sort() };
  if (Boolean(s.desecrated) !== Boolean(was[0].desecrated)) return { green: s.desecrated ? 'came' : 'went' };
  if (empty.length) return { empty, bothOpen: SIDES.every((type) => now[type].open) };
  return full.length ? { full } : { taken: takenOn(s) };
}

/** What a move can leave the item as, as the answers he'd give: each with the `states` it's for. */
function answersOf(map, at, { ends, repeats }, limits) {
  const [[from]] = at;
  const was = statesOf(at, map);
  const states = statesOf(ends, map).map((s) => ({ ...s, wins: seen(from, s.n, map.say) }));
  const all = by(states, (s) => JSON.stringify(s.wins)).map((mine) => ({ ...mine[0].wins, states: mine }));
  return all.flatMap((r) => (isMiss(r) && !isOver(from) ? missed(map, r, was, { repeats, limits }) : [r]));
}
/** Those worth offering: what he wants first, then what went, and the misses last. */
function resultsOf(map, at, played, limits) {
  const was = statesOf(at, map);
  const all = answersOf(map, at, played, limits).map((r) => ({ ...r, chance: playsOf(r.states) })).sort((a, b) => b.chance - a.chance);
  const last = all.filter((r) => r.chance < RARE && r.states.every((s) => s.n.isGoal));
  const offered = [...all.filter((r, i) => !last.includes(r) && (i === 0 || r.chance >= RARE)).slice(0, MOST - last.length), ...last];
  const good = (r) => r.lands.length + r.nearer.length + r.locks.length + (r.room ? 1 : 0);
  return offered.sort((a, b) => isMiss(a) - isMiss(b) || good(b) - good(a) || a.loses.length - b.loses.length || b.chance - a.chance).map((r) => resultOf(map, r, was));
}
const playsOf = (states) => states.reduce((sum, s) => sum + s.visits, 0);
function resultOf(map, { states, chance, ...r }, was) {
  const nodes = states.map((s) => s.n);
  const { isAll, move, main: [[likeliest]] } = mainOf(map, pairsOf(states));
  return {
    ...r, chance, finished: nodes.every((n) => n.isGoal), over: isAll && move === OVER, next: isAll && move !== DONE ? map.act(likeliest) : undefined, junk: rangeOf(states, junkOf),
    cleared: was.every((s) => s.desecrated) && !states.some((s) => s.desecrated), toGo: mean(pairsOf(states), toPay), at: states.map((s) => [s.n.key, s.visits / chance]),
  };
}
const toPay = (n) => (n.isGoal ? 0 : n.expectedCost ?? 0);
const pairsOf = (states) => states.map((s) => [s.n, s.visits]);
const [DONE, OVER] = ['done', 'over'];
const HARDLY = 0.01; // of what it could be, by share: a move that's right for all but that is right
/** The move that's right for most of these `[node, share]`, the ones it's right for (`main`, the likeliest first), and whether that's all of it but what hardly comes up. */
function mainOf(map, pairs) {
  const moveFor = (n) => (n.isGoal ? DONE : isOver(n) ? OVER : moveOf(map, n));
  const [[move, main]] = [...Map.groupBy(pairs, ([n]) => moveFor(n))].sort((a, b) => total(b[1]) - total(a[1]));
  return { move, main: main.toSorted((a, b) => b[1] - a[1]), isAll: total(main) >= (1 - HARDLY) * total(pairs) };
}
const marksOn = ({ closed }) => (closed?.prefixes ?? 0) + (closed?.suffixes ?? 0);
/** How many modifiers he doesn't want are on each side. A fractured one is there for good, so it counts too. */
const junkSides = { prefix: (s) => s.prefixes + s.lockedPrefixes, suffix: (s) => s.suffixes + s.lockedSuffixes };
const junkOf = (s) => junkSides.prefix(s) + junkSides.suffix(s);
const rangeOf = (states, of) => [Math.min, Math.max].map((most) => most(...states.map(of)));

/** Which sides have room, by how many a side holds (`limits`). Nothing for one that only has it on some of them. */
function openOn(states, limits) {
  const looks = states.map((s) => lookOf(s, limits));
  return Object.fromEntries(SIDES.map((side) => [side, looks.every((l) => l[side].open === looks[0][side].open) ? looks[0][side].open : undefined]));
}
/** What's on the item as far as anyone can know: what he wants that's on it, how many modifiers he doesn't, fewest and most, on each side, and whether Astrid's Creativity is in it. */
function itemOf(map, at, limits) {
  const states = statesOf(at, map);
  const [{ n, have }] = states;
  const low = n.blocked.filter((m) => !spareOf(m, map.say) && states.every((s) => isIn(s.n.blocked, m))).map((m) => ({ type: m.type, says: map.say.mod(m) })); // what's too low is among what he doesn't want
  return {
    rarity: n.rarity, have: n.present.map((m) => ({ type: m.type, says: map.say.mod(m), text: m.text, fractured: Boolean(n.fractured?.mods.includes(m.text)) })), also: have, low,
    prefixes: rangeOf(states, junkSides.prefix), suffixes: rangeOf(states, junkSides.suffix), junk: rangeOf(states, junkOf), closed: { prefixes: n.closed?.prefixes ?? 0, suffixes: n.closed?.suffixes ?? 0 }, abyssalMark: n.abyssalMark, locked: hasLockedJunk(n), ...(n.runeIn && { socketed: true }),
    ...(limits && { open: openOn(states, limits) }),
  };
}

/**
 * What one go at the move can do, by name and how often: what it `lands` of what he's missing, or a resistance a Flux makes into that, and what it `loses`. `hit` is how often it lands any, or
 * finishes it, and `then` is the move that mostly comes after it.
 */
function oddsOf(map, at, bone) {
  const [[from]] = at;
  const [lands, loses, then] = [new Map(), new Map(), new Map()];
  let hit = 0;
  if (isOver(from)) return { hit, lands: [], loses: [] };
  const known = new Map(); // what a state brings is the same whichever of these it came from
  const brought = (to) => { if (!known.has(to)) known.set(to, bringing(from, to, map.say)); return known.get(to); };
  for (const [n, share] of at) for (const [to, p] of leadsOf(map, n, bone)) {
    const [chance, got] = [share * p, brought(to)];
    const all = [...got.lands, ...got.nearer];
    for (const label of all) add(lands, label, chance);
    for (const label of [...got.loses, ...got.farther]) add(loses, label, chance);
    if (all.length || to.isGoal) hit += chance;
    if (!to.isGoal && !isOver(to) && moveOf(map, to) !== moveOf(map, from)) add(then, moveOf(map, to), chance);
  }
  const ranked = (each) => [...each].map(([label, chance]) => [label, chance / total(at)]).sort((a, b) => b[1] - a[1]);
  return { hit: hit / total(at), lands: ranked(lands), loses: ranked(loses), then: ranked(then)[0]?.[0] };
}

/** Whether what's in his hand gets one move whatever it is, out of all it could be. After a click on the whole plan it often doesn't. */
export function isOneMove(map, places) {
  const nodes = places.map(([key]) => map.nodes.get(key));
  if (nodes.every((n) => n.isGoal) || nodes.every((n) => !n.isGoal && isOver(n))) return true;
  return nodes.every((n) => !n.isGoal) && new Set(statesOf(nodes.map((n) => [n, 1]), map).map((s) => JSON.stringify([s.kind, s.action]))).size === 1;
}
/** What's known of an item that could be any of those: only what they all have. `mixed` says no one move is right for it. */
export function mixedOf(map, places, limits) {
  const at = places.map(([key, share]) => [map.nodes.get(key), share]).sort((a, b) => b[1] - a[1]);
  const item = itemOf(map, at, limits);
  const all = at.map(([n]) => n);
  const have = item.have.filter((h) => all.every((n) => n.present.some((m) => m.type === h.type && m.text === h.text))).map((h) => ({ ...h, fractured: all.every((n) => Boolean(n.fractured?.mods.includes(h.text))) }));
  const closed = (side) => Math.min(...all.map((n) => n.closed?.[side] ?? 0));
  const { socketed: _, ...known } = item;
  return { mixed: true, item: { ...known, ...(all.every((n) => n.runeIn) && { socketed: true }), have, also: [], low: item.low.filter((m) => all.every((n) => n.blocked.some((b) => b.type === m.type && map.say.mod(b) === m.says))), closed: { prefixes: closed('prefixes'), suffixes: closed('suffixes') }, abyssalMark: all.every((n) => n.abyssalMark === item.abyssalMark) ? item.abyssalMark : undefined, locked: all.every(hasLockedJunk) }, toGo: mean(at, (n) => n.expectedCost ?? 0), secondsToGo: secondsFrom(at) };
}
/**
 * Whether the item a card told of is the one at those places. After a click on the whole plan it said only what every item he could be holding has, so there can be more on it,
 * and one that's fractured on some of them wasn't said to be.
 */
export function isAt(map, places, item) {
  const { have, closed, abyssalMark, socketed } = mixedOf(map, places).item;
  return abyssalMark === item.abyssalMark && socketed === item.socketed && closed.prefixes === item.closed.prefixes && closed.suffixes === item.closed.suffixes && item.have.every((m) => have.some((k) => k.text === m.text && (k.fractured || !m.fractured)));
}

/**
 * The card for what he could be holding, where one move is right for nearly all of it: for those items, or where they differ in a way that doesn't change the move (one of them crafted, say) for
 * the likeliest kind. Where the moves differ it's only the item (`mixedOf`), with the `looks` that tell them apart. It says which places it's `at` if that's fewer.
 */
export function handOf(map, places, limits) {
  if (isOneMove(map, places)) return cardOf(map, places, limits);
  const pairs = places.map(([key, share]) => [map.nodes.get(key), share]);
  const { main, isAll } = mainOf(map, pairs);
  if (!isAll) return { ...mixedOf(map, places, limits), looks: looksOf(map, pairs, limits) };
  const [its] = by(main, ([n]) => { const [s] = statesOf([[n, 1]], map); return JSON.stringify([s.kind, s.action]); }).sort((a, b) => total(b) - total(a));
  const at = its.map(([n, share]) => [n.key, share / total(its)]); // what can come of it is a share of all he could be holding
  return { ...cardOf(map, at, limits), at, ...(at.length < main.length && { item: mixedOf(map, main.map(([n, share]) => [n.key, share]), limits).item }) };
}

/** The card for an item: the move, what it costs, what can come of it, and what it takes to finish from here. Costs in exalts, without the base. */
export function cardOf(map, places, limits) {
  const at = places.map(([key, share]) => [map.nodes.get(key), share]);
  const [[first]] = at;
  if (first.isGoal) return { finished: true, item: itemOf(map, at, limits), toGo: 0 };
  const bone = boneOf(map, at);
  const { uses, repeats, ends } = playedOn(map, at, bone, limits);
  const shown = resultsOf(map, at, { ends, repeats }, limits);
  const last = bone ? at.flatMap(([n, share]) => map.out.get(n.key).map(([to, p]) => [to, share * p])) : at; // where the offer of three comes up, if it does
  const rerolls = last.map(([n]) => echoesOf(n, map.out.get(n.key), map.say)).filter((x) => x !== undefined);
  return {
    move: bone ? `${map.act(first).split(' · ')[0]}, then a ${bone}` : map.act(first), over: isOver(first), cost: mean(at, (n) => n.actionCost ?? 0) + (bone ? mean(last, (n) => n.actionCost ?? 0) : 0), uses, repeats, toGo: mean(at, (n) => n.expectedCost ?? 0), secondsToGo: secondsFrom(at), was: mean(at, (n) => n.was ?? n.expectedCost ?? 0), item: itemOf(map, at, limits),
    ...oddsOf(map, at, bone), results: shown, rest: Math.max(0, 1 - shown.reduce((sum, r) => sum + r.chance, 0)), keepsOne: last[0][0].keepsOne === true, reroll: rerolls.length ? Math.min(...rerolls) : undefined,
  };
}
