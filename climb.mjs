// The lesser versions of an item he wants: which to cost, in what order, which one is the pick, and which to show beside it. It solves nothing itself: `solve` is handed in.
import { LOWER } from './tiers.mjs';

const PAYS = 4; // the pick has the most worth to this power for its cost. Anything from 2.5 to 6 picks the same on the boots this was tried on
const APART = 1.1; // times the cost of the one before, or it isn't worth a place of its own
const BESIDE = 2; // versions shown on each side of the pick
const NEAR = 0.01; // of the cheapest affix's cost: two that are this close cost the same
const TRIES = 4; // versions tried under the first one that's over the budget

/** What the versions of the last item he asked about cost, by what they want: the same ones for as long as nothing they rest on has changed. */
export class Costed {
  #last = {};
  async at({ target, prices, choices }, feeds) {
    const { prices: { sheet } = {} } = await feeds.catch(() => ({}));
    const { want, ...rest } = target;
    const of = JSON.stringify([Object.keys(want), rest, prices, choices, sheet?.updatedAt]);
    if (this.#last.of !== of) this.#last = { of, facts: new Map() };
    return this.#last.facts;
  }
}

/** How much of its best tier's lowest roll a tier has, 0 to 1. One without a number is worth the same as any other affix at its best. */
function worthAt(mod, tier) {
  const [mine, best] = [mod.tiers.at(-tier), mod.tiers.at(-1)].map((t) => t.ranges.map(([low, high]) => Math.min(Math.abs(low), Math.abs(high))));
  const shares = mine.flatMap((low, i) => (best[i] ? [Math.min(1, low / best[i])] : []));
  return shares.length ? shares.reduce((sum, x) => sum + x, 0) / shares.length : 1;
}

/** The tiers a version may have of an affix, worst first: the one he asked for, the worst one he'll take, and one between. */
const between = (asked, worst) => [...new Set([worst, Math.ceil((asked + worst) / 2), asked])].map((t) => [t]);
/**
 * What each affix he wants can be, worst first: `{ name, mod, tiers, worth }`, where a level is a place in `tiers` and 0 is without it. One that's `locked` has to be
 * there. `worst` has the worst tier he'll take of each. Without one that's as he asked where it's locked, and up to two lower where it isn't. A version is one level
 * for each of them. `modOf` gives a modifier by its name in a craft.
 */
export function choicesFor({ want: { anyOf, ...want } }, locked, modOf, worst = {}) {
  return Object.entries(want).map(([name, asked]) => {
    const mod = modOf(name);
    const lower = (by) => { const tiers = [asked].flat().map((t) => t + by); return tiers.every((t) => t <= mod.tiers.length) ? [tiers] : []; };
    const tiers = [[], ...(worst[name] ? between(asked, worst[name]) : [...(locked.includes(name) ? [] : Array.from({ length: LOWER }, (_, i) => lower(LOWER - i)).flat()), [asked].flat()])];
    return { name, mod, tiers, locked: locked.includes(name), worth: tiers.map((ts) => ts.reduce((sum, t) => sum + worthAt(mod, t), 0)) };
  });
}

export const worthOf = (choices, version) => version.reduce((sum, level, i) => sum + choices[i].worth[level], 0);
const isWhole = (choices, version) => version.every((level, i) => level === choices[i].tiers.length - 1);
/** The least he'd take: only what's locked, at its worst. */
const leastOf = (choices) => choices.map((c) => (c.locked ? 1 : 0));
/** Whether there's nothing to choose about an affix. */
const isSet = (c) => c.locked && c.tiers.length === 2;

/** This version as a craft of its own, without the runes only a left-out affix needed. */
export function craftOf(given, choices, version, runeOf) {
  const { anyOf } = given.want;
  const left = choices.flatMap((c, i) => (version[i] ? [{ ...c, tiers: c.tiers[version[i]] }] : []));
  const needs = (rune) => left.some((c) => c.tiers.length > 1 || runeOf(c.mod) === rune); // several of one modifier take an Aldur rune
  return { ...given, ...(given.runes && { runes: given.runes.filter(needs) }), want: { ...Object.fromEntries(left.map((c) => [c.name, c.tiers.length > 1 ? c.tiers : c.tiers[0]])), ...(anyOf && { anyOf }) } };
}

/** The craft without the affixes he said may be `any`thing: nobody asked for those. */
export function withAny(given, any, modOf, runeOf) {
  if (!any.length) return given;
  const choices = choicesFor(given, Object.keys(given.want), modOf);
  return craftOf(given, choices, choices.map(({ name }) => (any.includes(name) ? 0 : 1)), runeOf);
}

/** Each affix by itself, at each tier it can have: `[place, level]`. What those cost says in which order to add them, and they take a second each. */
export const loneOnes = (choices) => choices.flatMap((c, i) => (isSet(c) ? [] : c.tiers.slice(1).map((_, at) => [i, at + 1])));
export const onlyThat = (choices, place, level) => choices.map((_, i) => (i === place ? level : 0));

const same = (a, b) => a.every((level, i) => level === b[i]);
const withLevel = (version, place, level) => version.map((x, i) => (i === place ? level : x));
/**
 * The way up from what's locked to the item he asked for, one affix or one better tier at a time: whatever adds most for what it's likely to cost comes first.
 * `alone(place, level)` is what an affix costs by itself. How much dearer than the cheapest of them it is stands for how much dearer it makes any version. Against every
 * version of four items costed, the pick on this way up was the best of all of them, after 3 to 7 solves instead of up to 63.
 */
export function wayUp(choices, alone) {
  const least = Math.min(...loneOnes(choices).map(([i, level]) => alone(i, level)));
  const dearer = (place, level) => (level && !isSet(choices[place]) ? alone(place, level) / least : 1);
  const likely = (version) => least * version.reduce((product, level, i) => product * dearer(i, level), 1);
  const from = leastOf(choices);
  const way = from.some(Boolean) ? [from] : [];
  for (let at = from; !isWhole(choices, at);) {
    const rate = (v) => (worthOf(choices, v) - worthOf(choices, at)) / Math.max(least * NEAR, likely(v) - likely(at));
    const ups = at.flatMap((level, i) => choices[i].tiers.slice(level + 1).map((_, up) => withLevel(at, i, level + 1 + up)));
    const possible = ups.filter((v) => Number.isFinite(likely(v)));
    if (!possible.length) break; // what's left can't be made or priced
    at = possible.reduce((best, v) => (rate(v) > rate(best) ? v : best));
    way.push(at);
  }
  return way;
}
/**
 * Where a budget runs out before `over`: the versions of that one with a single affix lower or gone that are still worth more than the pick, best first. One of them may fit.
 * With these the pick has 96% of the worth of the best one there is for the budget, on average over 90 budgets on three items.
 */
export const under = (choices, over, least) => over.flatMap((level, i) => Array.from({ length: level }, (_, lower) => withLevel(over, i, lower)).filter((v) => v[i] || !choices[i].locked))
  .filter((v) => v.some(Boolean) && worthOf(choices, v) > least).sort((a, b) => worthOf(choices, b) - worthOf(choices, a)).slice(0, TRIES);

/**
 * The pick out of the versions costed so far, `{ version, avg, most }` cheapest first, and whether it's `settled`: nothing dearer could take its place. With a `budget`
 * it's the best one that 80% of crafts finish under it, or the cheapest there is with `over` if none do. Without, it's the one with the most worth for its cost.
 */
export function pickOf(choices, costed, budget) {
  if (!costed.length) return { settled: false };
  if (budget !== undefined) {
    const fits = costed.filter((c) => c.most <= budget);
    const best = fits.reduce((so, c) => (!so || worthOf(choices, c.version) >= worthOf(choices, so.version) ? c : so), undefined);
    return { pick: best ?? costed[0], over: !best, settled: costed.some((c) => c.most > budget) };
  }
  const value = ({ avg }, worth) => worth ** PAYS / avg;
  const pick = costed.reduce((so, c) => (value(c, worthOf(choices, c.version)) > value(so, worthOf(choices, so.version)) ? c : so));
  const all = choices.reduce((sum, c) => sum + c.worth.at(-1), 0);
  return { pick, settled: value(costed.at(-1), all) <= value(pick, worthOf(choices, pick.version)) };
}

/** The versions to show, cheapest first: the pick, and up to two on each side that are clearly cheaper or dearer than the one before. Of some that cost about the same it's the best. */
export function shownFrom(costed, pick) {
  const at = costed.indexOf(pick);
  const down = costed.slice(0, at).reduceRight((kept, c) => (c.avg * APART <= (kept[0] ?? pick).avg ? [c, ...kept] : kept), []);
  const up = costed.slice(at + 1).reduce((kept, c, i, all) => (all[i + 1]?.avg < c.avg * APART || c.avg < (kept.at(-1) ?? pick).avg * APART ? kept : [...kept, c]), []);
  return [...down.slice(-BESIDE), pick, ...up.slice(0, BESIDE)];
}

/** Those, and the item as he asked for it wherever it's been costed: it takes the place of the last one if there's no room. */
function withWhole(shown, pick, whole) {
  if (!whole || shown.includes(whole) || whole.avg < pick.avg) return shown;
  const upTo = shown.indexOf(pick) + BESIDE;
  return [...shown.slice(0, upTo), whole];
}

/**
 * Costs the versions on the way up and says after each what there is so far: `shown({ versions, pick, over, final, whole, failed })`. The pick is `final` once nothing still to
 * come can take its place, and `whole` is the item as he asked for it: what it costs, or its `error`, or undefined for as long as it isn't costed. `solve(version, until, isNext)` gives `{ avg, most, ... }` or `{ error }`, where `isNext` is for the first he'd be shown: the one he clicked before, or else the cheapest,
 * and `alone(version)` only what one costs, or Infinity. They're all asked for at once, and wait their turn cheapest first. It stops asking once nothing dearer can be the
 * pick and there are two dearer ones to show beside it. `also` is a version he clicked before, which is costed wherever the way up goes.
 */
export async function climb({ choices, solve, alone, budget, shown, signal, also }) {
  const lone = new Map(await Promise.all(loneOnes(choices).map(async ([i, level]) => [`${i} ${level}`, await alone(onlyThat(choices, i, level))])));
  const enough = new AbortController();
  const [costed, failed, asked] = [[], [], new Set()]; // `asked` are those still on their way
  const say = (done) => {
    if (signal.aborted) return;
    const best = pickOf(choices, costed, budget);
    const steps = best.pick ? shownFrom(costed, best.pick) : [];
    const whole = [...costed, ...failed].find((c) => isWhole(choices, c.version));
    shown({ pick: best.pick, over: best.over, final: done || (best.settled && budget === undefined), whole, failed, versions: best.pick ? withWhole(steps, best.pick, whole?.error ? undefined : whole) : [] });
    const beside = steps.slice(steps.indexOf(best.pick) + 1);
    const below = way.slice(0, way.indexOf((beside.at(-1) ?? best.pick)?.version));
    if (best.settled && beside.length === BESIDE && !below.some((v) => asked.has(v))) enough.abort();
  };
  const costAll = (versions, until) => Promise.all(versions.map(async (version) => {
    asked.add(version);
    const got = await solve(version, until, also ? same(version, also) : version === way[0]);
    if (until.aborted) return;
    asked.delete(version);
    if (got.error) failed.push({ version, ...got }); else costed.splice(costed.findLastIndex((c) => c.avg <= got.avg) + 1, 0, { version, ...got });
    say(false);
  }));
  const found = wayUp(choices, (i, level) => lone.get(`${i} ${level}`));
  const way = found.length ? found : [choices.map((c) => c.tiers.length - 1)]; // nothing can be made, and the whole item says why
  const his = also && !way.some((v) => same(v, also)) ? [also] : [];
  await Promise.all([costAll(way, AbortSignal.any([signal, enough.signal])), costAll(his, signal)]);
  const over = budget === undefined ? undefined : way.find((version) => costed.some((c) => c.version === version && c.most > budget));
  if (over && !signal.aborted) { const { pick, over: none } = pickOf(choices, costed, budget); await costAll(under(choices, over, none ? 0 : worthOf(choices, pick.version)).filter((v) => !costed.some((c) => same(c.version, v))), signal); }
  say(true);
}
