// What sells: poe2fun.com's one page of sale history, read once a day and kept in .cache/, or every 6 hours while it can't be read. They said yes to that
// (crafting/windows.md, "Market trends"), and to no more: no other page of theirs, no login. "Sold" is their guess, from listings that vanish.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { COPY } from './update.mjs';
import { RATED_BY, cached, fetchHour, get, ratesOf, saying } from './prices.mjs';

const PAGE = 'https://poe2fun.com/gearHistory';
const HOUR = 3_600_000;
const AGAIN = 6 * HOUR; // the least between two reads, whatever came of the first
export const BANDS = [1, 6, 11, 16, 21, 41, 61, 101]; // div each price band starts at
const KINDS = { armour: /^(Helmets|Gloves|Boots|Body_Armours|\w+_Shields|Targes|Bucklers)/, jewellery: /^(Rings|Amulets|Belts)/, jewels: /^(Ruby|Emerald|Sapphire|Diamond)/, weapons: /^(?!Tablets)/ }; // by the engine's name of a base, the first that fits
export const KIND_NAMES = Object.keys(KINDS);

// ---- Reading it
const UNKNOWN = "isn't built the way I know";
/** The JSON object that begins at `from`. */
function objectAt(text, from) {
  let [depth, quoted] = [0, false];
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '\\') i += 1; else if (c === '"') quoted = false; } else if (c === '"') quoted = true;
    else if (c === '{') depth += 1; else if (c === '}') { depth -= 1; if (!depth) return JSON.parse(text.slice(from, i + 1)); }
  }
  throw new Error(UNKNOWN);
}
const isCount = (n) => Number.isInteger(n) && n >= 0;
const isDiv = (n) => n === null || (Number.isFinite(n) && n >= 0);
function baseFrom({ base, counts, total, trend }) {
  const bands = BANDS.map((b) => counts?.[b]);
  if (typeof base?.en !== 'string' || !bands.every(isCount) || !isCount(total) || !isCount(trend?.week) || !isCount(trend.weekDays) || !isDiv(trend.median)) throw new Error(UNKNOWN);
  if (bands.reduce((sum, n) => sum + n, 0) !== total) throw new Error(UNKNOWN); // a price band I don't know of
  return { name: base.en, bands, total, perDay: trend.weekDays ? trend.week / trend.weekDays : total, days: trend.weekDays, median: trend.median ?? undefined };
}

/** What their page says: the league and day it's for, and what each base sold. `often` has the affixes most seen on a base, for the few it says that of. It throws where the page isn't what it was. */
export function readSales(html) {
  const text = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map(([, part]) => JSON.parse(part)).join('');
  const at = text.indexOf('"market":{');
  if (at < 0) throw new Error(UNKNOWN);
  const { league, date, created, stale, overview, frequent } = objectAt(text, at + '"market":'.length);
  const day = /^\d{8}$/.test(date) && date.replace(/(....)(..)(..)/, '$1-$2-$3');
  if (typeof league !== 'string' || !day || Number.isNaN(Date.parse(day)) || !Number.isFinite(created) || !Array.isArray(overview) || !overview.length) throw new Error(UNKNOWN);
  const often = Object.entries(frequent ?? {}).filter(([, list]) => Array.isArray(list) && list.length && list.every(([what, n]) => typeof what === 'string' && isCount(n)));
  return { league, day, at: created, stale: stale === true, bases: overview.map(baseFrom), often: Object.fromEntries(often) };
}

/** One of the files in .cache/, written whole or not at all, so that a read isn't forgotten where the PC goes off halfway. */
const onDisk = (name) => ({
  read: () => { try { return JSON.parse(readFileSync(cached(name), 'utf8')); } catch { return {}; } },
  write: (what) => { mkdirSync(cached('.'), { recursive: true }); writeFileSync(cached(`${name}.new`), JSON.stringify(what)); renameSync(cached(`${name}.new`), cached(name)); },
});
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Whether the page can be asked for: on another day than the last time, or the same day where it couldn't be reached, and always 6 hours later. A page I can't read won't be any better the same day. */
const isDue = ({ tried, error }, now) => tried === undefined || tried > now || (now - tried >= AGAIN && (dayOf(tried) !== dayOf(now) || Boolean(error && error !== UNKNOWN)));

/**
 * Today's `sales`, read now if that's due. A read that fails keeps the last copy, with an `error`. It's written down before it's asked for, so that whatever
 * happens then it can't be asked again and again. A copy of the planner never asks: it isn't the one they said yes to. The check passes its own `ask` and `store`.
 */
export async function loadSales({ now = Date.now(), ask = () => get(PAGE, { as: 'text' }), store = onDisk('sales.json'), copy = COPY } = {}) {
  if (copy) return { notHere: 'poe2fun.com said yes to one planner reading what sells, and this is a copy of that one.' };
  const kept = store.read();
  const { sales, error } = kept;
  if (!isDue(kept, now)) return { sales, error };
  store.write({ sales, error: "didn't answer the last time", tried: now });
  const read = await ask().then((html) => { if (html === undefined) throw new Error('is gone (404)'); return { sales: readSales(html) }; }).catch((e) => ({ sales, error: saying(e) }));
  store.write({ ...read, tried: now });
  return read;
}

// ---- What to make of it
const sumOf = (list) => list.reduce((sum, n) => sum + n, 0);
/** What share of a base's sales is in each band: that day's, or where that day had none, all in the band of its asking price. */
const sharesOf = ({ bands, total, median }) => (total ? bands.map((n) => n / total) : bands.map((_, i) => (median !== undefined && i === Math.max(0, BANDS.findLastIndex((from) => from <= median)) ? 1 : 0)));
/**
 * A row for each base, the best first. With a `budget` only the bands that start under it count, and an asking price over it is left out. `by` is `hot`: the div
 * that change hands for it in a day, each sale at its band's lowest, or `fast`: how many sell, or `profit`: the most one of his own `crafts` makes, and then only
 * those. A base he crafts for less than his budget has a row whether it sells or not. `known` are the bases the planner can craft, each with the engine's name for it.
 */
export function salesRows({ bases }, { budget = Infinity, kind = 'all', by = 'hot', crafts = [], known }) {
  const his = crafts.filter((c) => c.costs <= budget);
  const unlisted = [...new Set(his.map((c) => c.name))].filter((name) => !bases.some((b) => b.name === name)).map((name) => ({ name, bands: BANDS.map(() => 0), total: 0, perDay: 0, unlisted: true }));
  const rows = [...bases, ...unlisted].filter((b) => known.has(b.name) && (kind === 'all' || KIND_NAMES.find((k) => KINDS[k].test(known.get(b.name))) === kind)).map((b) => {
    const each = sharesOf(b).map((share, i) => (BANDS[i] <= budget ? b.perDay * share : 0));
    const ours = his.filter((c) => c.name === b.name);
    const best = ours.filter((c) => c.profit !== undefined).sort((x, y) => y.profit - x.profit)[0];
    const sold = sumOf(each);
    return { ...b, sold, worth: sumOf(each.map((n, i) => n * BANDS[i])), most: sold ? each.indexOf(Math.max(...each)) : undefined, median: b.median <= budget ? b.median : undefined, best, isHis: ours.length > 0 };
  }).filter((r) => r.sold > 0 || r.isHis);
  const order = { hot: (r) => r.worth, fast: (r) => r.sold, profit: (r) => r.best.profit }[by];
  return rows.filter((r) => by !== 'profit' || r.best).sort((a, b) => order(b) - order(a));
}

// ---- What the materials did in a week, from GGG's exchange: noon of each day, which never changes once it's over
const DAY = 24 * HOUR;
const NOON = 12 * HOUR; // UTC
const POINTS = 8; // days, today's or yesterday's noon included
const TRADED = 20; // fewer in the hour is no market price
const LEAST = 5; // chaos. A cheaper one moves by half for nothing, and hardly counts in a craft
const PAUSE = HOUR; // before one that failed is asked for again

/** The rates at the last 8 noons, oldest first, as `{ hour, rates }`: 8 requests the first time, then one a day. One without enough trade in this league is left out, and so is one that couldn't be read, until an hour later. */
export async function loadDays({ league, currency, now = Date.now(), ask = fetchHour, store = onDisk('days.json') }) {
  const kept = store.read();
  const { days: had = {}, failed: before } = kept.league === league && kept.ratedBy === RATED_BY ? kept : {};
  const isTooSoon = before <= now && now - before < PAUSE;
  const read = async (hour) => {
    if (isTooSoon) throw new Error("didn't answer the last time");
    const found = await ask(hour);
    if (!found) throw new Error("aren't out yet");
    return ratesOf(found.markets, league, currency).rates ?? {};
  };
  const newest = Math.floor((now - NOON - HOUR) / DAY) * DAY + NOON; // the hour has to be over
  const hours = Array.from({ length: POINTS }, (_, i) => newest - (POINTS - 1 - i) * DAY);
  const asked = await Promise.allSettled(hours.map(async (hour) => [hour, had[hour] ?? await read(hour)]));
  const got = asked.flatMap(({ value }) => (value ? [value] : []));
  const failed = asked.find((a) => a.reason);
  if (!isTooSoon && hours.some((hour) => !had[hour])) store.write({ league, ratedBy: RATED_BY, days: Object.fromEntries(got), ...(failed && { failed: now }) });
  if (failed && got.length < 2) throw failed.reason;
  return got.map(([hour, rates]) => ({ hour, rates })).filter(({ rates }) => Object.keys(rates).length);
}

/** The materials that moved most over those `days` and since, counted in divines: `{ name, chaos, by, since, line }`. `names` are the ones the planner uses. */
export function movers({ days, rates, names, currency, count = 6 }) {
  const [chaos, div] = [currency['Chaos Orb'], currency['Divine Orb']];
  const inDiv = (all, id) => (all[id]?.[1] >= TRADED && all[div] ? all[id][0] / all[div][0] : undefined);
  return [...new Set(names)].filter((name) => name !== 'Chaos Orb' && name !== 'Divine Orb' && currency[name]).flatMap((name) => {
    const id = currency[name];
    const line = days.map(({ hour, rates: then }) => ({ hour, each: inDiv(then, id) })).filter((p) => p.each);
    const each = inDiv(rates, id);
    const costs = each && rates[id][0] / rates[chaos][0];
    return !each || !line.length || costs < LEAST ? [] : [{ name, chaos: costs, by: each / line[0].each - 1, since: line[0].hour, line: [...line.map((p) => p.each), each] }];
  }).sort((a, b) => Math.abs(Math.log(1 + b.by)) - Math.abs(Math.log(1 + a.by))).slice(0, count);
}
