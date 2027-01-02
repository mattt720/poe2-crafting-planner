// A solved craft made small enough to keep with a saved one: its plan as far as the pages walk through it, and its facts. Six affixes come to about 700 kB.
// A plan is only as good as what it was made with, so each has the planner's `stamp` on it.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';

const HERE = import.meta.dirname;
const NOT_DATA = /^(LICENSE|source\.tar\.gz)$/;
// What a plan and its facts come from, beside engine/. A change to any of these makes the ones he has old.
export const MADE_BY = ['rules.txt', 'mechanics.txt', 'fluxes.json', 'craft.mjs', 'facts.mjs', 'fluxes.mjs', 'lines.mjs', 'looks.mjs', 'moves.mjs', 'pace.mjs', 'packed.mjs', 'plays.mjs', 'read.mjs', 'recipe.mjs', 'routes.mjs', 'rows.mjs', 'rules.mjs', 'solve.mjs', 'stages.mjs', 'table.mjs', 'walker.mjs'];
let known;
/** What tells this planner's plans from another version's: its engine, its data, its rules, and the code that makes a plan. */
export function stamp() {
  const engine = () => readdirSync(join(HERE, 'engine')).filter((f) => !NOT_DATA.test(f)).sort().map((f) => join('engine', f));
  known ??= [...engine(), ...MADE_BY].reduce((hash, f) => hash.update(f).update(readFileSync(join(HERE, f))), createHash('sha256')).digest('hex');
  return known;
}

/** Anything plain, squeezed: quality 5 takes a tenth of a second for six affixes, and the best one saves 6% more in three times that. */
export const squeeze = (x) => { const raw = serialize(x); return brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }); };
export const unsqueeze = (buffer) => deserialize(brotliDecompressSync(buffer));

const OWN = 'held '; // what the states of a plan from an item he held begin with (solve.mjs)
const lookUp = ({ positions, obstacles, locate, actions }) => ({ positions, obstacles, locate, actions });

const IN_TIME = ['weight', 'seconds', 'secondsToGo']; // what pace.mjs puts on each state, as far as a page or a choice between moves needs it. A plan from before it has none
/**
 * A plan that's open to walk through (`openPlan` in solve.mjs), as `map` has it now. Of the engine's table only what it takes to look an item up is kept: an
 * item the plan never meets has to be solved then, where the whole table could still place it. The numbers are cut to 7 digits.
 */
export function packPlan({ job, plan: { white, standIns, clearing, plan, own }, map, at }) {
  const nodes = [...map.nodes.values()];
  const place = new Map(nodes.map((n, i) => [n.key, i]));
  const outs = nodes.map((n) => map.out.get(n.key));
  return squeeze({
    job, white, standIns, clearing, at,
    nodes: nodes.map(({ visitRate, depth, isStart, expectedCost, actionCost, weight, seconds, secondsToGo, clicksToGo, basesToGo, ...n }) => n),
    left: Float32Array.from(nodes, (n) => n.expectedCost ?? NaN), cost: Float32Array.from(nodes, (n) => n.actionCost ?? NaN), time: IN_TIME.map((key) => Float32Array.from(nodes, (n) => n[key] ?? NaN)),
    ways: Uint32Array.from(outs, (out) => out.length), to: Uint32Array.from(outs.flatMap((out) => out.map(([n]) => place.get(n.key)))), odds: Float32Array.from(outs.flatMap((out) => out.map(([, p]) => p))),
    table: lookUp(plan.routes), own: own && { table: lookUp(own.plan.routes), locked: own.locked },
  });
}

/** The same plan again: `{ job, plan }`, for `openPlan`. */
export function unpackPlan(buffer) {
  const { job, white, standIns, clearing, at, nodes, left, cost, time = [], ways, to, odds, table, own } = unsqueeze(buffer);
  const timeOf = (i) => Object.fromEntries(time.flatMap((of, k) => (Number.isNaN(of[i]) ? [] : [[IN_TIME[k], of[i]]])));
  const all = nodes.map((n, i) => ({ ...n, ...(!Number.isNaN(left[i]) && { expectedCost: left[i] }), ...(!Number.isNaN(cost[i]) && { actionCost: cost[i] }), ...timeOf(i) }));
  let next = 0;
  const edges = nodes.flatMap((n, i) => Array.from({ length: ways[i] }, () => { const e = { from: n.key, to: nodes[to[next]].key, prob: odds[next] }; next += 1; return e; }));
  /** The engine's table over those of its plan's states: their keys, and what's left to pay from each. */
  const tableOf = (kept, isIts, keyOf) => ({ ...kept, keys: nodes.filter(isIts).map((n) => keyOf(n.key)), value: [...left].filter((_, i) => isIts(nodes[i])) });
  const isOwn = ({ key }) => key.startsWith(OWN);
  return { job, plan: {
    graph: { nodes: all, edges }, at, white, standIns, clearing, plan: { routes: tableOf(table, (n) => !isOwn(n), (key) => key) },
    own: own && { plan: { routes: tableOf(own.table, isOwn, (key) => key.slice(OWN.length)) }, locked: own.locked },
  } };
}

/** The facts of an answer without what can be done with them: the plan itself is kept apart, and the prices of other hours aren't kept. */
export function plainFacts(facts) {
  const bare = (x) => {
    if (typeof x === 'function') return undefined;
    if (Array.isArray(x)) return x.map(bare);
    if (x instanceof Map) return new Map([...x].map(([key, value]) => [key, bare(value)]));
    return x?.constructor === Object ? Object.fromEntries(Object.entries(x).flatMap(([key, value]) => (typeof value === 'function' || key === 'walk' ? [] : [[key, bare(value)]]))) : x;
  };
  return bare(facts);
}

/** Whether another version of the planner made that plan (`by`), so that its odds, its costs and even its moves may not be right any more. */
export const isOutdated = (solved) => Boolean(solved?.by && solved.by !== stamp());

/** A solved craft to keep: how it was asked for and its facts, the lines of Whole plan where they're found, and its plan. One that was opened from an earlier planner stays that planner's (`by`). It asks the plan for its part right away, so the plan may be let go of after. */
export async function packSolved({ job, facts, walk, by = stamp() }, league) {
  const plan = walk?.pack();
  const about = squeeze({ job, facts: plainFacts(facts), lists: walk?.lists });
  return serialize({ stamp: by, league, about, plan: await plan });
}
/** Facts by the names they go by now. What had no price was called after the Fluxes before Astrid's Creativity could be one of them. */
const asNow = ({ fluxesLeftOut, ...facts }) => ({ ...(fluxesLeftOut && { unpricedToo: fluxesLeftOut }), ...facts });
/** What that was, with its `plan` still packed, and which planner it's `by`. Nothing if it's for another `league`. */
export function unpackSolved(buffer, league) {
  const kept = deserialize(buffer);
  if (league && kept.league !== league) return undefined;
  const { facts, ...about } = unsqueeze(Buffer.from(kept.about));
  return { ...about, facts: facts && asNow(facts), by: kept.stamp, plan: kept.plan && Buffer.from(kept.plan) };
}
