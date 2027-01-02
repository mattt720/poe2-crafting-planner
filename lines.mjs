// What a line of Whole plan goes by: what anyone can see of an item, and by name what he wants that's on it or too low. Each stage has at most six lines with one move
// each, and he uses the first that fits. recipe.mjs finds them, from the table a solve leaves behind.
import { statesOf } from './rows.mjs';
import { likeliest, lookOf, stageOf } from './stages.mjs';

export const PASTE = 'Paste it'; // what a line says instead of a move, for an item its look isn't enough for
/** What a line can say of an item, in the order it says it. */
const SAYS = ['rarity', 'rune', 'closed', 'green', 'locked', 'on', 'low', 'flux', 'room', 'prefix', 'suffix'];
const OWN = ['rarity', 'flux', 'room', 'prefix', 'suffix', 'green', 'closed', 'locked', 'rune']; // what's said beside what a line goes by, where that isn't enough
const TELLS = {
  low: (seen, which) => (which === true ? seen.low.length > 0 : seen.low.includes(which)), // one that's too low, or any
  on: (seen, all) => all.every((one) => seen.on.includes(one)),
  room: (seen, is) => (seen.prefix || seen.suffix) === is, // on either side
  green: (seen, which) => (which === true ? Boolean(seen.green) : seen.green === which), // a green one he doesn't want, on that side or on any
};
/** Whether an item has that on it. */
export const isSeen = (seen, what, value) => (TELLS[what] ? TELLS[what](seen, value) : seen[what] === value);
/** Whether a line that goes by `when` is for an item that looks like that. */
export const fits = (when, seen) => Object.entries(when).every(([what, value]) => isSeen(seen, what, value));
/** The line he'd use for it, if there's one. */
export const lineFor = (lines, seen) => lines.find((line) => fits(line.when, seen));
/** Which of a stage's lines he comes to with an item that looks like that, or -1. `past` are the looks where the game refuses the first that fits, each with the one he comes to then. */
export const lineOf = ({ lines, past = {} }, seen) => past[JSON.stringify(seen)] ?? lines.findIndex(({ says }) => fits(says, seen));

/** What's seen of each item of a plan that's `planned` (stages.mjs), and the `stage` its lines are under. */
export function seenIn({ map, plan, names }) {
  const known = new Map();
  const hasRune = [true, false].every((is) => plan.nodes.some((n) => Boolean(n.runeIn) === is)); // otherwise there's nothing to tell apart by it
  const look = (n) => {
    const [s] = statesOf([[n, 1]], map);
    const { rarity, closed, isMarked, isSocketed, prefix, suffix } = lookOf(s, plan.limits);
    const exactly = stageOf(n, map.say);
    const stage = plan.under(exactly);
    const [[on], [holds]] = [exactly, stage].map((x) => JSON.parse(x));
    return {
      stage, rarity, closed, mark: isMarked, rune: hasRune ? isSocketed : undefined, prefix: prefix.open, suffix: suffix.open, green: [undefined, 'prefix', 'suffix'][s.desecrated], locked: s.lockedPrefixes + s.lockedSuffixes > 0,
      flux: (n.obstacles ?? []).some((m) => map.say.standIns.some((r) => r.text === m.text)), // a resistance one could turn into a wanted one
      low: n.blocked.map((m) => map.say.mod(m)), on: on.filter((key) => !holds.includes(key)).map((key) => names.get(key) ?? key), // beside what the stage has anyway
    };
  };
  return (n) => { if (!known.has(n.key)) known.set(n.key, look(n)); return known.get(n.key); };
}

/** The items a plan comes by in that `stage`, each with how likely it is on one base and what's seen of it. */
const itemsIn = ({ held: { plan }, look }, stage) => [...plan.comesBy].map(([i, share]) => ({ n: plan.nodes[i], share })).filter(({ n }) => !n.isGoal).map((s) => ({ ...s, seen: look(s.n) })).filter(({ seen }) => seen.stage === stage && !seen.mark);
/** Those he'd do that `line` with, out of the `list` of that stage. Nothing if there are none. */
export function itemsLike(held, stage, list, line) {
  const found = itemsIn(held, stage).filter(({ seen }) => lineOf(list, seen) === line);
  return found.length ? likeliest(found.map(({ n, share }) => [n.key, share])) : undefined;
}
/** Everything they can look like. Going by the lines he can also come by one the plan never has, and then only the item itself says which it is. */
export const looksIn = (held, stage) => [...new Map(itemsIn(held, stage).map(({ seen }) => [JSON.stringify(seen), seen])).values()];

/** Every set of these, the smallest first. */
const setsOf = (all) => all.reduce((sets, one) => [...sets, ...sets.map((set) => [...set, one])], [[]]).sort((a, b) => a.length - b.length);
/**
 * What a line says of the items it's for, so that he picks the same one by reading them from the top: what it goes by, the rarity, and as little more as keeps out the ones that go `past` it
 * because its move isn't there for those. Both are `{ seen, visits }`.
 */
export function saysOf(when, mine, past) {
  const valueOf = (what, seen) => (what === 'room' ? seen.prefix || seen.suffix : seen[what]);
  const same = OWN.filter((what) => !(what in when) && valueOf(what, mine[0].seen) !== undefined && mine.every(({ seen }) => valueOf(what, seen) === valueOf(what, mine[0].seen)));
  const own = (whats) => ({ ...when, ...Object.fromEntries(whats.map((what) => [what, valueOf(what, mine[0].seen)])) });
  const first = same.filter((what) => what === 'rarity');
  const tries = setsOf(same.filter((what) => what !== 'rarity')).map((more) => { const all = own([...first, ...more]); return { all, wrong: past.filter(({ seen }) => fits(all, seen)).reduce((sum, { visits }) => sum + visits, 0) }; });
  const { all } = tries.reduce((a, b) => (b.wrong < a.wrong ? b : a));
  return Object.fromEntries(SAYS.filter((what) => what in all).map((what) => [what, all[what]]));
}
