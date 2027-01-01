// The tiers he'll take and the item level of his base, from Craft: what each affix can be, what moving one does to the other, and whether a plan for one item level holds at another.
import { modNamed } from './read.mjs';
import { isJewel } from './solve.mjs';

export const LOWER = 2; // tiers under the one he copied that Closest match and Cost / value may go, where he hasn't said
const AS_LIKELY = [0.95, 1.25]; // times what the plan counts on. Outside that an affix needs a plan of its own on his base: the weights themselves are only good to about 25%
const FLOORS = [35, 44, 50, 70]; // the lowest modifier levels of Greater and Perfect orbs and marks, from the engine's CURRENCY_FLOOR and FORGEMARK_FLOOR
const BONES = [40, 65]; // the item levels from which other bones work: Ancient ones start at 40, and Gnawed ones stop at 64, where a lord's modifiers start
const TOP = 100; // the highest item level there is

/** The modifiers of that base by their names in a craft. Nothing for a name this planner doesn't know, in a craft he saved with another one: solving it says so. */
export const modsOn = (baseId, data) => (name) => { try { return modNamed(data, baseId, name); } catch { return undefined; } };
/** The best tier of a modifier that lands at this item level. Where none does it's the worst there is. */
const bestAt = (mod, level) => mod.tiers.length - Math.max(0, mod.tiers.findLastIndex((t) => t.ilvl <= level));
/** That tier's line with the least that counts in it, like "+36% to Cold Resistance". */
export const leastOf = (mod, tier) => { const rolls = mod.tiers.at(-tier).ranges.map(([a, b]) => (Math.abs(a) < Math.abs(b) ? a : b)); let i = 0; return mod.text.replace(/\n/g, ' / ').replace(/#/g, () => rolls[i++] ?? '#'); };
const isSlid = (mod, tier) => typeof tier === 'number' && mod.tiers.length > 1; // there's nothing to slide on one with a single tier, nor on two of the same affix

/**
 * For each affix he wants the best tier a plan may aim for and the `worst` one he'll take, `{ top, worst }`. In 1:1 they're the same. `most` is the best it could aim for
 * wherever he puts the slider: the one he copied, if it lands. `worst` has the ones he set, and otherwise it's the tier he copied, or two under that where a lesser version may
 * have it: unlocked, and not in 1:1. No affix is better than what lands on his base.
 */
export function tiersOf({ given, worst = {}, level = given.level, locks, settings: { how } }, modOf) {
  const { anyOf, ...want } = given.want;
  return Object.fromEntries(Object.entries(want).flatMap(([name, asked]) => {
    const mod = modOf(name);
    if (!mod) return [];
    const best = bestAt(mod, level);
    if (!isSlid(mod, asked)) return [[name, { top: Array.isArray(asked) ? asked.map((t) => Math.max(t, best)) : asked }]];
    const least = worst[name] ?? (how === 'exact' || locks.includes(name) ? asked : Math.min(asked + LOWER, mod.tiers.length));
    const low = Math.max(least, best);
    return [[name, { top: how === 'exact' ? low : Math.max(Math.min(asked, least), best), worst: low, most: Math.max(asked, best) }]];
  }));
}
/** The item level it takes for an affix at that tier, or the best of those. */
const levelOf = (mod, tier) => mod?.tiers.at(-Math.min(...[tier].flat())).ilvl ?? 1;
/** The item level of the base for what he pasted: its own, or higher where a tier on it needs that. */
export const levelFor = ({ level, want: { anyOf, ...want } }, modOf) => Math.max(level, ...Object.entries(want).map(([name, tier]) => levelOf(modOf(name), tier)));
/** What he pasted with those tiers, for a base of that item level. */
export function askedFor(craft, modOf) {
  const { given, level = given.level } = craft;
  const tiers = tiersOf(craft, modOf);
  return { ...given, level, want: Object.fromEntries(Object.entries(given.want).map(([name, tier]) => [name, tiers[name]?.top ?? tier])) };
}

/**
 * The slider under an affix, if it has one: a notch for each tier, worst first, `{ tier, says, far }`, where a `far` one doesn't land on his base. `copied` is the line he
 * pasted, and its tier. Where a plan may end up on a range of them, `most` is the best it aims for, unless he puts the slider on a better one.
 */
export function sliderOf(mod, { worst, most }, { name, level, copied, isRange }) {
  if (worst === undefined) return undefined;
  const at = (tier) => mod.tiers.length - tier;
  const tiers = mod.tiers.map((t, i) => { const tier = mod.tiers.length - i; return { tier, says: tier === copied.tier ? copied.says : leastOf(mod, tier), far: t.ilvl > level }; });
  return { name, at: at(worst), copied: at(copied.tier), tiers, ...(isRange && { most: at(most) }) };
}
/** What's asked of an affix without one where its tier doesn't land on that base: the best that does. */
export const landsAs = (mod, tier, level) => { const best = bestAt(mod, level); return best > tier ? { tier: best, says: leastOf(mod, best) } : undefined; };

/** The item level with what he moved since he last said one (`own`): that one, or higher where one of the `raised` sliders needs it. Put back down, it's his own again. */
const raisedTo = ({ given, any = [], worst, own, raised }, modOf) => ({ worst, own, raised, level: Math.max(own, ...raised.filter((name) => !any.includes(name)).map((name) => levelOf(modOf(name), worst[name] ?? given.want[name]))) });
/** What changes as he sets the worst tier he'll take of one affix: a base too low for it goes up with it. */
export function withTier({ given, any, worst = {}, level = given.level, own = level, raised = [] }, name, tier, modOf) {
  const mod = modOf(name);
  if (!mod || !isSlid(mod, given.want[name]) || !Number.isInteger(tier) || tier < 1 || tier > mod.tiers.length) throw new Error("That affix doesn't have that tier.");
  return raisedTo({ given, any, worst: { ...worst, [name]: tier }, own, raised: [...new Set([...raised, name])] }, modOf);
}
/** The same for all of them at once, never asking for more than he copied. Without a `tier` they're as he copied them again. */
export function withAll({ given, any, level = given.level, own = level }, tier, modOf) {
  const { anyOf, ...want } = given.want;
  if (tier === undefined) return raisedTo({ given, any, worst: {}, own, raised: Object.keys(want) }, modOf);
  if (!Number.isInteger(tier) || tier < 1) throw new Error("There's no such tier.");
  const worst = Object.fromEntries(Object.entries(want).filter(([name, asked]) => modOf(name) && isSlid(modOf(name), asked)).map(([name, asked]) => [name, Math.max(asked, Math.min(tier, modOf(name).tiers.length))]));
  return raisedTo({ given, any, worst, own, raised: Object.keys(worst) }, modOf);
}
/** The same for a base of that item level. Every affix he wants has to land on it, if not as good as he asked. */
export function withLevel({ given, any }, level, modOf) {
  if (!Number.isInteger(level) || level < 1 || level > TOP) throw new Error(`The item level has to be a whole number, 1 to ${TOP}.`);
  const short = Object.keys(given.want).filter((name) => name !== 'anyOf' && !any.includes(name)).map(modOf).find((mod) => mod?.tiers[0].ilvl > level);
  if (short) throw new Error(`"${leastOf(short, short.tiers.length)}" needs item level ${short.tiers[0].ilvl}.`);
  return { level, own: level, raised: [] };
}
/** The same with these affixes crossed off. The base is high enough for the worst tier of each that's left: he may have said a lower level while one of them was off. */
export function withOpen({ given, worst = {}, level = given.level, own = level, raised = [] }, any, modOf) {
  const least = Object.keys(given.want).filter((name) => name !== 'anyOf' && !any.includes(name)).map((name) => levelOf(modOf(name), modOf(name)?.tiers.length));
  return { any, ...raisedTo({ given, any, worst, own: Math.max(own, ...least), raised }, modOf) };
}
/** Of this craft's affixes the ones that can't land as asked on a base of that item level, and the craft with the best tiers that do. Nothing where one of them can't land at all. */
export function loweredTo(craft, level, modOf) {
  const { anyOf, ...want } = craft.want;
  const lower = Object.entries(want).flatMap(([name, asked]) => { const mod = modOf(name); if (!mod) return []; const best = bestAt(mod, level); return [asked].flat().some((t) => t < best) ? [{ name, mod, tier: best, asked }] : []; });
  if (anyOf || Object.keys(want).some((name) => modOf(name)?.tiers[0].ilvl > level)) return undefined;
  return { lower, want: { ...want, ...Object.fromEntries(lower.map(({ name, asked, tier }) => [name, Array.isArray(asked) ? asked.map((t) => Math.max(t, tier)) : tier])) } };
}

/** The lowest modifier level an orb with this `floor` leaves of a modifier: where its best tier on that base is under it, that one still lands. */
const leastLevel = (mod, floor, level) => Math.min(floor, mod.tiers.findLast((t) => t.ilvl <= level && t.weight > 0)?.ilvl ?? floor);
const weightOf = (mod, floor, level, tier = mod.tiers.length) => { const least = leastLevel(mod, floor, level); return mod.tiers.slice(-tier).reduce((sum, t) => sum + (t.ilvl >= least && t.ilvl <= level ? t.weight : 0), 0); };
/** Of all that can land on its side of a base of that `level`, how much of the weight is this modifier at this tier or better, with an orb of this `floor`. It's for telling two levels apart: a plan's odds are the engine's. */
export function shareOf({ mod, tier }, { base, floor, level, data }) {
  if (floor > level) return 0; // the orb does nothing on a base like that
  return weightOf(mod, floor, level, tier) / base.pools.normal[`${mod.type}es`].reduce((sum, id) => sum + weightOf(data.mods.get(id), floor, level), 0);
}

const idsIn = (pools) => (Array.isArray(pools) ? pools : Object.values(pools ?? {}).flatMap(idsIn));
/**
 * Whether a plan for this craft holds on a base of that item `level`: everything he wants is about as likely there, whichever orb the plan uses, and every bone, essence
 * and mark that works on one works on the other. A lower level mostly takes away junk, until a tier that counts is gone too. A higher one brings junk, or such a tier.
 */
export const holdsAt = (craft, level, tools) => isLikeAt(craft, level, tools, AS_LIKELY[1]);
/** What he wants that rolls by weight, each as `{ mod, tier }`. */
const rolledIn = ({ anyOf = [], ...each }, modOf) => [...Object.entries(each), ...anyOf.flatMap((one) => Object.entries(one))].map(([name, tier]) => ({ mod: modOf(name), tier: Math.max(...[tier].flat()) })).filter(({ mod }) => mod?.source === 'normal');
function isLikeAt({ base: baseId, level: planned, want }, level, { data, modOf }, most) {
  const base = data.bases.get(baseId);
  const [low, high] = [planned, level].toSorted((a, b) => a - b);
  if (low === high) return true;
  const isBetween = (x) => x > low && x <= high;
  if (!isJewel(base) && BONES.some(isBetween)) return false; // neither does anything for a jewel
  const { normal, ...others } = base.pools;
  if (idsIn(others).some((id) => data.mods.get(id)?.tiers.some((t) => isBetween(t.ilvl)))) return false;
  const all = rolledIn(want, modOf);
  const share = (one, floor, at) => shareOf(one, { base, floor, level: at, data });
  const helps = (floor) => all.some((one) => [low, high].some((at) => share(one, floor, at) > share(one, 0, at))); // or no plan pays for that orb
  const isLike = (now, before) => now >= AS_LIKELY[0] * before && now <= most * before;
  return [0, ...FLOORS.filter(helps)].every((floor) => all.every((one) => isLike(share(one, floor, level), share(one, floor, planned))));
}
/** The item levels where this craft is no harder than at its own: the lowest and the highest, with no highest where that's all the way up. Some of them can be a good deal better. */
export function levelsFor(craft, tools) {
  const holds = (level) => isLikeAt(craft, level, tools, Infinity);
  let [low, high] = [craft.level, craft.level];
  while (low > 1 && holds(low - 1)) low -= 1;
  while (high < TOP && holds(high + 1)) high += 1;
  return { low, high: high < TOP ? high : undefined };
}
/**
 * The first item level above this craft's from which something he wants is a good deal likelier, because a better tier of it lands there and counts, and nothing else is less
 * likely. Nothing where there's no such level. It doesn't say what that saves: only a plan for each does.
 */
export function easierFrom({ base: baseId, level, want }, { data, modOf }) {
  const base = data.bases.get(baseId);
  const all = rolledIn(want, modOf);
  const share = (one, floor, at) => shareOf(one, { base, floor, level: at, data });
  const higher = [...new Set(all.flatMap(({ mod }) => mod.tiers.map((t) => t.ilvl)))].filter((at) => at > level).toSorted((a, b) => a - b);
  return higher.find((at) => [0, ...FLOORS].filter((floor) => floor <= level).every((floor) => {
    const times = all.map((one) => share(one, floor, at) / share(one, floor, level));
    return times.every((x) => !(x < AS_LIKELY[0])) && times.some((x) => x > AS_LIKELY[1]);
  }));
}
