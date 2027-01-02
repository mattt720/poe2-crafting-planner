// A solved craft on the desk: whether it has a plan, at which time settings, what it holds on to, and what's written down of it.
import { isDeepStrictEqual } from 'node:util';
import { CHEAPEST, perHourOf } from './pace.mjs';
import { isOutdated, stamp } from './packed.mjs';
import { readTarget } from './read.mjs';
import { basePrice, readAs, repriced } from './typed.mjs';
import { costsOf, wantedItem } from './views.mjs';

/** What a version costs, to tell it from the others: on average in exalts, and what 80% of crafts finish under in div. */
export const figuresOf = (facts) => ({ avg: facts.played?.cost ?? facts.total, most: (facts.played?.eighty ?? facts.eighty) / facts.div });
/** Whether that's a solved craft with a way to make it. */
export const isPlan = (solved) => Boolean(solved?.facts && !solved.facts.solved.plan.finished);
/** The plan he has there: that one, or the one from before while the next is being worked out. */
export const planIn = (solved) => (isPlan(solved) ? solved : solved?.before?.solved);
const each = (things, of) => Object.fromEntries(Object.entries(things ?? {}).map(([key, thing]) => [key, of(thing, key)]));

/** The time setting a plan was made at (pace.mjs). One from before there were any is the cheapest. */
export const timeOf = ({ settings: { time = CHEAPEST } }) => time;
/** His settings at this one, for an item of its own: what an hour is worth goes by its cheapest plan, so that one isn't there until it's made. */
export const atTime = ({ perHour: _, ...settings }, time = CHEAPEST, perHour = undefined) => ({ ...settings, time, ...(perHour && { perHour }) });
/** The job with what an hour came to be worth, in div, for whatever comes after: a paste, or going on with it another day. */
export const rated = (job, { time, perHour, div } = {}) => (perHour && !job.settings.perHour ? { ...job, settings: atTime(job.settings, time, perHour / div) } : job);
/**
 * A version with another plan or more of one it has: `{ version, asGood, avg, most, times, on }`. `asGood` is the trade search for it, and `times` has its plan at each time setting it was worked out at, and the one that's `on` the page is the version's own
 * too, so that whatever reads that needn't know. What it costs next to other versions (`avg`, `most`) is always at Cheapest.
 */
export function planned({ version, asGood, avg, most, times, on }, plan, isOn = false) {
  const time = timeOf(plan.job);
  const all = { ...times, [time]: { ...times?.[time], ...plan } };
  const now = isOn || on === undefined ? time : on;
  return { version, asGood, ...(time === CHEAPEST && plan.facts ? figuresOf(plan.facts) : { avg, most }), times: all, on: now, ...all[now] };
}
/** The job of that version's cheapest plan at another time setting. */
export function jobAt({ times: { [CHEAPEST]: { job, facts } } }, time) { return { ...job, settings: atTime(job.settings, time, perHourOf(facts.solved.plan) / facts.div) }; }
/** A plan that isn't one of several versions as the only one there is, so that it can have one at each time setting too. */
export const asOne = ({ job, facts, walk, feeds, ...solved }) => (solved.climb ? { job, facts, walk, feeds, ...solved } : { ...solved, job, facts, walk, feeds, key: ONLY, climb: { isOne: true, choices: [], lacks: {}, unpriced: [], keys: [ONLY], made: { [ONLY]: planned({}, { job, facts, walk, weighed: !solved.isQuick }) }, feeds } });
const ONLY = 'only';
/** A version he's leaving: it goes on without the plans he isn't on, which are made again if he starts one. */
export const onlyOn = ({ times, on, ...made }) => ({ ...made, on, times: each(times, (plan, time) => (time === on ? plan : { ...plan, walk: undefined })) });

/** The plans it holds on to: its own, its other versions', and those of the one before. */
export const walksOf = (solved) => (solved ? [solved.walk, ...Object.values(solved.climb?.made ?? {}).flatMap(({ times }) => Object.values(times).map((plan) => plan.walk)), ...walksOf(solved.before?.solved)] : []);
/** A solve with nothing more to come: of the versions it made, only those on the page keep their plan, because each holds on to memory. */
export const ended = ({ climb, ...solved }) => ({ ...solved, stop: undefined, weighing: false, ...(climb && { climb: { ...climb, made: Object.fromEntries(climb.keys.map((key) => [key, climb.made[key]])) } }) });
/** One that's ended without the plans of its versions, to put back later: they're made again as he starts them. */
export const unplanned = (solved) => { const { climb, ...rest } = ended(solved); return { ...rest, walk: undefined, before: undefined, climb: { ...climb, made: each(climb.made, (made) => ({ ...made, walk: undefined, times: each(made.times, (plan) => ({ ...plan, walk: undefined })) })) } }; };
/** Whether what's written down of a craft says what this does of its cost. */
export const isCostAsIn = (kept, about) => JSON.stringify([kept.cost, kept.prices]) === JSON.stringify([about.cost, about.prices]);
/** The settings that are his, and not a saved craft's that he opened. */
export const hisOwn = ({ settings, mine = settings }) => ({ settings: mine, mine: undefined });
/** That job as Quick does it: its plan and what it costs, without the guesses. */
export const quickly = (job) => ({ ...job, settings: { ...job.settings, speed: 'quick' } });
/** What he asked for with a craft he kept. */
const givenOf = ({ target: { fracturedJunk, astrid, ...target }, given = target }) => given;
/**
 * The same as it was on Craft: the `item`, what he copied (`given`), and the `worst` tier he takes of each affix where that's another one. One from before the text was kept
 * is shown by what he wanted.
 */
export function askedOf({ target, given = givenOf({ target }), text, choices = {} }, data) {
  const { value } = text ? readAs(() => readTarget(text, data, choices, given.want)) : {};
  const item = value ?? wantedItem(given, data);
  const lines = Map.groupBy(item.rows.filter((r) => r.want && !r.room), (r) => r.want);
  const copied = Object.fromEntries([...lines].filter(([name, its]) => its.length === 1 && typeof given.want[name] === 'number').map(([name, [r]]) => [name, r.tierDisplay]));
  const moved = Object.keys(copied).filter((name) => copied[name] !== given.want[name]);
  return { item, given: { ...given, want: { ...given.want, ...copied } }, worst: Object.fromEntries(moved.map((name) => [name, given.want[name]])) };
}
/** A plan that was one of several versions, for when it's opened by itself, with what he `asked` for then (askedOf): worked out again, it stays that item. */
export const byItself = ({ job: { asked, ...job }, ...solved }, { given, worst }) => ({ ...solved, job: { ...job, ...(asked && { asked: { settings: { ...job.settings, how: 'exact' }, locks: [], any: asked.any, given, worst, level: undefined } }) } });
/** What a craft came to, by which league's prices and when, and which planner says so. */
export const worthOf = ({ facts, by = stamp() }) => { const { avg, bound } = facts.solved.plan.finished ? {} : costsOf(facts); return { league: facts.market.league, stamp: by, cost: { avg, bound, at: facts.market.at, league: facts.market.league } }; };
/** Whether that plan is for this craft as he saved it: for the same tiers, on bases of the same item level. */
export const isPlanFor = ({ job }, { target }) => job.target.level === target.level && isDeepStrictEqual(job.target.want, target.want);
/** Whether he's part of the way through: the item in his hand isn't finished, and isn't a white base he has only just bought either. */
export const isBegun = ({ card, finished, spent, job: { facts } }) => Boolean(card && !finished && (card.item.rarity !== 'normal' || spent.div > facts.startCost / facts.div));
/** Whether a paste leaves out what he's used since the last card: not if it's the one the card asked for, or the item is finished. */
export const isUncounted = (move) => (move.card?.waiting || move.card?.looks || move.finished ? move.spent.atLeast : true);
/** What a plan says once `asked`, or nothing where he's gone on to something else and it's been let go of. */
export const unless = async (isGone, asked) => { try { return await asked; } catch (e) { if (isGone()) return undefined; throw e; } };
/** Whether a plan is good for the next white base: not one that lets a dead fracture through because his last item had it, nor one an earlier planner made. */
export const isForWhite = ({ job, ...solved }) => Boolean(solved.walk) && !job.allowed && !isOutdated(solved);
/** Whether a mark is still closed on that item, so that it can't be pasted. */
export const isClosed = ({ item: { closed } = {} } = {}) => Boolean(closed && closed.prefixes + closed.suffixes);

/** An item with all of that craft on it, for one he pasted that was finished already. */
export const finishedItem = ({ craft }, data) => ({ have: craft.targets.map((t) => { const { type, text } = data.mods.get(t.modId); return { type, text, says: text }; }), also: [], prefixes: [0, 0], suffixes: [0, 0], junk: [0, 0], closed: { prefixes: 0, suffixes: 0 }, rarity: 'rare' });
/** The craft made to fit an item he holds: at its level, and with dead fractures allowed if it has one already. */
export function fitting({ target }, item) {
  const dead = target.fracturedJunk && item.rows.some((r) => r.fractured && !r.room && !(r.want in target.want));
  const { fracturedJunk, ...open } = target;
  return { target: { ...(dead ? open : target), level: item.level }, allowed: dead };
}
/** What a version is called by: all there is to it. */
export const nameOf = (target) => JSON.stringify(target);
export const typedFor = (sells = {}, target) => sells[nameOf(target)];
/** What he typed that a version `sells` for before it's one of his crafts, with one more or, without a `price`, one less. */
export function withSells(sells = {}, name, price) {
  const { [name]: _, ...left } = sells;
  return price ? { ...left, [name]: price } : left;
}
/** What's said of a paste that's for another kind of item than the `target`. */
export const otherBase = (item, target, data) => `That's for ${data.bases.get(item.baseId).name}, and your target is ${target.name ?? target.base}.`;
/** What's written down of a solved craft, for one asked for on that Craft page. If it's the `whole` item he pasted, what he pasted too. */
export function aboutOf(solved, { text, choices, given, any, sells }, whole) {
  const { target, settings, prices, since } = solved.job;
  const typed = typedFor(sells, target);
  return { target, settings: { ...settings, how: 'exact' }, prices, since, ...(whole && { text, choices, any: any.length ? any : undefined, given: any.length ? given : undefined }), ...worthOf(solved), ...(typed && { sells: typed }) };
}
/** What's written down of a craft he had started before the planner knew of it: what he asked for on Craft, with nothing solved. `typed` is what he says a white base costs, if he does. */
export function startedOf({ settings, text, choices, given, any, base, baseDay, prices, since, sells }, target, typed, league) {
  const worth = typedFor(sells, target);
  const paid = typed ? basePrice(typed) : base;
  const his = repriced({ prices: { ...prices, base }, since: { ...since, base: baseDay } }, paid === base ? {} : { base: paid }); // the same number is as old as it was
  return { target, settings: { ...settings, how: 'exact' }, ...his, text, choices, ...(any.length && { any, given }), ...(worth && { sells: worth }), league };
}
/** The one he `kept` that's for the same item, if there is one, with what this says a base costs and how long to think. It stays at its own time setting: what it cost him, and the plan kept with it, are at that. */
export function askedAgain(kept, about) {
  if (!kept) return about;
  const { settings, prices: { base }, since } = about;
  return { ...kept, settings: atTime(settings, kept.settings.time), ...(base && base !== kept.prices.base && repriced({ prices: { ...kept.prices, base }, since: { ...kept.since, base: since.base } }, {})) };
}
/** The Craft page as it was for a craft he kept. */
export function craftOf(kept, data) {
  const { id, target, any = [], settings, prices: { base, ...prices }, since = {}, text, choices = {} } = kept;
  const { base: baseDay = prices.asOf, ...days } = since;
  return { ids: [id], text, choices, locks: [], any, settings: { ...atTime(settings, settings.time), how: 'exact' }, ...askedOf(kept, data), base, baseDay, baseLevel: target.level, prices, since: days };
}
