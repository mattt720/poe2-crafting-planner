// Which league is the newest, and its first 10 days, while prices are still settling: what the same plan would have cost at other hours.
// All from GGG's hourly feed. An hour never changes once it's over, so .cache/hours.json keeps the ones it has.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { RATED_BY, cached, fetchHour, lastHour, mergePrices, priceAt, ratesOf, saying, withMyPrices } from './prices.mjs';

const HOUR = 3_600_000; const DAY = 24 * HOUR;
const YOUNG = 10 * DAY;
const LONG_AGO = [240, 264]; // hours back: two, in case one is missing
const LAST_DAY = [3, 6, 12, 18, 24]; // hours back
const BEFORE = [168, 96, 48]; // the first of these with prices is what a plan is compared with, to show which way it's going
const BIG = 0.05; // of the cost. An hour only counts if everything dearer than this really traded in it

/** The leagues in leagues.json that have started, oldest first. The first few there have no `started`, because nothing needs it. One after them without a time I can read hasn't, as far as anyone knows. */
const begun = (leagues, now) => leagues.filter((l, i) => (l.started === undefined ? !leagues.slice(0, i).some((x) => x.started) : Date.parse(l.started) <= now));
/** The ones after those with no `started` I can read. */
export const undated = (leagues) => leagues.filter((l, i) => Number.isNaN(Date.parse(l.started)) && (l.started !== undefined || leagues.slice(0, i).some((x) => x.started)));

/** The last league in leagues.json that has started. The next one can be in there before it opens. */
export function newestLeague(leagues, now) {
  const league = begun(leagues, now).findLast((l) => l.started);
  if (!league) throw new Error('No league in leagues.json had started then.');
  return league;
}

/** The leagues that trade and aren't in leagues.json, or shouldn't have started by what it says. `trading` are the names in GGG's feed. Players' own leagues end in "(PL12345)", and a Hardcore one goes with its softcore one. */
export function strangers(trading, leagues, now) {
  const known = new Set(begun(leagues, now).flatMap((l) => l.names));
  return [...new Set(trading.map((l) => l.trim()).filter((l) => !/\(PL\d+\)$/.test(l)).map((l) => l.replace(/^HC /, '')))].filter((l) => !known.has(l));
}

/** What an answer has to say about leagues: one that trades and isn't in leagues.json, or a newer one than the prices are for. sheetMoved in prices.mjs has the rest. */
export function leagueNews(trading, leagues, priced, now) {
  const newest = begun(leagues, now).findLast((l) => l.started);
  const behind = newest && !newest.names.includes(priced) && leagues.some((l) => l.names.includes(priced));
  return [
    ...strangers(trading, leagues, now).filter((l) => l !== priced).map((l) => `A league I don't know has started trading: ${l}. These prices are for ${priced}.`),
    behind && `${newest.names[0]} has started, but these prices are still for ${priced}.`,
  ].filter(Boolean);
}

const onDisk = {
  read: () => { try { return JSON.parse(readFileSync(cached('hours.json'), 'utf8')); } catch { return {}; } },
  write: (what) => { mkdirSync(dirname(cached('hours.json')), { recursive: true }); writeFileSync(cached('hours.json'), JSON.stringify(what)); },
};

/**
 * Undefined once the league is 10 days old. Before that: `firstDay`, and `hours`, past ones as `{ back, hour, rates }`. A league's start
 * comes from leagues.json. One that isn't there, or only as another league's second name, is young if it didn't trade 10 days ago.
 */
async function look(league, currency, leagues, now, store) {
  const kept = store.read();
  if (kept.settled === league) return undefined;
  const newest = lastHour(now);
  const had = kept.league === league && kept.ratedBy === RATED_BY ? kept.hours : {};
  // Nothing at all for an hour is no trade: the servers were down for three days before 1.0.0.
  const get = async (back) => { const hour = newest - back * HOUR; return { back, hour, ...had[hour] ?? ratesOf((await fetchHour(hour))?.markets ?? [], league, currency) }; };
  const started = Date.parse(leagues.find((l) => l.names[0] === league)?.started);
  const known = !Number.isNaN(started);
  if (known ? now - started >= YOUNG : (await Promise.all(LONG_AGO.map(get))).some((h) => h.ours > 0)) {
    store.write({ settled: league });
    return undefined;
  }
  try {
    const hours = await Promise.all([...LAST_DAY, ...BEFORE].map(get));
    store.write({ league, ratedBy: RATED_BY, hours: Object.fromEntries(hours.map(({ hour, ours, rates }) => [hour, { ours, rates }])) });
    return { firstDay: known ? now - started < DAY : hours.find((h) => h.back === 24).ours === 0, hours };
  } catch (e) { return { firstDay: known && now - started < DAY, error: saying(e) }; }
}
/** The same, with an `error` to read after "GGG's exchange feed" where it couldn't be told. It never throws. The check passes its own `store`. */
export const lookBack = (league, currency, leagues, now = Date.now(), store = onDisk) => look(league, currency, leagues, now, store).catch((e) => ({ error: saying(e) }));

/**
 * What a plan would have cost at those hours, in divines: `lastDay`, and `before` with how many hours back and the cost. `firstDay` is
 * passed on. `uses` is what the plan takes, as facts.mjs lists it, `fixed(sheet)` what it costs on top of that, and `mine` are the owner's own
 * prices, which hold at every hour.
 */
export function pastCosts({ firstDay, hours }, { prices, names, currency, mine, uses, fixed }) {
  const total = uses.reduce((sum, u) => sum + u.count * u.price, 0);
  const big = uses.filter((u) => u.count * u.price >= total * BIG);
  const costAt = ({ hour, rates }) => {
    if (!rates) return undefined;
    const { sheet: then, sources } = mergePrices({ sheet: prices.sheet, feed: { hour, league: prices.sheet.league, rates } }, names, currency, hour + HOUR);
    const sheet = withMyPrices(then, mine, names);
    const known = (u) => priceAt(sheet, u.listing) !== undefined;
    if (!uses.every(known) || big.some((u) => !(names.get(u.listing) in mine) && sources.get(u.listing)?.thin)) return undefined; // that hour's price would be today's
    return (uses.reduce((sum, u) => sum + u.count * priceAt(sheet, u.listing), 0) + fixed(sheet)) / sheet.prices.divine;
  };
  const costs = hours.map((h) => ({ back: h.back, cost: costAt(h) })).filter((h) => h.cost !== undefined);
  return { firstDay, lastDay: costs.filter((h) => h.back <= 24).map((h) => h.cost), before: BEFORE.map((back) => costs.find((h) => h.back === back)).find(Boolean) };
}
