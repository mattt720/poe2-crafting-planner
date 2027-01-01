// What the windows need from outside: what a craft does, kept for the hour it's from, and whether there's a newer planner.
import { engineFile, newsOf } from './craft.mjs';
import { lookBack } from './firstdays.mjs';
import { fetchPosts } from './patch.mjs';
import { loadPrices, mergePrices, nameListings } from './prices.mjs';
import { readMechanics, readRules } from './rules.mjs';
import { newerPlanner } from './update.mjs';

export const HOUR = 3_600_000;
const LOOKS = 10 * 60_000; // ms between two looks for a newer planner. GitHub lets a copy ask 60 times an hour

/** What the windows say of a newer planner. They get it by themselves when they open, once the program behind the last window has gone. */
export const newerSaid = ({ line, held, ...rest }) => (line ? { line: `There's a newer planner. ${held ? `It can't get that by itself, because ${held}. Ask Claude to look.` : 'Close this, and open it again after a minute to get it. If this is still here then, ask Claude to look.'}` } : rest);

/**
 * Which planner is running, for the bottom of the windows, and whether GitHub has a newer one: `look` asks now and every 10 minutes from then on, because a window
 * can be open all evening. `shown` gives its number `n`, whether it `isNew`, when it last asked (`at`), and what came of it, as in newerSaid. `version` is what versionOf said before
 * any of the planner was loaded: read later it could be one that came in meanwhile. The check passes its own `ask`.
 */
export function watchPlanner({ isNew, changed = () => {}, log = console.error, version, ask = newerPlanner }) {
  let now = { isNew };
  const put = (part) => { now = { isNew, ...part }; changed(); };
  const own = Promise.resolve(version).then(({ n = 'unknown', ...its }) => { put({ n }); return { n, ...its }; });
  const once = async () => {
    const { n, commit, error } = await own;
    const got = error ? { error } : newerSaid(await ask(undefined, undefined, commit));
    put({ n, at: Date.now(), ...(got.error && now.line ? { line: now.line } : got) }); // one that was there still is when the internet goes
  };
  const again = () => once().catch(log);
  return { shown: () => now, look: () => { setInterval(again, LOOKS).unref(); return again(); } };
}

/** GGG's posts, the prices and the rest a craft needs from outside, fetched again once the hour is over. */
export function liveFeeds() {
  let [last, hour] = [undefined, undefined];
  const fetched = async () => {
    const posts = fetchPosts();
    const prices = await loadPrices(engineFile('currency.json'));
    return { prices, posts, past: lookBack(prices.sheet.league, engineFile('currency.json'), engineFile('../leagues.json')) };
  };
  return () => {
    const now = Math.floor(Date.now() / HOUR);
    if (hour !== now) { hour = now; last = fetched(); last.catch(() => { hour = undefined; }); }
    return last;
  };
}

/** What a desk goes by from what was fetched: the prices, what their listings are called, and the news: what's newer than the planner's records. */
export async function readFeeds(feeds, data) {
  const currency = engineFile('currency.json');
  const { names, unnamed } = nameListings(feeds.prices.sheet, data, currency);
  const market = mergePrices(feeds.prices, names, currency);
  const mechanics = readMechanics();
  return { market, names, news: await newsOf({ ...feeds, market, mechanics, rules: readRules(mechanics).rules, unnamed }) };
}

/**
 * Something to wait for before the next thing he does, or nothing: `open` where that's asked for, and until it's done whatever he does after it waits too, in
 * the order he did it. What goes wrong with it is for the one that asked.
 */
export function inTurn(open) {
  let last;
  return (isAsked) => {
    const before = last?.catch(() => {});
    if (!isAsked) return before;
    const mine = Promise.resolve(before).then(open).finally(() => { if (last === mine) last = undefined; });
    last = mine;
    return mine;
  };
}
