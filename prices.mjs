// Prices for a craft, in exalts: POE2HTC's hourly sheet (from poe.ninja), with GGG's own exchange hour laid over it.
// Two requests in a normal hour, and 8 more in a league's first 10 days (firstdays.mjs), kept in .cache/ until the next one. Old prices are never passed off as fresh.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEWER } from './update.mjs';

const SHEET = 'https://raw.githubusercontent.com/Dboire9/POE2_HTC/prices/prices.json';
const FEED = 'https://web.poecdn.com/api/currency-exchange/poe2/';
/** A file in .cache/. The check keeps its own somewhere else, so that a made-up price can never end up in an answer. */
export const cached = (file) => join(process.env.POE2_CRAFTER_CACHE ?? join(import.meta.dirname, '.cache'), file);
const HOUR = 3_600_000;
export const FRESH = 3 * HOUR;
const MIN_MARKETS = 1000; // fewer in our league means the hour is broken or the league is dead
const MIN_TRADED = 20; // fewer in the hour is no market price
const BIG_GAP = 0.25;

// ---- Names. Everything else on the sheet is named by its own key or by the engine's modifier data.
const ORBS = {
  transmute: 'Orb of Transmutation', augment: 'Orb of Augmentation', regal: 'Regal Orb', exalt: 'Exalted Orb', chaos: 'Chaos Orb',
  annul: 'Orb of Annulment', alchemy: 'Orb of Alchemy', vaal: 'Vaal Orb', divine: 'Divine Orb', fracture: 'Fracturing Orb',
};
const MARKS = {
  hide: ['Scarlet Hide', 'Incurable Hide', 'Undying Hide'], iron: ['Crimson Iron', 'Sanguine Iron', 'Sovereign Iron'],
  gold: ['Vermilion Gold', 'Auric Gold', 'Eternal Gold'], bloodstone: ['Raw Bloodstone'],
};
const CATALYSTS = {
  life: 'Flesh', mana: 'Neural', defences: 'Carapace', physical: "Uul-Netol's", fire: "Xoph's", cold: "Tul's", lightning: "Esh's",
  chaos: "Chayula's", attack: 'Reaver', caster: 'Sibilant', speed: 'Skittering', attribute: 'Adaptive', minion: 'Necrotic',
};
const GRADES = ['', '_greater', '_perfect'];
/** Named whether or not POE2HTC's sheet has them, because a craft that can't do without one has to be able to ask for its price. It never has a Bloodvial, a Flux or anything for jewels, so only GGG's feed or the one crafting can price those. */
const ALWAYS = new Map([
  ...['Komaki', 'Eldra', 'Rithva', 'Sevira'].map((who) => [`bloodvial:${who.toLowerCase()}`, `Bloodvial of ${who}`]),
  ...['Blazing', 'Chilling', 'Crackling', 'Void'].map((what) => [`flux:${what.toLowerCase()}`, `${what} Flux`]),
  ...['Passion', 'Breath', 'Ire', 'Betrayal'].map((what) => [`rune:${what.toLowerCase()}-of-aldur`, `${what} of Aldur`]),
  ['rune:astrids-creativity', "Astrid's Creativity"],
]);
/** The sheet's fallbacks for an essence or bone it doesn't list. They stand for no one item. */
const NAMELESS = 'essence:perfect:Belts/PerfectEssence_FlaskChargeGeneration'; // on the sheet, but the engine has no such modifier
const FLAT = new Set(['desecrate', 'desecrate_ancient', 'perfect_essence', 'essence', 'essence_lesser', 'essence_greater']);
const slug = (name) => name.toLowerCase().replace(/[^a-z]/g, '');

/** What a listing is called, before it is matched to the game's own list of names. */
function roughName(listing, data) {
  const [head, ...rest] = listing.split(':');
  if (head === 'rune') return rest[0];
  if (head === 'bone') return `${rest[0].endsWith('_ancient') ? 'Ancient' : 'Preserved'} ${rest[0].split('_')[0]}`;
  if (head === 'mark') return GRADES.map((g, i) => (rest[0].split('_')[0] + g === rest[0] ? MARKS[rest[0].split('_')[0]]?.[i] : undefined)).find(Boolean);
  if (head === 'essence') {
    const tiers = data.mods.get(rest.slice(1).join(':'))?.tiers.map((t) => t.name) ?? [];
    if (rest[0] === 'perfect') return tiers[0];
    return tiers.find((t) => (rest[0] === 'normal' ? !/^(Lesser|Greater) /.test(t) : slug(t).startsWith(rest[0])));
  }
  if (listing.startsWith('catalyst_refined_')) return `Refined ${CATALYSTS[listing.slice(17)]} Catalyst`;
  if (listing.startsWith('catalyst_')) return `${CATALYSTS[listing.slice(9)]} Catalyst`;
  if (listing.startsWith('Omen')) return listing;
  const [orb, grade] = listing.split('_');
  return ORBS[orb] && `${grade ?? ''} ${ORBS[orb]}`;
}

/** The essences that land a modifier, or at least a tier of it, the lowest first, as the sheet lists them. None where it isn't an essence's. */
export function essencesFor(mod, tier = mod.tiers.length) {
  if (mod.source === 'perfect_essence') return [`essence:perfect:${mod.id}`];
  return mod.source === 'essence' ? mod.tiers.slice(-tier).map(({ name }) => `essence:${/^(Lesser|Greater) /.exec(name)?.[1].toLowerCase() ?? 'normal'}:${mod.id}`) : [];
}

/** What only goes on a jewel. */
const forJewels = (data) => [
  'bone:cranium', 'mark:bloodstone', ...Object.keys(CATALYSTS).map((tag) => `catalyst_refined_${tag}`),
];

/** Whether it's an essence for a kind of item the engine has no base of. POE2HTC can plan one before our engine does, and then no route here can use it. */
const isForNoBase = (listing, data) => { const [, base] = /^essence:\w+:([^/]+)\//.exec(listing) ?? []; return base !== undefined && !data.bases.has(base); };
/**
 * Every listing the planner knows by the item's in-game name, whether or not the sheet has a price for it. `unnamed` is what a new league added that we can't match,
 * and that a route could have used.
 */
export function nameListings(sheet, data, currency) {
  const real = new Map(Object.keys(currency).map((n) => [slug(n), n]));
  const names = new Map(ALWAYS);
  const unnamed = [];
  for (const listing of new Set([...listingsOf(sheet), ...forJewels(data), ...[...data.mods.values()].flatMap((mod) => essencesFor(mod))])) {
    const s = slug(roughName(listing, data) ?? '');
    const name = real.get(s) ?? real.get(s.replace(/^perfect/, '')); // "Perfect Essence of Horror" is sold as "Essence of Horror"
    if (name) names.set(listing, name);
    else if (!FLAT.has(listing) && listing !== NAMELESS && !isForNoBase(listing, data)) unnamed.push(listing);
  }
  return { names, unnamed };
}

// ---- Listings: one flat key per thing with a price, spelled as the engine's listingOf does ('bone:rib', 'mark:hide_perfect').
export const listingsOf = (s) => [
  ...Object.keys(s.prices), ...Object.keys(s.omens), ...Object.keys(s.bones).map((k) => `bone:${k}`), ...Object.keys(s.forgemarks).map((k) => `mark:${k}`),
];
const spot = (listing) => (listing.startsWith('bone:') ? ['bones', listing.slice(5)] : listing.startsWith('mark:') ? ['forgemarks', listing.slice(5)]
  : listing.startsWith('Omen') ? ['omens', listing] : ['prices', listing]);
export const priceAt = (sheet, listing) => { const [group, key] = spot(listing); return sheet[group][key]; };

/** The sheet with these listings repriced. `prices` is a list of [listing, exalts]. */
export function repriced(sheet, prices) {
  const next = { ...sheet, prices: { ...sheet.prices }, omens: { ...sheet.omens }, bones: { ...sheet.bones }, forgemarks: { ...sheet.forgemarks } };
  for (const [listing, ex] of prices) { const [group, key] = spot(listing); next[group][key] = ex; }
  return next;
}

/** What the live sheet has that the engine and rules were never checked with. `known` is the sheet the reference crafts are frozen on, `checkedIn` the last league worked in. */
export function sheetMoved(sheet, known, checkedIn, unnamed) {
  const now = new Set(listingsOf(sheet));
  const gone = listingsOf(known).filter((l) => !now.has(l));
  return [
    sheet.league !== checkedIn && `Prices are for ${sheet.league}, but the rules and game data were last checked in ${checkedIn}. Don't trust this until they've been updated${NEWER ? `. ${NEWER}` : ': CLAUDE.md, "When a new league starts".'}`,
    gone.length > 0 && `The price sheet no longer lists ${some(gone)}, so any route using ${gone.length > 1 ? 'them' : 'it'} is left out.`,
    unnamed.length > 0 && `The price sheet lists something I don't know: ${some(unnamed)}. A route using ${unnamed.length > 1 ? 'one' : 'it'} could be missing or misnamed.`,
  ].filter(Boolean);
}
/** The first few of a list, and how many more. */
export const some = (xs, n = 5) => `${xs.slice(0, n).join(', ')}${xs.length > n ? ` and ${xs.length - n} more` : ''}`;

// ---- GGG's feed
const EX = 'Exalted Orb'; const CHAOS = 'Chaos Orb'; const DIV = 'Divine Orb';

/** The rule feedRates goes by. It's kept beside any rates in .cache/, so that ones made by another rule are fetched again and never compared with these. */
export const RATED_BY = 'average of the cheapest third';
/** What the cheapest third of all `n` sold went for on average. Of the market it ends in, only the part up to there counts. */
function cheapestThird(list, n) {
  const third = n / 3;
  let [counted, spent] = [0, 0];
  for (const s of list.toSorted((a, b) => a.ex - b.ex)) {
    const part = Math.min(s.n, third - counted);
    counted += part;
    spent += part * s.ex;
  }
  return spent / third;
}

/**
 * What each item can be bought for in one hour: id -> [exalts, how many were sold]. Of everything sold for exalts, chaos and divines it's the average of the
 * cheapest third. The average of it all let one silly market set the price, which nobody has to buy in: an essence of 0.19c came to 82c (1 Jan 2027). And the
 * price of the one market that third ends in jumped: exalt buyers pay 20 to 30% less and are about a third, so a small shift swapped one for another.
 * Chaos is the yardstick, with exalts and divines at their own direct chaos rate: going through exalts instead made everything bought with chaos about 10%
 * dearer than it was (28 Dec 2026).
 */
export function feedRates(markets, league, currency) {
  const ours = markets.filter((m) => m.league === league);
  const [ex, chaos, div] = [currency[EX], currency[CHAOS], currency[DIV]];
  const sales = new Map();
  for (const { market_pair: [a, b], volume_traded: v } of ours) {
    if (!v[a] || !v[b]) continue;
    for (const [item, paid] of [[a, b], [b, a]]) if ([ex, chaos, div].includes(paid)) sales.set(item, [...(sales.get(item) ?? []), { paid, each: v[paid] / v[item], n: v[item] }]);
  }
  const direct = (item, paid) => sales.get(item)?.find((s) => s.paid === paid);
  const [chaosInEx, divInChaos] = [direct(chaos, ex), direct(div, chaos)];
  if (!chaosInEx || !divInChaos) return { markets: 0, rates: {} };
  const worth = { [ex]: 1, [chaos]: chaosInEx.each, [div]: divInChaos.each * chaosInEx.each };
  const rates = {};
  for (const [item, list] of sales) {
    const n = list.reduce((sum, s) => sum + s.n, 0);
    rates[item] = [worth[item] ?? cheapestThird(list.map((s) => ({ n: s.n, ex: s.each * worth[s.paid] })), n), n];
  }
  return { markets: ours.length, rates };
}

/** One file off the web, or undefined if it isn't there (404), like an hour GGG hasn't published. */
export async function get(url, { signal = AbortSignal.timeout(15_000), as = 'json' } = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': 'poe2-crafter/1.0' }, signal });
  if (r.status === 404) return undefined;
  if (!r.ok) throw new Error(`answered with an error (HTTP ${r.status})`);
  return r[as]();
}

/** Every market of one hour, in every league. Undefined if GGG has nothing for it. */
export const fetchHour = (ms) => get(`${FEED}${ms / 1000}`);

/** The newest hour that has finished. */
export const lastHour = (now) => Math.floor(now / HOUR) * HOUR - HOUR;
/** What our league's trade in one hour comes to, or no rates if there's too little of it to go by. */
export function ratesOf(markets, league, currency) {
  const { markets: ours, rates } = feedRates(markets, league, currency);
  return { ours, rates: ours >= MIN_MARKETS ? rates : undefined };
}

/**
 * The newest finished hour with real trade in it as `feed`, or why there is none. `leagues` are all that traded, and `quiet` means GGG's
 * feed is fine and it's our league that hardly trades.
 */
async function fetchFeed(now, league, currency) {
  const newest = lastHour(now);
  let none = { why: 'has nothing for the last 3 hours' };
  for (const hour of [newest, newest - HOUR, newest - 2 * HOUR]) {
    const body = await fetchHour(hour);
    if (!body?.markets?.length) continue;
    const leagues = none.leagues ?? [...new Set(body.markets.map((m) => m.league))];
    const { ours, rates } = ratesOf(body.markets, league, currency);
    if (rates) return { feed: { hour, league, rates }, leagues };
    none = { why: `has only ${ours} markets for ${league}`, leagues, quiet: true };
  }
  return none;
}

const readCache = () => { try { const kept = JSON.parse(readFileSync(cached('prices.json'), 'utf8')); return kept.ratedBy === RATED_BY ? kept : { sheet: kept.sheet }; } catch { return {}; } };
/** What went wrong with a fetch, to read after the source's name. */
export const saying = (e) => (e.name === 'TimeoutError' ? "didn't answer in time" : e.message === 'fetch failed' ? "can't be reached" : e instanceof SyntaxError ? "didn't send data I can read" : e.message);

/** The sheet, if it's one we can read. Anything else counts as the source being down. */
function checked(sheet) {
  if (!sheet) throw new Error('is gone (404)');
  if (!sheet.league || !(sheet.prices?.chaos > 0) || !(sheet.prices?.divine > 0) || !sheet.omens || !sheet.bones || !sheet.forgemarks || !Number.isFinite(Date.parse(sheet.updatedAt))) throw new Error("isn't in the shape I know");
  return sheet;
}

/** Fetches what this hour's cache lacks. A source that fails keeps its last copy, and its error is handed on to be said. `leagues` and `quiet` are as in fetchFeed. */
export async function loadPrices(currency, now = Date.now()) {
  const old = readCache();
  const thisHour = Math.floor(now / HOUR);
  if (old.done === thisHour) return { ...old, errors: {} };
  const errors = {};
  const sheet = await get(SHEET).then(checked).catch((e) => { errors.sheet = saying(e); }) ?? old.sheet;
  if (!sheet) throw new Error(`No prices: the price sheet ${errors.sheet ?? 'is gone'} and there is no earlier copy. Nothing was costed.`);
  const got = await fetchFeed(now, sheet.league, currency).catch((e) => ({ why: saying(e) }));
  if (got.why) errors.feed = got.why;
  const [feed, leagues] = [got.feed ?? old.feed, got.leagues ?? []];
  // Only a full set counts for the hour, so a source that was down is asked again next time.
  const next = { ...(Object.keys(errors).length ? {} : { done: thisHour }), ratedBy: RATED_BY, sheet, leagues, ...(feed ? { feed } : {}) };
  mkdirSync(cached('.'), { recursive: true });
  writeFileSync(cached('prices.json'), JSON.stringify(next));
  return { ...next, errors, quiet: got.quiet };
}

// ---- Putting the two together
export const clock = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', timeZone: 'Europe/London' });
const hours = (ms) => `${Math.round(ms / HOUR)} hours`;

/**
 * One sheet to solve with, and what has to be said about it: `label` for the first line, `at` when its prices are from, `stale` when nothing is fresh,
 * `notes` for the rest, and `sources` with both prices per listing.
 */
export function mergePrices({ sheet, feed, errors = {} }, names, currency, now = Date.now()) {
  const sheetAt = Date.parse(sheet.updatedAt);
  const feedEnd = feed?.league === sheet.league ? feed.hour + HOUR : -Infinity;
  const [sheetFresh, feedFresh] = [now - sheetAt <= FRESH, now - feedEnd <= FRESH];
  const useFeed = feedFresh || (!sheetFresh && feedEnd > sheetAt);
  const sources = new Map();
  const laid = [];
  if (useFeed) {
    // A price kept from the sheet keeps its worth in chaos, not in exalts: that is how anything dear is traded.
    const drift = feed.rates[currency[CHAOS]][0] / sheet.prices.chaos;
    for (const [listing, name] of names) {
      if (name === EX) continue;
      const [ex, traded] = feed.rates[currency[name]] ?? [undefined, 0];
      if (priceAt(sheet, listing) === undefined) {
        if (traded) laid.push([listing, ex]);
        sources.set(listing, { name, from: 'GGG', traded, alone: true, thin: traded < MIN_TRADED, gap: 0 });
        continue;
      }
      const kept = priceAt(sheet, listing) * drift;
      const thin = traded < MIN_TRADED;
      sources.set(listing, { name, from: thin ? 'poe.ninja' : 'GGG', traded, thin, gap: ex === undefined ? 0 : ex / kept - 1, other: thin ? ex : kept });
      laid.push([listing, thin ? kept : ex]);
    }
  }
  const down = errors.feed ? `GGG's feed ${errors.feed}` : `GGG's feed has nothing newer than ${Number.isFinite(feedEnd) ? clock(feedEnd) : 'the last 3 hours'}`;
  const newest = Math.max(sheetAt, feedEnd);
  const notes = [];
  if (useFeed && errors.feed) notes.push(`${down} right now, so these are its prices from the hour to ${clock(feedEnd)}.`);
  if (errors.sheet || !sheetFresh) notes.push(`The poe.ninja sheet${useFeed ? ', used for anything too thin on the exchange,' : ''} is ${sheetFresh ? `a copy from ${clock(sheetAt)}` : `${hours(now - sheetAt)} old`}${errors.sheet ? ` (it ${errors.sheet})` : ''}.`);
  if (!useFeed) notes.push("On poe.ninja's sheet, an omen that hardly trades can keep an old price, and a few essences are guessed from their other levels.");
  return {
    sheet: repriced(sheet, laid), league: sheet.league, sources, notes, at: useFeed ? feedEnd : sheetAt,
    stale: sheetFresh || feedFresh ? undefined : `PRICES ARE ${hours(now - newest).toUpperCase()} OLD. Neither price source has anything newer, so check the big ones in game first.`,
    label: useFeed ? `GGG's exchange prices, hour to ${clock(feedEnd)}` : `poe.ninja prices from ${clock(sheetAt)}, because ${down}`,
  };
}

/** Prices the two sources disagree on by more than a quarter. */
export const isBigGap = (s) => s !== undefined && !s.thin && Math.abs(s.gap) > BIG_GAP;

// ---- His own prices, which always win
/** "6 div", "8.3c" or "12 ex" in exalts, at this sheet's rates. */
export function toEx(text, sheet) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(div|d|chaos|c|ex)\s*$/i.exec(String(text));
  if (!m || Number(m[1]) === 0) throw new Error(`I can't read the price "${text}". Write it like "6 div", "8.3c" or "12 ex".`);
  return Number(m[1]) * { d: sheet.prices.divine, c: sheet.prices.chaos, e: 1 }[m[2][0].toLowerCase()];
}

/** His own prices as he types them after --price, `Name=10c`, by name. `like` is the name an example uses. */
export const pricesTyped = (typed = [], like) => Object.fromEntries(typed.map((p) => {
  const [name, price, ...more] = p.split('=').map((x) => x.trim());
  if (!price || more.length) throw new Error(`I can't read --price "${p}". Write it like "${like}=10c".`);
  return [name, price];
}));

/** The sheet with his prices laid over it, by in-game name. The chaos and divine rates go first, since the rest are quoted in them. */
export function withMyPrices(sheet, mine, names) {
  const order = [CHAOS, DIV, ...Object.keys(mine).filter((n) => n !== CHAOS && n !== DIV)].filter((n) => n in mine);
  return order.reduce((s, name) => {
    const listings = [...names].filter(([, n]) => n === name).map(([l]) => l);
    if (listings.length === 0 || name === EX) throw new Error(`"${name}" isn't a currency I price. Use its full in-game name.`);
    return repriced(s, listings.map((l) => [l, toEx(mine[name], s)]));
  }, sheet);
}
