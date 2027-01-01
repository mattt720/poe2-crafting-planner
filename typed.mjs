// What he types and pastes, checked before anything is done with it, and an error put in the words the windows use.

import { withChoice } from './read.mjs';

const LONGEST_PASTE = 20_000; // characters
export const LEAST_PRICE = 0.001; // chaos or div
const MOST = 100_000; // of anything he types a number of

/** Something for him to put right, and not a fault in here. */
export const isPlain = (e) => e.constructor === Error;
/** An error as the windows say it: without the parts about craft files and what to type. */
export const inShort = (message) => message.split(/(?<=[.?])\s+(?=[A-Z])/).filter((sentence) => !/craft file|--/.test(sentence)).join(' ') || message;
/** What reading a paste gives: `value`, or `asks` where he has to say what a line is or which level it is, or the `error`. */
export function readAs(read) {
  try { return { value: read() }; } catch (e) {
    if (!isPlain(e)) throw e;
    return e.unclear || e.noLevel ? { asks: { lines: e.unclear ?? [], noLevel: Boolean(e.noLevel) } } : { error: inShort(e.message) };
  }
}

export const isText = (x) => typeof x === 'string' && x.length <= LONGEST_PASTE;
export const numberFrom = (x, what, least = 0) => { const n = typeof x === 'string' && x.trim() !== '' ? Number(x) : x; if (typeof n !== 'number' || !(n >= least && n <= MOST)) throw new Error(`${what} has to be a number.`); return n; };
export const oneOf = (x, all, what) => { if (!all.includes(x)) throw new Error(`I don't know that ${what}.`); return x; };

const AMOUNT = /^(.*?)\s*(c|div)?$/;
/** What he typed of a price or a budget, in div, or in chaos where it's written like "130c": `{ n, unit }`. */
export function amountFrom(typed, what) {
  const [, n, unit] = typeof typed === 'string' ? AMOUNT.exec(typed) : [, typed];
  return { n: numberFrom(n, what), unit: unit === 'c' ? 'chaos' : 'div' };
}
/** That the way it's written down, which is a craft file's way too. */
export const written = ({ n, unit }) => (unit === 'chaos' ? `${n}c` : `${n} div`);
/** One that was written down, as he typed it. */
export const amountOf = (price) => (price === undefined ? {} : amountFrom(price, 'That price'));
/** What it comes to in div at the prices of this `market`. */
export function divOf({ n, unit }, market) {
  if (unit === 'div') return n;
  if (!market) throw new Error('There are no prices yet to count chaos by. Type it in div.');
  return (n * market.sheet.prices.chaos) / market.sheet.prices.divine;
}
/** What one sold for: in div at the rate of that moment, and as he typed it where that was chaos. */
export const saleOf = (typed, market) => { const amount = amountFrom(typed, 'What it sold for'); return { sold: divOf(amount, market), soldAs: amount.unit === 'chaos' ? written(amount) : undefined, soldOn: today() }; };
/** The last one of a craft that he sold, if he did. */
export const lastSale = ({ made = [] }) => made.findLast((m) => m.sold !== undefined);
/** What he gets for one of that craft, to go by for another one of the same: his price, or his last sale as one. */
export function sellsLike(craft) {
  const { sold, soldAs, soldOn, when } = lastSale(craft) ?? {};
  return craft.sells ?? (sold === undefined ? undefined : { div: sold, as: soldAs, asOf: soldOn ?? new Date(when).toISOString().slice(0, 10) });
}
/** A sale over what that one was sold for before (`was`): a number he puts right keeps the day it sold. */
export const saleOver = (was, sale) => (was.sold === undefined ? sale : { ...sale, soldOn: was.soldOn });
/** What he thinks one sells for, with its day. Nothing where he empties the box. */
export function sellsFrom(typed, market) {
  if (typed === '') return undefined;
  const { sold, soldAs, soldOn } = saleOf(typed, market);
  return { div: sold, as: soldAs, asOf: soldOn };
}
/** The same the other way round, for its box: the number he typed, and which it's `in`. */
export const saleShown = ({ sold, soldAs } = {}) => (soldAs ? { sold: amountOf(soldAs).n, soldIn: 'chaos' } : { sold, soldIn: 'div' });
export const basePrice = (typed) => { const amount = amountFrom(typed, 'What a white base costs'); if (amount.n < LEAST_PRICE) throw new Error('A white base has to cost more than 0.'); return written(amount); };

/** What every cost is shown in, so a price of his own for one would change them all. */
export const COUNTED = ['Chaos Orb', 'Divine Orb'];
/** A price he typed, `[name, price]`: in either for a base and in chaos for anything else, and nothing for one he emptied. `names` are the currencies there are. */
export function typedPrice(name, price, names) {
  if (name === 'base') return [name, basePrice(price)];
  if (![...names?.values() ?? []].includes(name)) throw new Error(`I don't know what ${String(name).slice(0, 50)} is.`);
  if (price === '') return [name, undefined];
  if (COUNTED.includes(name)) throw new Error(`Everything else is counted in ${name}s, so that one goes by the market.`);
  const chaos = numberFrom(price, `The price of ${name}`);
  if (chaos < LEAST_PRICE) throw new Error(`The price of ${name} has to be more than 0.`);
  return [name, `${chaos}c`];
}

/** What he's said about a paste so far, with one more thing: what a line is, which level the item is, or that a `lower` tier will do on it. */
export function moreChoices(asks, choices, { line, option, level, lower }) {
  if (!asks) throw new Error('There was nothing to choose.');
  if (lower) return { ...choices, lower: true };
  return level === undefined ? withChoice(choices, asks.lines.find((l) => l.key === line)?.options[option]?.choose ?? {}) : { ...choices, level: numberFrom(level, 'The item level', 1) };
}

export const today = () => new Date().toISOString().slice(0, 10);
/** His own prices with what he just `typed`, where an empty one is taken away. `since` has the day of each, and `asOf` is the oldest of those. */
export function repriced({ prices: { asOf, ...before }, since = {} }, typed) {
  const left = Object.entries({ ...before, ...typed }).filter(([, price]) => price);
  const days = left.map(([name]) => [name, name in typed ? today() : since[name] ?? asOf]);
  return { prices: { ...Object.fromEntries(left), asOf: days.map(([, day]) => day).sort()[0] ?? today() }, since: Object.fromEntries(days) };
}
