// One move at a time: what the plan does with the item in his hand, what can come of it, and what it does then. Works on the plan's graph, through
// rows.mjs, which already knows which items need different moves. After a move nobody knows which junk landed, so an item here is
// `at`: every state it could be in, with how likely each is. They all get the same move, or he'd have been asked to tell them apart.
import { apart, changed, echoesOf, hasLockedJunk, isOver, statesOf } from './rows.mjs';
import { moveOf } from './stages.mjs';

const RARE = 0.01; // a result rarer than this isn't offered: he can paste it
const MOST = 6; // results on one card, for the same reason
export const LINE = 60; // letters of small text under a result: more than a line isn't read
const SETTLED = 1e-7; // of the crafts still on the same move once it's counted out
const LONGEST = 20_000; // goes at it, at most

const add = (into, key, amount) => into.set(key, (into.get(key) ?? 0) + amount);
const total = (pairs) => pairs.reduce((sum, [, share]) => sum + share, 0);
const mean = (pairs, of) => pairs.reduce((sum, [n, share]) => sum + share * of(n), 0) / total(pairs);
const by = (xs, key) => [...Map.groupBy(xs, key).values()];
/** The seconds left from there (pace.mjs), which a plan from before those has none of. */
const secondsFrom = (at) => (at.every(([n]) => n.isGoal || n.secondsToGo !== undefined) ? mean(at, (n) => n.secondsToGo ?? 0) : undefined);

/**
 * A move played until something comes of it: `uses`, how many that takes on average, and `ends`, where it can leave the item. One that brings nothing
 * he wants, takes nothing he wants off and is followed by the same move again isn't something to stop for.
 */
function playedOut(map, at) {
  const seen = new Map(); // so that each state is described once
  const known = (n) => { if (!seen.has(n)) seen.set(n, statesOf([[n, 1]], map)[0]); return seen.get(n); };
  const [[first]] = at;
  const from = known(first);
  const isSame = (n) => !n.isGoal && !isOver(n) && !isOver(first) && known(n).kind === from.kind && known(n).action === from.action;
  const ends = new Map();
  let [here, uses, goes] = [new Map(at), 0, 0];
  for (let left = 1; left > SETTLED && goes < LONGEST; goes++) {
    const next = new Map();
    uses += left;
    for (const [n, share] of here) for (const [to, p] of map.out.get(n.key)) add(isSame(to) ? next : ends, to, share * p);
    here = next;
    left = [...here.values()].reduce((sum, share) => sum + share, 0);
  }
  return { uses, repeats: goes > 1, ends: [...ends] };
}

// ---- Telling results apart that brought the same, and need different moves
const COUNTS = /^(?:(fractured|other) )?(?:junk )?([\d,-]+)P\/([\d,-]+)S$/;
const FLAGS = { 'no junk': 'nothing unwanted', 'a prefix desecrated': 'a desecrated prefix', 'a suffix desecrated': 'a desecrated suffix', 'one desecrated': 'one of them desecrated', 'none desecrated': 'nothing desecrated', 'none fractured': "nothing fractured that you don't want" };
const HAVE = / \((desecrated|crafted|fractured)\)$/;
const ELSE = 'anything else';
/** "31% increased Movement Speed (T1)" as "Movement Speed", for a roll of it that's too low. */
const bare = (label) => label.replace(/ \(T\d+\+?\)/g, '').replace(/[+-]?[\d.]+%? (to |increased )?/g, '');
/** "1-2P/0S" in words, a side at a time. */
function countWords([, kind, prefixes, suffixes]) {
  const side = (count, one) => `${count === '0' ? 'no' : count.replace(/^0-/, 'at most ').replace('-', ' or ')}${kind === 'fractured' ? ' fractured' : ''} unwanted ${one}${/^(0-)?1$|^0$/.test(count) ? '' : 'es'}`;
  return [side(prefixes, 'prefix'), side(suffixes, 'suffix')];
}
const junkParts = (words) => { const counts = COUNTS.exec(words); return counts ? countWords(counts) : [FLAGS[words] ?? words.replace(/([\d,-]+)P\/([\d,-]+)S/g, (_, p, s) => countWords([, undefined, p, s]).join(' and ')).replace(/\b(other )?junk /g, '')]; };
/** Every way these states can look, each as what he'd have to check. */
function looksOf(states, rivals) {
  const have = states[0].have.flatMap((h) => (HAVE.test(h) ? [`${h.replace(HAVE, '')} is ${HAVE.exec(h)[1]}`] : []));
  return apart(states, rivals).flatMap((row) => row.junk.split('; or ').map((junk) => [
    ...have, ...junk.split(', ').flatMap(junkParts), ...row.blocked.map((b) => (b.endsWith(' in the way') ? b.replace(/ in the way$/, '') : `a low ${bare(b)}`)), ...(row.clearing ? [row.clearing] : []),
  ]));
}
const inAll = (looks) => looks.reduce((so, look) => so.filter((part) => look.includes(part)));
const isAbsent = (part) => /^(no|nothing) /.test(part);
/** Looks in words: what they all have, and then each way they can differ. */
function inWords(looks) {
  const always = inAll(looks);
  const either = looks.map((look) => look.filter((part) => !always.includes(part)).join(' and '));
  return [...always, ...(either.every(Boolean) ? [[...new Set(either)].join(', or ')] : [])].join(', ');
}
/**
 * For results that brought the same, what tells each apart: `about`, all of it, and `tell`, what's there in one line. No `tell` is one a line can't tell.
 * `alike` are their states.
 */
function tellApart(alike) {
  if (alike.length < 2) return [{}];
  const looks = alike.map((mine) => {
    const kinds = new Set(mine.map((s) => s.kind));
    const all = looksOf(mine, alike.filter((x) => x !== mine).flat().filter((s) => kinds.has(s.kind)));
    return all.filter((look, i) => !all.some((x, j) => i !== j && x.every((part) => look.includes(part)) && (x.length < look.length || j < i))); // "with or without" says nothing
  });
  const shared = inAll(looks.flat());
  const left = looks.map((mine) => mine.map((look) => look.filter((part) => !shared.includes(part))));
  const about = left.map((mine) => inWords(mine) || ELSE);
  const isThere = (look) => { const parts = look.filter((part) => !isAbsent(part)); return parts.length ? parts : look.slice(0, 1); }; // what's missing only where that's all there is to say, and then one thing
  const there = left.map((mine) => inWords(mine.map(isThere)));
  const isAlone = (words) => words && words.length <= LINE && there.filter((x) => x === words).length === 1;
  return about.map((all, i) => ({ about: all, tell: isAlone(there[i]) ? there[i] : undefined }));
}

/**
 * Results that brought the same, each with what tells it apart. One that a line can't tell is "anything else" where the rest have theirs. More of those are
 * one result, and `vague`: what comes next hangs on which it was, so he has to paste the item. `isShown` is whether there's room for one on the card.
 */
function toldApart(same, isShown, map) {
  const tells = tellApart(same.map((r) => r.states));
  if (same.length < 2) return same.filter(isShown);
  const all = same.map((r, i) => ({ ...r, ...tells[i], shown: isShown(r) }));
  const told = all.filter((r) => r.shown && r.tell);
  if (!all.some((r) => r.shown && !r.tell)) return told;
  const untold = all.filter((r) => !told.includes(r));
  if (untold.length === 1) return [...told, { ...untold[0], tell: ELSE }];
  const states = untold.flatMap((r) => r.states);
  const pairs = untold.flatMap((r) => r.pairs);
  return [...told, { ...untold[0], states, pairs, junk: rangeOf(states, junkOf), about: undefined, tell: told.length ? ELSE : undefined, vague: true, over: false, item: itemOf(map, pairs) }];
}

/** What a move did, by name. A resistance he asked for has landed, also where a Flux could have made it of another: only the other one is `nearer`. */
function bringing(from, to, say) {
  const { lands, nearer, ...rest } = changed(from, to, say);
  const isAsked = (label) => say.madeByFlux.some((m) => m.label === label);
  return { ...rest, lands: [...lands, ...nearer.filter(isAsked)], nearer: nearer.filter((label) => !isAsked(label)) };
}

/** What a move can leave the item as, one for each thing it brings and what the plan does with it next. Likeliest first, and only those worth offering. */
function resultsOf(map, at, ends) {
  const [[from]] = at;
  const wins = (to) => (isOver(from) ? { lands: [], nearer: [], locks: [], loses: [], farther: [] } : bringing(from, to, map.say));
  const done = ends.filter(([n]) => n.isGoal);
  const states = statesOf(ends.filter(([n]) => !n.isGoal), map).map((s) => ({ ...s, wins: wins(s.n), over: isOver(s.n) }));
  const live = by(states, (s) => JSON.stringify([s.wins, s.over || [s.kind, s.action]])).map((mine) => ({ pairs: mine.map((s) => [s.n, s.visits]), states: mine, over: mine[0].over, junk: rangeOf(mine, junkOf), ...mine[0].wins }));
  const last = done.length ? [{ pairs: done, finished: true, ...wins(done[0][0]) }] : [];
  const offered = [...live, ...last].map((r) => ({ ...r, chance: total(r.pairs) })).filter((r) => r.finished || r.chance >= RARE).sort((a, b) => b.chance - a.chance);
  const first = offered.slice(0, MOST);
  const told = by(offered.filter((r) => r.states), (r) => JSON.stringify(r.states[0].wins)).flatMap((same) => toldApart(same, (r) => first.includes(r), map));
  const shown = [...told, ...first.filter((r) => !r.states)].map((r) => ({ ...r, chance: total(r.pairs) })).sort((a, b) => b.chance - a.chance);
  return shown.map(({ pairs, states, shown: _, ...r }) => ({
    ...r, next: r.vague ? undefined : map.act(pairs[0][0]), cleared: Boolean(states?.every((s) => !s.desecrated)), marks: states ? marksOn(states[0].n) - marksOn(from) : 0, isMarked: Boolean(states?.[0].n.abyssalMark), toGo: mean(pairs, (n) => n.expectedCost ?? 0), at: pairs.map(([n, share]) => [n.key, share / r.chance]),
  }));
}
const marksOn = ({ closed }) => (closed?.prefixes ?? 0) + (closed?.suffixes ?? 0);
/** How many modifiers he doesn't want are on each side. A fractured one is there for good, so it counts too. */
const junkSides = { prefix: (s) => s.prefixes + s.lockedPrefixes, suffix: (s) => s.suffixes + s.lockedSuffixes };
const junkOf = (s) => junkSides.prefix(s) + junkSides.suffix(s);
const rangeOf = (states, of) => [Math.min, Math.max].map((most) => most(...states.map(of)));

/** What's on the item as far as anyone can know: what he wants that's on it, how many modifiers he doesn't, fewest and most, on each side, and whether Astrid's Creativity is in it. */
function itemOf(map, at) {
  const states = statesOf(at, map);
  const [{ n, have }] = states;
  return {
    rarity: n.rarity, have: n.present.map((m) => ({ type: m.type, says: map.say.mod(m), text: m.text, fractured: Boolean(n.fractured?.mods.includes(m.text)) })), also: have,
    prefixes: rangeOf(states, junkSides.prefix), suffixes: rangeOf(states, junkSides.suffix), junk: rangeOf(states, junkOf), closed: { prefixes: n.closed?.prefixes ?? 0, suffixes: n.closed?.suffixes ?? 0 }, abyssalMark: n.abyssalMark, locked: hasLockedJunk(n), ...(n.runeIn && { socketed: true }),
  };
}

/** How likely one go at the move is to land something wanted that isn't on it yet, or a resistance a Flux makes into that, or to finish it. */
function hitFrom(map, at) {
  const [[from]] = at;
  if (isOver(from)) return 0;
  const seen = new Map(); // what a state brings is the same whichever of these it came from
  const brings = (to) => { const { lands, nearer } = bringing(from, to, map.say); return lands.length + nearer.length > 0; };
  const isHit = (to) => { if (!seen.has(to)) seen.set(to, to.isGoal || brings(to)); return seen.get(to); };
  return mean(at, (n) => map.out.get(n.key).reduce((sum, [to, p]) => sum + (isHit(to) ? p : 0), 0));
}

/** Whether what's in his hand gets one move whatever it is, out of all it could be. After a click on the whole plan it often doesn't. */
export function isOneMove(map, places) {
  const nodes = places.map(([key]) => map.nodes.get(key));
  if (nodes.every((n) => n.isGoal) || nodes.every((n) => !n.isGoal && isOver(n))) return true;
  return nodes.every((n) => !n.isGoal) && new Set(statesOf(nodes.map((n) => [n, 1]), map).map((s) => JSON.stringify([s.kind, s.action]))).size === 1;
}
/** What's known of an item that could be any of those: only what they all have. `mixed` says no one move is right for it. */
export function mixedOf(map, places) {
  const at = places.map(([key, share]) => [map.nodes.get(key), share]).sort((a, b) => b[1] - a[1]);
  const item = itemOf(map, at);
  const all = at.map(([n]) => n);
  const have = item.have.filter((h) => all.every((n) => n.present.some((m) => m.type === h.type && m.text === h.text))).map((h) => ({ ...h, fractured: all.every((n) => Boolean(n.fractured?.mods.includes(h.text))) }));
  const closed = (side) => Math.min(...all.map((n) => n.closed?.[side] ?? 0));
  const { socketed: _, ...known } = item;
  return { mixed: true, item: { ...known, ...(all.every((n) => n.runeIn) && { socketed: true }), have, also: [], closed: { prefixes: closed('prefixes'), suffixes: closed('suffixes') }, abyssalMark: all.every((n) => n.abyssalMark === item.abyssalMark) ? item.abyssalMark : undefined, locked: all.every(hasLockedJunk) }, toGo: mean(at, (n) => n.expectedCost ?? 0), secondsToGo: secondsFrom(at) };
}
/**
 * Whether the item a card told of is the one at those places. After a click on the whole plan it said only what every item he could be holding has, so there can be more on it,
 * and one that's fractured on some of them wasn't said to be.
 */
export function isAt(map, places, item) {
  const { have, closed, abyssalMark, socketed } = mixedOf(map, places).item;
  return abyssalMark === item.abyssalMark && socketed === item.socketed && closed.prefixes === item.closed.prefixes && closed.suffixes === item.closed.suffixes && item.have.every((m) => have.some((k) => k.text === m.text && (k.fractured || !m.fractured)));
}

const HARDLY = 0.01; // of what it could be, by share: a move that's right for all but that is right
/**
 * The card for what he could be holding after a click on the whole plan, where one move is right for nearly all of it: for those items, or where they differ in a way that
 * doesn't change the move (one of them crafted, say) for the likeliest kind. Where the moves differ it's only the item (`mixedOf`). It says which places it's `at` if that's fewer.
 */
export function handOf(map, places) {
  if (isOneMove(map, places)) return cardOf(map, places);
  const shareOf = (some) => some.reduce((sum, [, share]) => sum + share, 0);
  const most = (some, by) => [...Map.groupBy(some, ([key]) => { const n = map.nodes.get(key); return n.isGoal ? 'done' : isOver(n) ? 'over' : by(n); }).values()].reduce((a, b) => (shareOf(b) > shareOf(a) ? b : a));
  const main = most(places, (n) => moveOf(map, n));
  if (shareOf(main) < (1 - HARDLY) * shareOf(places)) return mixedOf(map, places);
  const its = most(main, (n) => { const [s] = statesOf([[n, 1]], map); return JSON.stringify([s.kind, s.action]); });
  const at = its.map(([key, share]) => [key, share / shareOf(its)]); // what can come of it is a share of all he could be holding
  return { ...cardOf(map, at), at, ...(at.length < main.length && { item: mixedOf(map, main).item }) };
}

/** The card for an item: the move, what it costs, what can come of it, and what it takes to finish from here. Costs in exalts, without the base. */
export function cardOf(map, places) {
  const at = places.map(([key, share]) => [map.nodes.get(key), share]);
  const [[first]] = at;
  if (first.isGoal) return { finished: true, item: itemOf(map, at), toGo: 0 };
  const { uses, repeats, ends } = playedOut(map, at);
  const shown = resultsOf(map, at, ends);
  const rerolls = at.map(([n]) => echoesOf(n, map.out.get(n.key), map.say)).filter((x) => x !== undefined);
  return {
    move: map.act(first), over: isOver(first), cost: mean(at, (n) => n.actionCost ?? 0), uses, repeats, toGo: mean(at, (n) => n.expectedCost ?? 0), secondsToGo: secondsFrom(at), was: mean(at, (n) => n.was ?? n.expectedCost ?? 0), item: itemOf(map, at),
    hit: hitFrom(map, at), results: shown, rest: Math.max(0, 1 - shown.reduce((sum, r) => sum + r.chance, 0)), keepsOne: first.keepsOne === true, reroll: rerolls.length ? Math.min(...rerolls) : undefined,
  };
}
