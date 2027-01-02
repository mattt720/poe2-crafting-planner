// What he can see of an item, a place at a time, so that he can say which of two it is. Where the next move hangs on that, these are the few small items he picks
// from ("How does it look now?"): as few as tell the moves apart, and with one side only where the other doesn't matter.
import { isOver, statesOf } from './rows.mjs';
import { moveOf } from './stages.mjs';

const SIDES = ['prefix', 'suffix'];
const HARDLY = 0.005; // of all it could be: less than this is no reason to show more, and isn't shown itself
const KINDS = ['got', 'low', 'other', 'mark', 'closed', 'green', 'locked']; // in this order on a side. Plain ones nobody asked for come after them

const shareOf = (some) => some.reduce((all, [, share]) => all + share, 0);
const by = (xs, key) => [...Map.groupBy(xs, key).values()];

/**
 * One side of an item: what's `named` on it, how many others nobody asked for, fewest and most (`junk`), and how many places it `holds`. Of what's named
 * its `labels` say which: one he wants that he's `got`, a roll of it that's too `low`, or an `other` that's in the way of it.
 */
function sideOf(type, s, { say, either }, limits) {
  const { n } = s;
  const isGreen = (m) => [n.desecratedTarget, n.desecratedObstacle].includes(m.text);
  const spare = (m) => say.standIns.find((r) => r.text === m.text);
  const named = (all, kind) => (all ?? []).filter((m) => m.type === type).map((m) => ({ kind, labels: [spare(m)?.label ?? (kind === 'other' ? m.text : say.mod(m))], spare: Boolean(spare(m)), green: isGreen(m), crafted: Boolean(m.crafted && either.has(`${m.type}|${m.text}`)), fractured: Boolean(n.fractured?.mods.includes(m.text)) }));
  const many = (count, kind) => Array.from({ length: count ?? 0 }, () => ({ kind }));
  const known = [...named(n.present, 'got'), ...named(n.blocked, 'low'), ...named(n.obstacles, 'other')];
  const plain = n[type === 'prefix' ? 'junkPrefixes' : 'junkSuffixes'];
  const green = s.desecrated === SIDES.indexOf(type) + 1 && !known.some((m) => m.green && m.kind !== 'got') && plain > 0 ? 1 : 0;
  return {
    named: [...known, ...many(n.abyssalMark === type ? 1 : 0, 'mark'), ...many(n.closed?.[`${type}es`], 'closed'), ...many(green, 'green'), ...many(s[type === 'prefix' ? 'lockedPrefixes' : 'lockedSuffixes'], 'locked')],
    junk: [plain - green, plain - green], holds: (limits[n.rarity]?.[type] ?? 0) + (n.fractured?.room === type ? 1 : 0),
  };
}

// ---- Saying less. Each of these leaves something out of a look, if the moves can still be told apart without it.
const without = (type) => (look) => ({ ...look, [type]: undefined });
const sides = (change) => (look) => ({ ...look, ...Object.fromEntries(SIDES.map((type) => [type, look[type] && change(look[type])])) });
/** Those of a kind as ones nobody asked for. */
const plainly = (kind) => sides((side) => { const left = side.named.filter((m) => m.kind !== kind); const more = side.named.length - left.length; return { ...side, named: left, junk: side.junk.map((n) => n + more) }; });
/** The same for one that's too low, but not where that's on all of them: then naming it tells him it's the one he has. */
const lowPlainly = (say, looks) => {
  const lowOf = (look) => SIDES.flatMap((type) => (look[type]?.named ?? []).filter((m) => m.kind === 'low').flatMap((m) => m.labels)).sort().join();
  return lowOf(looks[0]) && looks.every((look) => lowOf(look) === lowOf(looks[0])) ? (look) => look : plainly('low');
};
/** Whichever of the resistances for a Flux one is. */
const anyOf = ({ standIns }) => { const all = standIns.map((r) => r.label); return sides((side) => ({ ...side, named: side.named.map((m) => (m.spare ? { ...m, labels: all } : m)) })); };
const unmarked = (mark) => sides((side) => ({ ...side, named: side.named.map((m) => ({ ...m, [mark]: false })) }));
const LESS = [() => without('rune'), () => without('prefix'), () => without('suffix'), () => unmarked('crafted'), () => unmarked('green'), () => unmarked('fractured'), () => plainly('other'), lowPlainly, () => plainly('green'), () => plainly('locked'), anyOf];

const namesOf = (look) => JSON.stringify([look.rarity, look.rune, ...SIDES.map((type) => look[type] && [look[type].holds, ...look[type].named.map((m) => JSON.stringify(m)).sort()])]);
const keyOf = (look) => JSON.stringify([namesOf(look), SIDES.map((type) => look[type]?.junk)]);
const mainOf = (all) => by(all, (x) => x.move).reduce((a, b) => (shareOf(b.map((x) => x.pair)) > shareOf(a.map((x) => x.pair)) ? b : a));
/** How much of it would get the wrong move, if he only went by these looks. */
const wrongOf = (all) => by(all, (x) => keyOf(x.look)).reduce((sum, mine) => sum + shareOf(mine.map((x) => x.pair)) - shareOf(mainOf(mine).map((x) => x.pair)), 0);

/** Two looks as one that says "one or two of them", where they get the same move and nothing with another move would fit it too. */
function together(groups) {
  const range = (a, b) => [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
  const meet = (a, b) => SIDES.every((type) => !a[type] || (a[type].junk[0] <= b[type].junk[1] && b[type].junk[0] <= a[type].junk[1]));
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
    const [a, b] = [groups[i], groups[j]];
    if (a.move !== b.move || namesOf(a.look) !== namesOf(b.look)) continue;
    const look = { ...a.look, ...Object.fromEntries(SIDES.map((type) => [type, a.look[type] && { ...a.look[type], junk: range(a.look[type].junk, b.look[type].junk) }])) };
    if (groups.some((g) => g.move !== a.move && namesOf(g.look) === namesOf(look) && meet(g.look, look))) continue;
    return together([...groups.filter((g) => g !== a && g !== b), { ...a, look, pairs: [...a.pairs, ...b.pairs] }]);
  }
  return groups;
}

/**
 * The looks an item at these `[node, share]` can have, likeliest first, each with the places it's `at` and its `chance`. Two with different moves can look the
 * same: then it's one look, and only the item itself can say.
 */
export function looksOf(map, pairs, limits) {
  const all = shareOf(pairs);
  const states = statesOf(pairs, map);
  const moveFor = (n) => (n.isGoal ? 'done' : isOver(n) ? 'over' : moveOf(map, n));
  const seen = pairs.map((pair, i) => ({ pair, move: moveFor(pair[0]), look: { rarity: pair[0].rarity, rune: Boolean(pair[0].runeIn), ...Object.fromEntries(SIDES.map((type) => [type, sideOf(type, states[i], map, limits)])) } }));
  const most = wrongOf(seen) + HARDLY * all;
  const told = LESS.reduce((now, lessOf) => { const less = lessOf(map.say, now.map((x) => x.look)); const next = now.map((x) => ({ ...x, look: less(x.look) })); return wrongOf(next) <= most && SIDES.some((type) => next[0].look[type]) ? next : now; }, seen);
  const groups = by(told, (x) => keyOf(x.look)).map((mine) => ({ look: mine[0].look, move: mainOf(mine)[0].move, pairs: mine.map((x) => x.pair) })).filter((g) => shareOf(g.pairs) >= HARDLY * all);
  return together(groups).map(({ look, pairs: mine }) => {
    const chance = shareOf(mine);
    const named = (side) => side && { ...side, named: side.named.toSorted((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)) };
    const isSure = shareOf(mainOf(mine.map((pair) => ({ pair, move: moveFor(pair[0]) }))).map((x) => x.pair)) >= (1 - HARDLY) * chance;
    return { ...(!isSure && { vague: true }), chance: chance / all, at: mine.map(([n, share]) => [n.key, share / chance]), rarity: look.rarity, rune: look.rune, prefix: named(look.prefix), suffix: named(look.suffix) };
  }).sort((a, b) => b.chance - a.chance);
}
