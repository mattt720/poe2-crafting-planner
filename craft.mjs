// The cheapest way to make an item, at this hour's prices.
//   node craft.mjs crafts/A.json                        a craft file
//   node craft.mjs item.txt --base "6 div"              a pasted item, every modifier on it wanted at its tier or better
//   node craft.mjs crafts/A.json --holding item.txt     what to do next with the item you have
// --time quicker pays a few percent more to save time, and --time few more than that to buy fewer bases (pace.mjs).
// "-" reads the item from standard input. --save crafts/new.json keeps a pasted item as a craft file to edit.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as realSleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import * as E from './engine/engine.mjs';
import { BIG, answer, plain } from './answer.mjs';
import { factsOf } from './facts.mjs';
import { fetchPosts, patchCheck } from './patch.mjs';
import { leagueNews, lookBack, pastCosts } from './firstdays.mjs';
import { fluxesFor } from './fluxes.mjs';
import { essencesFor, loadPrices, mergePrices, nameListings, priceAt, sheetMoved, toEx, withMyPrices } from './prices.mjs';
import { ASTRIDS, contemptListing, craftFromItem, eachChoice, heldItem, isCorrupted, jewelListings, readBack, readCraft, readItem, readTarget, runesMissing } from './read.mjs';
import { gapsFor, isOff, isUnsure, readMechanics, readRules, rulesFor } from './rules.mjs';
import { NOT_WORTH_IT, cheaperOf, choiceOf, fluxesOf, gameData, isJewel, modLabel, placesOf, sameKind, solveApart, unmeasured, wantsBreach, wantsChill } from './solve.mjs';
import { CHEAPEST, perHourOf, weightOf, withTime } from './pace.mjs';
import { isFree, leaveOut, leftOutBy, waysRound } from './routes.mjs';
import { tradeLinks } from './trade.mjs';
import { roomToSpare } from './turns.mjs';
import { newerPlanner } from './update.mjs';

const DOUBT = { less: 0.75, more: 1.25 }; // how far off the wanted modifiers' weights could be
const WIDE_DOUBT = { less: 0.5, more: 2 }; // where nobody has measured them: jewels, swords and daggers
const doubtOf = (base) => (isJewel(base) || unmeasured(base) ? WIDE_DOUBT : DOUBT);
const PICKS = [0.25, 0.75]; // how often an emotion that gives one of two modifiers could give the one you want. The engine takes half
const CATALYSTS_AT_MOST = 5; // times likelier. The engine takes 4, from one player's video; Craft of Exile is said to use this
const HEAD_START = 20_000; // ms a craft with Fluxes gets before it's solved without them too
const FLUXES_GET = 1_800_000; // ms it then gets to turn out cheaper, only to end one that hangs. A solve stops by itself after about 6 minutes of its own work, and a half-made item with something fractured takes several, 15 minutes between them at worst
const PATIENCE = 120_000; // ms the guesses get once there's a plan
const WAYS_GET = 60_000; // ms other routes get once there's a plan, and the longest a plan can take before they aren't tried at all
const SLOW = 20_000; // ms before it says it's still at it
const AGAIN = 180_000; // ms before it says so again
const CLEARLY = 0.995; // going for one choice only has to beat going for any of them by this, because then the others count as junk
const ownFile = (file) => JSON.parse(readFileSync(join(import.meta.dirname, file), 'utf8'));
export const lastLeague = () => ownFile('leagues.json').findLast((l) => l.workedIn)?.names[0];
export const engineFile = (file) => ownFile(`engine/${file}`);
const readText = (file) => readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, '');

// ---- Costing
/** The craft's plan. It goes ahead of the guesses that wait for a place. `kept` is for walking through it afterwards, and `turn` for how it waits (solveApart). */
export const planOf = (job, signal, kept, turn) => solveApart({ ...job, detail: true }, signal, { first: 1, kept, ...turn });

/** One guess about the odds set the other way, in its own thread. It comes back as `noRoom` if it never gets its turn, except for a `steady` job. */
const tried = (job, way, signal, turn) => solveApart({ ...job, ...way }, signal, { patience: job.steady ? Infinity : job.patience ?? PATIENCE, ...turn });

/** The guess every plan leans on: the craft solved again with what you want rarer than its weights say, and commoner. */
function weightsOf(job, signal, turn) {
  const { less, more } = doubtOf(gameData().bases.get(job.craft.baseId));
  return { rarer: tried(job, { doubt: { weight: less } }, signal, turn), commoner: tried(job, { doubt: { weight: more } }, signal, turn) };
}

/** The same, before there's a plan, if there's room for it beside one. */
export const weightsAhead = (job, signal, turn) => (roomToSpare() ? weightsOf(job, signal, { ...turn, patience: Infinity }) : undefined); // what they get after the plan is counted from there

/** The same for each guess that this plan leans on, all at once if there's memory for that: a promise for each. `weights` is what weightsOf gave, if it has begun. `few` is only those that move a cost the most, and `turn` how they wait. */
export function guessesOf(job, plan, signal, weights, few = false, turn = {}) {
  const { craft, switches } = job;
  const one = (way) => tried(job, way, signal, turn);
  const { catalysts, runes, vial } = plan.assumes;
  const uses = (what) => plan.rows.some((r) => r.action.includes(what));
  const most = () => ({
    ...(vial && { markRarer: one({ doubt: { bloodmark: (wantsChill(craft) ? switches.rareChill : switches.rareMark) / 100 } }) }), // moves a cost the most, so it's first in line for memory
    ...(weights ?? weightsOf(job, signal, turn)),
  });
  if (few) return most();
  return {
    ...most(),
    ...(catalysts && { stronger: one({ switches: { ...switches, catalystTimes: CATALYSTS_AT_MOST } }) }),
    ...(runes && { runesRarer: one({ doubt: { runeWeight: 0.5 } }), runesCommoner: one({ doubt: { runeWeight: 2 } }) }),
    ...(craft.picks !== undefined && uses(craft.picks) && { pickRarer: one({ switches: { ...switches, [craft.pickSwitch]: PICKS[0] } }), pickCommoner: one({ switches: { ...switches, [craft.pickSwitch]: PICKS[1] } }) }),
    ...(job.breachUnsure && !switches.breachOnFractured && wantsBreach(craft, gameData()) && { fracturedFirst: one({ detail: true, playOut: false, switches: { ...switches, breachOnFractured: true } }) }),
    ...(uses('Void Flux') && tiersMatter(job) && { voidKept: one({ doubt: { voidKeeps: true } }) }),
  };
}

/** The lowest tier of an element a Void Flux could start from here, if it can be used. `voidKeeps`: if it kept that tier's number. */
const voidStart = (job, voidKeeps) => fluxesOf({ ...job, doubt: { voidKeeps } }).find((f) => f.listing === 'flux:void')?.start;
/** Whether it matters here which of the two it is: T1 of an element gives T1 of Chaos either way. */
const tiersMatter = (job) => voidStart(job, true) !== voidStart(job, false);

const TOO_LONG = { failed: 'It takes too long.', ranOut: true };
/** What a solve comes back as, or why it didn't: one throws when it stops halfway and its steps don't add up. So something cheaper could have been missed. */
const safely = (solve) => solve.catch((e) => ({ failed: e.message, ranOut: true, broke: true }));

/**
 * One craft's plan, and the `craft` it's for. A Flux only ever makes a craft cheaper, but it can make a big one too much for the engine. So one that's
 * slow, or fails, is solved without them too. That's the plan, with `fluxes: 'failed'`, unless the one with them turns out cheaper within `FLUXES_GET`.
 */
async function planWithin(job, { plan, wait, signal }) {
  const solved = (craft) => plan({ ...job, craft }, signal).then((x) => ({ ...x, craft }));
  const fluxes = fluxesOf(job).map((f) => f.listing);
  if (!fluxes.length || job.steady) return solved(job.craft);
  const best = safely(solved(job.craft));
  const settled = best.then((x) => ((x.bound === 'exact' && !x.omenUntried) || x.finished || x.noRoute ? x : undefined)); // one that isn't sure of its own cost could be dearer than the plan without
  const early = await Promise.race([settled, wait(HEAD_START)]);
  if (early) return early;
  const without = async () => {
    const plain = await safely(solved({ ...job.craft, excluded: [...job.craft.excluded, ...fluxes] }));
    const late = await Promise.race([best, wait(FLUXES_GET).then(() => TOO_LONG)]);
    return late.failed || weightOf(late) > weightOf(plain) ? { ...plain, fluxes: 'failed' } : late;
  };
  const other = without();
  return Promise.race([settled.then((x) => x ?? other), other]);
}

/**
 * A craft costed: its plan first, and then what it costs with each guess about its odds set the other way. `alone` is the same craft going for just one
 * of the modifiers of which any will do, for each of them, and the plan is one of those only if it's clearly cheaper. With room to spare, the guess
 * every plan leans on doesn't wait for the plan. `reasons` gives the other routes a plan has a reason for (`waysRound` in routes.mjs). A `steady` job
 * waits for everything, however long it takes, and one with a `patience` of its own that many ms for its guesses. The windows and the check pass their own `plan`, `guesses`, `begin`
 * and `way`, the windows a `stopped` signal, after which this never answers, and the check a `sleep` and `clock` that take no time.
 */
export async function cost({ alone = [], reasons = () => [], ...job }, { plan: solvePlan = planOf, guesses = guessesOf, begin = weightsAhead, way = wayOf, sleep = realSleep, clock = Date.now, stopped } = {}) {
  /** Does this, and stops whatever it left running. */
  const within = async (does) => {
    const stop = new AbortController();
    stopped?.addEventListener('abort', () => stop.abort());
    const wait = (ms) => sleep(ms, undefined, { signal: stop.signal }).catch(() => undefined);
    try { return await does({ plan: solvePlan, wait, signal: stop.signal }); } finally { stop.abort(); }
  };
  const planned = () => within(async (how) => {
    const each = [job.craft, ...alone].map((craft) => planWithin({ ...job, craft }, how));
    const [first, ...others] = await Promise.all(alone.length ? each.map(safely) : each); // one that comes to nothing doesn't lose the rest
    const best = others.reduce((so, one) => cheaperOf(so, one, CLEARLY), first);
    return best.drop && others.some((one) => !one.failed && !one.drop) ? { ...best, drop: NOT_WORTH_IT } : best; // it could be finished, by going for just one
  });
  return within(async ({ wait, signal }) => {
    const asked = clock();
    const solving = planned(); // first, so it's first in line
    const early = new AbortController();
    const begun = job.steady || alone.length ? undefined : begin(job, AbortSignal.any([signal, early.signal]));
    Object.values(begun ?? {}).forEach((solve) => solve.catch(() => {})); // whoever waits for it hears of it
    const plan = await solving;
    if (plan.craft !== job.craft) early.abort(); // those were about another plan
    if (plan.failed || plan.finished) return { plan };
    const slow = !job.steady && clock() - asked > WAYS_GET;
    const by = (ms) => { const late = job.steady || ms === Infinity ? undefined : wait(ms).then(() => TOO_LONG); return (solve) => (late ? Promise.race([safely(solve), late]) : solve); };
    return weighed({ ...job, alone }, plan, { reasons, slow, by, begun: plan.craft === job.craft ? begun : undefined, guesses: (mine, plan, weights) => guesses(mine, plan, signal, weights), way: (one) => way(one, signal) });
  });
}

/** One of the other routes solved, and again with what you want rarer. Where any of several modifiers will do, it's the cheapest of `crafts`, like the plan. */
export function wayOf({ crafts, ...job }, signal, kept, turn) {
  const [first, ...others] = crafts.map((craft) => tried({ ...job, craft }, { detail: true }, signal, { ...turn, kept }).then((x) => ({ ...x, craft })));
  const plan = others.length ? Promise.all([first, ...others].map(safely)).then(([one, ...rest]) => rest.reduce((so, x) => cheaperOf(so, x, CLEARLY), one)) : first;
  const rarer = (craft) => tried({ ...job, craft }, { doubt: { weight: doubtOf(gameData().bases.get(craft.baseId)).less } }, signal, turn);
  return { plan, rarer: others.length ? plan.then((x) => rarer(x.craft ?? crafts[0])) : rarer(crafts[0]) };
}

/** Each of these by its name, once it's in or out of time. */
const allOf = async (solves, inTime) => Object.fromEntries(await Promise.all(Object.entries(solves).map(async ([name, solve]) => [name, await inTime(solve)])));

/**
 * A plan with its guesses, and the other routes it has a reason for, side by side. One of those that's as good as free next to the `cheapest` becomes the
 * plan, and is weighed in its turn. Each is the craft as he asked for it, with all its choices open, but for what it leaves out and what's `leftOut` already.
 */
async function weighed({ alone, ...job }, plan, how, leftOut = [], cheapest) {
  const { reasons, slow, by, begun, guesses, way } = how;
  const others = reasons(plan).filter((w) => !leftOut.some((x) => x.id === w.id));
  const guessed = allOf(guesses({ ...job, craft: plan.craft }, plan, begun), by(job.patience ?? PATIENCE));
  const noFluxes = plan.fluxes === 'failed' ? fluxesOf(job).map((f) => f.listing) : []; // too much for the engine in the plan, so for these as well
  const ways = Promise.all(slow ? [] : others.map(async (w) => {
    const crafts = [job.craft, ...alone].map((craft) => ({ ...craft, excluded: [...craft.excluded, ...noFluxes] })).map((craft) => [...leftOut, w].reduce((so, x) => ({ ...so, ...x.craft(so) }), craft));
    return { ...w, ...await allOf(way({ ...job, crafts }), by(WAYS_GET)) };
  }));
  const solved = { plan, ...await guessed, ways: await ways, leftOut, waysUntried: slow ? others : [] };
  const than = cheapest ?? solved;
  const free = solved.ways.find((w) => isFree(w, than.plan, than.rarer, job.held ? 0 : withTime(job).startCost));
  if (!free) return solved;
  return weighed({ ...job, alone }, { ...free.plan, fluxes: free.plan.fluxes ?? (noFluxes.length ? plan.fluxes : undefined) }, { ...how, begun: undefined }, [...leftOut, { ...free, instead: plan }], than);
}

/**
 * Whether going for one choice by itself can be the cheaper plan, or the only one: where one comes some other way than by rolling it, which the engine can't always
 * use while it holds two open, or is ruled out by something fractured on the item. Where all of them just roll, keeping them open came out 5% dearer
 * at worst in 160 random crafts, and mostly much cheaper.
 */
function worthAlone(craft, data, fluxes, held = []) {
  const choices = craft.targets.filter((t) => t.either).map((t) => data.mods.get(t.modId));
  return choices.some((m) => m.source !== 'normal' || fluxes.some((f) => f.makes === m.id) || held.some((r) => r.fractured && sameKind(data.mods.get(r.modId), m)));
}
/** The choices a plan goes for by itself, where the craft would take any of several. */
const onlyFor = (planned, craft) => (planned?.targets.some((t) => t.either) ? [] : craft.ends.filter((t) => t.either && planned?.targets.some((x) => x.modId === t.modId)));

/** What a base costs to start on, in exalts: the white base and each rune it needs before anything else can land. The engine leaves those out, and counts the one it sockets on the way itself. */
export const startCostOf = (base, runes, sheet) => runes.reduce((sum, r) => sum + priceAt(sheet, `rune:${r}`), toEx(base, sheet));

/**
 * Everything the answer to this craft says, worked out and not yet worded (see facts.mjs). `prices` is what loadPrices gives, `base` what a white base costs if the craft's file doesn't say,
 * `pasted` whether he pasted the item, `roomPasted` and `corrupted` what the plan leaves out of that one, `holding` a pasted item he's partway through, `readAs` how he said to read that one (readItem's choices), and three promises: `posts`, GGG's patch posts, `past`,
 * what lookBack gives, and `newer`, what newerPlanner gives. The check passes its own `done`, `league` (the last one worked in), `leagues`,
 * `solve`, `mechanics` and `rulebook`, and `steady` (see `solve` in solve.mjs). `time` is his setting (pace.mjs), with what an hour is worth in div (`perHour`) and the `cheapest` plan where those were worked out before.
 */
export async function factsFor({ given, prices, base: said, pasted, roomPasted, corrupted, holding, readAs, posts, past, newer, done, leagues = ownFile('leagues.json'), league = lastLeague(), mechanics = readMechanics(), rulebook = readRules(mechanics), solve = cost, steady, now = Date.now(), time = given.time ?? CHEAPEST, perHour, cheapest }) {
  const began = Date.now();
  const data = gameData();
  const currency = engineFile('currency.json');
  const { names, unnamed } = nameListings(prices.sheet, data, currency);
  const { rules, switches } = rulebook;
  const item = holding && readItem(holding, data, readAs);
  const reading = (one) => readCraft(one, data, names, mechanics.filter((m) => isOff(m, prices.sheet.league)).flatMap((m) => m.items), item?.rows);
  const craft = reading(given);
  const { base: filed, asOf, ...mine } = given.myPrices ?? {};
  if ((filed || Object.keys(mine).length) && !(/^\d{4}-\d\d-\d\d$/.test(asOf) && Date.parse(asOf) <= now)) throw new Error('"myPrices" needs "asOf", the day you saw them, like "2026-12-28".');
  const base = said ?? filed;
  if (!base) throw Object.assign(new Error(`What does a white base like this cost (${craft.baseId}, item level ${craft.level})? I never guess it.\nAdd --base "6 div", or put "base" in the craft file's "myPrices".`), { needs: 'base' });

  const market = mergePrices(prices, names, currency, now);
  const sheet = withMyPrices(market.sheet, mine, names);
  const startCost = startCostOf(base, craft.runes, sheet);
  const priced = (l) => priceAt(sheet, l) !== undefined;
  const vials = craft.vials.filter(priced); // two can bring the same modifier to an amulet, and one will do
  const baseItem = data.bases.get(craft.baseId);
  const jewel = isJewel(baseItem);
  const label = (t) => modLabel(data.mods.get(t.modId), t.tierDisplay, jewel);
  const only = [...craft.targets.map((t) => essencesFor(data.mods.get(t.modId), t.tierDisplay)), ...(craft.contempt?.needed ? [[contemptListing(craft)]] : [])].find((any) => any.length && !any.some(priced))?.[0]; // nothing else lands that modifier, or makes that room
  const bone = E.listingOf('desecrate', baseItem.category);
  const needsBone = craft.targets.some((t) => data.mods.get(t.modId).source === 'desecrated') && names.has(bone) && !priced(bone);
  const noAstrids = craft.astrids && !priced(`rune:${E.ASTRIDS}`);
  const unpriced = craft.last && !priced(craft.last.listing) ? craft.last.name : noAstrids && craft.astrids.needed ? ASTRIDS : craft.vials.length && !vials.length ? names.get(craft.vials[0]) : names.get(only) ?? (needsBone ? names.get(bone) : undefined);
  if (unpriced) throw Object.assign(new Error(`What does ${unpriced} cost? ${craft.targets.some((t) => t.either) ? 'This craft, or one of the choices in it,' : 'This craft'} needs it, and neither price source has a price for it right now. Put it in the craft file's "myPrices", like "${unpriced}": "20c".`), { needs: unpriced });
  const alone = worthAlone(craft, data, fluxesOf({ craft, sheet }), item?.rows) ? eachChoice(given).map(reading) : [];
  const about = { category: baseItem.category, level: craft.level, wanted: craft.targets.map((t) => t.modId), three: craft.contempt?.needed, levels: craft.targets.some((t) => /\bto Level of\b/.test(data.mods.get(t.modId).text)) };
  const locked = item?.rows.some((r) => r.fractured && !r.crafted);
  const reasons = (plan) => waysRound(plan, { rules: rulesFor(rules, about).filter((r) => r.id !== 'void-flux-tiers' || tiersMatter({ craft, sheet })), mechanics, base: baseItem, names, locked });
  const job = { craft, alone, reasons, startCost, sheet, switches, breachUnsure: isUnsure(rules, 'breachOnFractured'), held: item && heldItem(item, craft), steady };
  const pace = await beforeTime(job, { time, perHour: perHour && perHour * sheet.prices.divine, cheapest }, solve); // at the price of a div it's costed at, which isn't the sheet's where GGG's feed has another
  const solved = pace.solved ?? await solve({ ...job, time: pace.time, perHour: pace.perHour });
  const { patch, moved, unsure, back } = await newsOf({ prices, market, posts, past, newer, done, leagues, league, mechanics, rules, unnamed, now });
  const missing = gapsFor(mechanics, about, prices.sheet.league);
  if (solved.plan.failed) throw new Error(`No answer for this one. ${solved.plan.failed}${solved.plan.ranOut && !solved.plan.tooBig ? ` ${BIG}` : ''}${missing.off.length ? ` Left out, because mechanics.txt doesn't have them in this league: ${missing.off.join(', ')}.` : ''}`);

  return factsOf({
    time: pace.time ?? time, perHour: pace.perHour, cheapest: pace.cheapest, patch, moved, unsure, missing, avoided: leftOutBy(given, { base: baseItem, names }), given, craft: solved.plan.craft ?? craft, goesFor: onlyFor(solved.plan.craft, craft).map(label), solved, rules: rulesFor(rules, about), market, sheet, names, startCost, base, mine: said ? mine : { base: filed, ...mine }, asOf, holding: Boolean(item),
    trade: await tradeLinks(craft, data, { league: market.league, ...(jewel && { baseName: baseItem.name }) }, fluxesOf({ craft, sheet })), version: engineFile('version.json'), doubt: doubtOf(baseItem), guessed: unmeasured(baseItem), pasted, roomPasted: jewel ? roomPasted : undefined, corrupted, jewel: jewel && { noPrice: jewelListings(craft, data).filter((l) => !priced(l)).map((l) => names.get(l)) }, seconds: (Date.now() - began) / 1000, now,
    vials: vials.map((l) => ({ name: names.get(l), brings: baseItem.pools.bloodforged[l.slice(10)].length })), noPrice: craft.vials.filter((l) => !priced(l)).map((l) => names.get(l)),
    wants: placesOf(craft.ends).map((t) => choiceOf((t.either ? craft.ends.filter((x) => x.slot === t.slot) : [t]).map(label))), read: item && readBack(item), locked, crafted: item?.rows.some((r) => r.crafted),
    unpricedToo: [...fluxesFor(craft).map((f) => f.listing).filter((l) => !priced(l) && !craft.excluded.includes(l)).map((l) => names.get(l)), ...(noAstrids ? [ASTRIDS] : [])],
    bothCrafted: craft.astrids?.both?.map(label), noRune: item ? runesMissing(item, craft) : [], unpublished: craft.targets.some((t) => data.mods.get(t.modId).source === 'desecrated'),
    costsBefore: back?.hours && ((uses, bases) => pastCosts(back, { // for facts.mjs, once it knows what the plan uses
      prices, names, currency, mine, fixed: (then) => bases * toEx(base, then),
      uses: [...uses, ...[...craft.runes.map((r) => [`rune:${r}`, bases]), ...(craft.last ? [[craft.last.listing, 1]] : [])].map(([listing, count]) => ({ listing, count, price: priceAt(sheet, listing) }))],
    })),
  });
}

/** What's newer than the records an answer rests on: patch posts, leagues, listings and the planner itself. `moved` are warnings and `unsure` what it couldn't check. It takes what `factsFor` does. */
export async function newsOf({ prices, market, posts, past, newer, done, leagues = ownFile('leagues.json'), league = lastLeague(), mechanics, rules, unnamed, now = Date.now() }) {
  const [back, planner] = [await past, await newer];
  return {
    back, patch: await patchCheck(posts, { mechanics, rules }, done),
    moved: [
      planner?.line, back?.firstDay && `${market.league} is less than a day old. Most things have hardly traded yet, so treat this cost as a guess.`,
      ...leagueNews(prices.leagues ?? [], leagues, market.league, now), ...sheetMoved(prices.sheet, ownFile('crafts/frozen-prices.json'), league, unnamed),
    ].filter(Boolean),
    unsure: [planner?.error, back?.error && `I couldn't tell how settled ${market.league}'s prices are: GGG's exchange feed ${back.error}.`].filter(Boolean),
  };
}

/** The whole answer as text, from what `factsFor` takes. */
export const answerFor = async (asked) => answer(await factsFor(asked));

/** How the cheapest plan is made where it's only there to go by: without the guesses. */
const PLAN_ONLY = { guesses: () => ({}), begin: () => undefined };
/** What a time setting needs to know first: the `cheapest` plan for the same item, and what an hour is worth by it. Nothing at Cheapest, or where it was worked out before (`perHour`). Without a plan to go by, that's the answer (`solved`). */
async function beforeTime({ reasons: _, ...job }, { time, perHour, cheapest }, solve) {
  if (time === CHEAPEST) return {};
  if (perHour) return { time, perHour, cheapest };
  const { plan } = await solve(job, PLAN_ONLY);
  if (plan.failed || plan.finished) return { time: CHEAPEST, solved: { plan } };
  return !(perHourOf(plan) > 0) ? { time: CHEAPEST } : { time, perHour: perHourOf(plan), cheapest: plan };
}

const isCraftFile = (text) => text.trimStart().startsWith('{');

/** What he typed or pasted, as a craft. `choices` say how to read a paste (readItem). */
export function readGiven(text, prices, choices) {
  if (isCraftFile(text)) return JSON.parse(text);
  const data = gameData();
  const item = readTarget(text, data, choices);
  if (readMechanics().some((m) => m.status === 'removed' && m.bases.includes(item.baseName))) throw new Error(`A ${item.baseName} can't be found any more (mechanics.txt), so there's no white one to craft on. Paste another base with the same modifiers.`);
  if (item.rows.length && item.rows.every((r) => r.room)) throw new Error('That jewel has nothing on it but what a Potent Liquid Contempt gave it. Paste one with the modifiers you want on it.');
  return craftFromItem(item, nameListings(prices.sheet, data, engineFile('currency.json')).names);
}
/** The same with what he said to do without in its "avoid". */
function leftOut(given, without, prices) {
  const words = without.flatMap((w) => w.split(',')).map((w) => w.trim()).filter(Boolean);
  if (!words.length) return given;
  const data = gameData();
  const base = data.bases.get(given.base);
  if (!base) return given; // readCraft says what's wrong with that
  return leaveOut(given, words, { base, names: nameListings(prices.sheet, data, engineFile('currency.json')).names, mechanics: readMechanics() });
}
/** What a Contempt gave a jewel he pasted as the one to make. The craft leaves it out, so the answer says so. */
export const roomOn = (text) => /^\+1 (Prefix|Suffix) Modifier allowed/m.exec(text)?.[0];

async function main() {
  const { values: opt, positionals: [file, ...more] } = parseArgs({ allowPositionals: true, options: { without: { type: 'string', multiple: true, default: [] }, base: { type: 'string' }, holding: { type: 'string' }, save: { type: 'string' }, time: { type: 'string' } } });
  if (!file || more.length) throw new Error('Usage: node craft.mjs <craft.json or item.txt> [--base "6 div"] [--holding item.txt] [--without hides] [--time quicker] [--save crafts/new.json]');
  if (opt.save && existsSync(opt.save)) throw new Error(`${opt.save} already exists. Pick another name.`);
  const input = readText(file);
  const holding = opt.holding && readText(opt.holding);
  const [posts, newer] = [fetchPosts(), newerPlanner()]; // beside the prices and the solving, so they hardly ever add any time
  const prices = await loadPrices(engineFile('currency.json'));
  const past = lookBack(prices.sheet.league, engineFile('currency.json'), ownFile('leagues.json'));
  const given = { ...leftOut(readGiven(input, prices), opt.without, prices), ...(opt.time !== undefined && { time: opt.time }) };
  const pasted = !isCraftFile(input);
  const still = () => { console.error('Still working it out. A big craft can take 5 minutes, and more on a slow or busy computer.'); patience = setTimeout(still, AGAIN); };
  let patience = setTimeout(still, SLOW);
  const text = await answerFor({ given, prices, base: opt.base, pasted, roomPasted: pasted ? roomOn(input) : undefined, corrupted: pasted && isCorrupted(input), holding, posts, past, newer }).finally(() => clearTimeout(patience));
  if (opt.save) writeFileSync(opt.save, `${JSON.stringify(given, null, 2)}\n`);
  // A feed that never answered can hold the program open for seconds after the answer is out, so it leaves once that's written.
  process.stdout.write(`${process.stdout.isTTY ? plain(text) : text}\n`, () => process.exit());
}

if (import.meta.main) {
  // A plain Error is something for the owner to fix or answer. Anything else is a bug, and keeps its stack trace.
  await main().catch((e) => { console.error(e.constructor === Error || e instanceof SyntaxError ? e.message : e); process.exitCode = 1; });
}
