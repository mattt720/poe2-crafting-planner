// Plays a plan out thousands of times: the cost 80% of crafts stay under, and what they use up. And what one go at a step takes, by the currencies it names.
import { nameListings, priceAt } from './prices.mjs';
import { isOver } from './rows.mjs';

const RUNS = 20_000; // crafts played out. The engine's own count can hang on how fast the computer is
const STEP = 1.1; // times as much, from one hundredth of the crafts to the next, is a jump
export const BASE = 'base'; // what a new white one is called among what a craft uses

/**
 * The cost 80% of crafts stay under, out of what each share of them does (`at`). Where it jumps right above 80%, luck in the playing out decides which
 * side of the jump that is, so it's the dearer side: two items one certain step apart came out at 4.35 and 7.22 div.
 */
export const eightyOf = (at) => (at(0.81) > at(0.8) * STEP ? at(0.81) : at(0.8));
/** The same from the engine's own playing out, by its list of what each hundredth costs. */
export const playedEightyOf = (percentiles) => percentiles && eightyOf((share) => percentiles[Math.round(share * 100)]);

/** The currencies a step names, the longest first, so that "Greater Chaos Orb" isn't also a "Chaos Orb". */
export function namedIn(action, names) {
  let text = action;
  return [...new Set(names.values())].sort((a, b) => b.length - a.length).filter((name) => { const has = text.includes(name); text = text.replaceAll(name, ''); return has; });
}

/**
 * What one go at a step takes, `[[listing, count]]`, by the currencies it names and what it costs. It takes one of each, but for three it can take more or
 * less than one of: a Hide per modifier marked, catalysts up to 20% quality, and an Abyssal Echoes only when the first reveal misses. Those get what's left of the cost.
 */
export function takerFor(names, sheet) {
  const listings = new Map([...names].map(([listing, name]) => [name, listing]));
  const known = new Map();
  const namesIn = (action) => { if (!known.has(action)) known.set(action, namedIn(action, names).map((name) => listings.get(name))); return known.get(action); };
  return (action, cost) => {
    const named = namesIn(action);
    const odd = named.find((listing) => names.get(listing) === 'Omen of Abyssal Echoes' || /^(mark:|catalyst_)/.test(listing));
    const left = cost - named.reduce((sum, listing) => sum + (listing === odd ? 0 : priceAt(sheet, listing)), 0);
    return named.map((listing) => [listing, listing === odd ? left / priceAt(sheet, listing) : 1]);
  };
}

/** What the plan's move takes for each state of it, `[[name, count]]`, or a new `BASE`. `act` says what that move is. */
export function takesOn({ act }, sheet, data, currency) {
  const { names } = nameListings(sheet, data, currency);
  const takes = takerFor(names, sheet);
  return (n) => (isOver(n) ? [[BASE, 1]] : takes(act(n), n.actionCost ?? 0).map(([listing, count]) => [names.get(listing), count]));
}

/** Numbers from 0 to 1 that look like chance and are the same every time, so that the same craft gives the same answer. */
function chanceFrom(seed) {
  let at = seed;
  return () => { at = (at + 0x6d2b79f5) | 0; let t = Math.imul(at ^ (at >>> 15), 1 | at); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const at = (sorted, share) => sorted[Math.floor(RUNS * share)];

/**
 * Plays the plan in this `graph` out from `root`: `eighty`, the cost 80% of crafts stay under, and with `takes` what they `used`: `{ name, mean, often, middle, enough }`,
 * `often` being the share of crafts that need any, `middle` how many are enough for half of them and `enough` for 4 in 5. `takes` gives what a state's move takes, `[[name, count]]`. Part of one is one that often.
 */
export function playedThrough(graph, root, takes) {
  const counts = new Map();
  const into = (name) => { if (!counts.has(name)) counts.set(name, new Int32Array(RUNS)); return counts.get(name); };
  const taken = (n) => (takes?.(n) ?? []).map(([name, count]) => ({ counts: into(name), whole: Math.floor(count + 1e-6), part: count % 1 > 1e-6 && count % 1 < 1 - 1e-6 ? count % 1 : 0 }));
  const nodes = new Map(graph.nodes.map((n) => [n.key, { cost: n.actionCost ?? 0, goal: n.isGoal, out: [], takes: n.isGoal ? [] : taken(n) }]));
  for (const e of graph.edges) nodes.get(e.from).out.push([nodes.get(e.to), e.prob]);
  const [random, luck] = [chanceFrom(1), chanceFrom(2)]; // apart, so that counting doesn't change what comes up
  const costs = Float64Array.from({ length: RUNS }, (_, run) => {
    let spent = 0;
    for (let n = nodes.get(root); !n.goal;) {
      spent += n.cost;
      for (const t of n.takes) t.counts[run] += t.whole + (t.part && luck() < t.part ? 1 : 0);
      let r = random();
      n = (n.out.find(([, p]) => (r -= p) < 0) ?? n.out.at(-1))[0];
    }
    return spent;
  }).sort();
  const used = [...counts].map(([name, count]) => { const sorted = count.sort(); return { name, mean: sorted.reduce((sum, x) => sum + x, 0) / RUNS, often: sorted.filter((x) => x > 0).length / RUNS, middle: at(sorted, 0.5), enough: at(sorted, 0.8) }; });
  return { eighty: eightyOf((share) => at(costs, share)), used };
}
