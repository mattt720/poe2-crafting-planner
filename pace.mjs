// What a craft costs in time: the seconds each thing takes, the prices with that time in them for the engine, and its plan back in real currency afterwards.
// Everything else here is about one rate: what a second is worth. It solves nothing itself. crafting/discovery.md, "Time as a cost", says why it's done like this.
import { takerFor } from './plays.mjs';
import { listingsOf, priceAt, repriced } from './prices.mjs';
import { isOver } from './rows.mjs';

export const CHEAPEST = 'cheapest';
/** The settings, and the seconds a new base counts as in each. It takes `BASE_TAKES` whichever it is, and that's what he's shown. */
const BASE_TAKES = 15; // counted in play
const COUNTS_AS = { [CHEAPEST]: 0, quicker: BASE_TAKES, few: 120 };
export const TIMES = Object.keys(COUNTS_AS);
/** Seconds for one of each thing, the first that fits its listing. Guesses, all but the base: with the clicks at two to three times this, Quicker still saved time nearly everywhere it does now. */
const TAKES = [
  [/^(bone:|desecrate)/, 8], // with its reveal
  [/^mark:/, 5], // with its reforge
  [/^(chaos|catalyst)/, 1], // one click after another on the same item
  [/./, 2], // any other orb, an Essence, an Alloy, a Flux, an omen
];
const WORTH = 1 / 3; // of what the cheapest plan costs a second. So 1% more is only ever paid for 3% of the time
const HOUR = 3600;
const STILL = 1e-9; // what a round still moves when it's done
const ROUNDS = 50_000;
const SAME = 1e-4; // of a cost or a time: two solves of one plan come this near
const LEAP = 50; // rounds between filling in what's missing

const secondsOf = (listing) => TAKES.find(([is]) => is.test(listing))[1];

/** What a second is worth in exalts to this job. Nothing at Cheapest. */
const rateOf = ({ time = CHEAPEST, perHour }) => {
  if (!Object.hasOwn(COUNTS_AS, time)) throw new Error(`I don't know the time setting "${time}". It's one of ${TIMES.join(', ')}.`);
  if (time === CHEAPEST) return 0;
  if (!(perHour > 0)) throw new Error(`"${time}" needs what an hour is worth (perHour).`);
  return perHour / HOUR;
};
export const isTimed = (job) => rateOf(job) > 0;

/** The job as the engine is asked it: its prices and its base with what their seconds are worth in them. */
export function withTime(job) {
  const rate = rateOf(job);
  if (!rate) return job;
  const { sheet, startCost, time } = job;
  return { ...job, startCost: startCost + rate * COUNTS_AS[time], sheet: repriced(sheet, listingsOf(sheet).filter((l) => priceAt(sheet, l) !== undefined).map((l) => [l, priceAt(sheet, l) + rate * secondsOf(l)])) };
}

/** What an hour is worth, in exalts, by a plan at Cheapest: a third of what an hour of it costs, its first base in both. */
export const perHourOf = ({ whole }) => (WORTH * whole.cost * HOUR) / whole.seconds;

/** The seconds a plan takes on average, from the item he holds or with the first base too. A plan from before there was any time has none. */
export const takesIn = ({ seconds }, holding) => (seconds === undefined ? undefined : seconds + (holding ? 0 : BASE_TAKES));
/** What a plan is next to the `cheapest` for the same item, by what each was worked out to: more `cost` in exalts, `seconds` and `bases`, and whether it's the same one. */
export function nextTo(plan, cheapest) {
  const more = (of) => of(plan) - of(cheapest);
  const isAs = (of) => Math.abs(more(of)) <= SAME * of(cheapest);
  return { cost: more((p) => p.cost), seconds: more((p) => p.seconds), bases: more((p) => p.overs.times), isSame: isAs((p) => p.cost) && isAs((p) => p.seconds) };
}

/** What goes between plans and moves: cost and time together where time counts, and the cost where it doesn't. What he sees is the cost. */
export const weightOf = (solved) => solved.weight ?? solved.cost;

/**
 * What's left from each state where its move takes `fixed` and it goes on to the others `into` by their `share`. It goes round until nothing moves, wherever it started, so a leap that was no good only
 * costs time. Nothing where that never happens.
 */
function settledFrom(fixed, { first, into, share, stays }) {
  const left = new Float64Array(fixed.length);
  const round = () => {
    let moved = 0;
    for (let i = fixed.length - 1; i >= 0; i--) { // from the end, where what's left is known first
      let now = fixed[i];
      for (let k = first[i]; k < first[i + 1]; k++) now += share[k] * left[into[k]];
      now /= 1 - stays[i];
      moved = Math.max(moved, Math.abs(now - left[i]));
      left[i] = now;
    }
    return moved;
  };
  let sure = { left, moved: Infinity }; // what there was before the last leap
  for (let n = 1, next = LEAP, gap = LEAP; n < ROUNDS; n++) {
    const moved = round();
    if (moved <= STILL) return left;
    if (n < next) continue;
    if (moved > sure.moved) { left.set(sure.left); gap *= 2; sure = { left, moved: Infinity }; } else { sure = { left: left.slice(), moved }; leap(left, round); }
    next = n + gap;
  }
  return undefined;
}
/** What's missing shrinks by the same part each round before long, so this fills it all in at once: a craft of 100 bases takes thousands of rounds otherwise. */
function leap(left, round) {
  const [a, , b] = [left.slice(), round(), left.slice()];
  round();
  let [of, all] = [0, 0];
  for (let i = 0; i < left.length; i++) { of += (left[i] - b[i]) * (b[i] - a[i]); all += (b[i] - a[i]) ** 2; }
  const part = of / all;
  if (part > 0 && part < 1) for (let i = 0; i < left.length; i++) left[i] += ((left[i] - b[i]) * part) / (1 - part);
}

/**
 * What it takes to finish from each of these states, in `clicks` (seconds) and new `bases`. `known` are the states that's settled for, by key. Without them the white base is, by the share of
 * tries that start over, because a craft of 100 bases takes too many rounds otherwise. Nothing where that can't be settled.
 */
function leftFrom({ nodes, edges }, white, clicks, known) {
  const open = nodes.filter((n) => !n.isGoal);
  const at = new Map(open.map((n, i) => [n.key, i]));
  const count = open.length;
  const ways = Array.from({ length: count }, () => []);
  const [stays, fixedClicks, fixedBases, overs] = Array.from({ length: 4 }, () => new Float64Array(count));
  for (const [i, n] of open.entries()) { if (isOver(n)) fixedBases[i] = 1; else fixedClicks[i] = clicks(n); }
  for (const { from, to, prob } of edges) {
    const i = at.get(from);
    if (i === undefined) continue;
    const done = known?.get(to);
    if (done?.isGoal) continue;
    if (done) { fixedClicks[i] += prob * done.clicksToGo; fixedBases[i] += prob * done.basesToGo; }
    else if (!known && to === white) overs[i] += prob;
    else if (to === from) stays[i] += prob;
    else if (at.has(to)) ways[i].push([at.get(to), prob]);
  }
  const first = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) first[i + 1] = first[i] + ways[i].length;
  const into = Uint32Array.from(ways.flatMap((w) => w.map(([j]) => j)));
  const share = Float64Array.from(ways.flatMap((w) => w.map(([, p]) => p)));
  const settled = (fixed) => settledFrom(fixed, { first, into, share, stays });
  const [time, bases, again] = [fixedClicks, fixedBases, overs].map(settled);
  if (!time || !bases || !again) return undefined;
  const start = at.get(white);
  const whole = (xs) => (known || start === undefined ? 0 : xs[start] / (1 - again[start]));
  const [fromClicks, fromBases] = [whole(time), whole(bases)];
  return new Map(open.map((n, i) => [n.key, { clicksToGo: time[i] + again[i] * fromClicks, basesToGo: bases[i] + again[i] * fromBases }]));
}

/**
 * A plan's graph with the time each state's move takes (`seconds`) and what's left (`secondsToGo`), a base at what it really takes. Where the job counts time, its costs are turned back
 * into currency: the engine had the seconds in them, a base at what the setting counts it as. What they were is each state's `weight`, for whatever picks between moves.
 * `job` is what he asked and not what the engine was, `act` a state's move in words, and `names` the listings by name. With `known`, the states of a plan that was done already, only the ones it hasn't got are
 * worked out, and the one at `anew`: that's another move on an item the plan has one for.
 */
export function paced(graph, { job, white, act, names, known, anew }) {
  const [rate, asked] = [rateOf(job), withTime(job)];
  const takes = takerFor(names, asked.sheet);
  const clicksOf = new Map();
  const clicks = (n) => { if (!clicksOf.has(n)) clicksOf.set(n, isOver(n) ? 0 : takes(act(n), n.actionCost ?? 0).reduce((sum, [listing, of]) => sum + of * secondsOf(listing), 0)); return clicksOf.get(n); };
  const isNew = (n) => !known || n.key === anew || !known.has(n.key);
  const left = leftFrom({ nodes: graph.nodes.filter(isNew), edges: graph.edges }, white, clicks, known);
  if (!left && rate) throw new Error("The time this takes never settles, so it can't be planned by time.");
  if (!left) return graph;
  const nodes = graph.nodes.map((n) => {
    if (n.isGoal) return n;
    if (!isNew(n)) return { ...n, ...timeOf(known.get(n.key)) };
    const { clicksToGo, basesToGo } = left.get(n.key);
    const time = { seconds: isOver(n) ? BASE_TAKES : clicks(n), secondsToGo: clicksToGo + basesToGo * BASE_TAKES, clicksToGo, basesToGo };
    if (!rate) return { ...n, ...time };
    const counted = isOver(n) ? COUNTS_AS[job.time] : clicks(n);
    return { ...n, ...time, weight: n.expectedCost, actionCost: n.actionCost - rate * counted, expectedCost: n.expectedCost - rate * (clicksToGo + basesToGo * COUNTS_AS[job.time]) };
  });
  return { ...graph, nodes };
}
const timeOf = ({ seconds, secondsToGo, clicksToGo, basesToGo, weight, actionCost, expectedCost }) => ({ seconds, secondsToGo, clicksToGo, basesToGo, ...(weight !== undefined && { weight, actionCost, expectedCost }) });
/** What a whole craft from a white base takes, its first base included: that's what the rate goes by. */
export const wholeOf = (start, startCost) => ({ cost: start.expectedCost + startCost, seconds: start.secondsToGo + BASE_TAKES, bases: start.basesToGo + 1 });
