// The Vaal Orb page: the finished item he pasted there, which of its affixes count, his two prices, and what the page draws of it. What it could do to the
// item and whether it pays come from vaal.mjs.
import { isDeepStrictEqual } from 'node:util';
import { digits, percent } from './answer.mjs';
import { isCorrupted } from './read.mjs';
import { amountFrom, amountOf, divOf, inShort, isPlain, isText, LEAST_PRICE, moreChoices, numberFrom, readAs, written } from './typed.mjs';
import { between, NEVER, orbPrice, paysOf, readWhole, unsaid, vaalRules, wanting, worked } from './vaal.mjs';
import { chanceOf, isWanted, missingFrom, moneyIn } from './views.mjs';

const BOXES = ['worth', 'good', 'orb'];
const share = (p) => (p < NEVER ? '0%' : chanceOf(p));
const range = (low, high) => (percent(low) === percent(high) ? share(low) : `${share(low)} to ${share(high)}`);
const capital = (text) => text[0].toUpperCase() + text.slice(1);

export class VaalPage {
  #on = {};
  /** `data` is the game's, `league` gives the one the prices are for, and `changed` is called whenever there's something new to draw. The check passes its own `rules`. */
  constructor({ data, league, changed, rules = vaalRules }) { Object.assign(this, { data, league, changed, rules }); }
  #set(part) { this.#on = { ...this.#on, ...part }; this.changed(); }

  /**
   * Opens it from one of the pages that can say an item is finished, with what he pasted there if he did (`paste`), for the `craft` it's an item of. `key` tells
   * that craft from the next. What he pasted and typed here is still there, unless that page has another item on it by now. `market` has the prices of its plan,
   * for when there are no others.
   */
  open({ page, key, paste, craft, market }) {
    const { item, counts, asks, orb, key: last, text, choices } = this.#on;
    const isStill = key === last && (!paste || isDeepStrictEqual([text, choices], [paste.text, paste.choices ?? {}]));
    if (isStill && item) { this.#count(item, counts); return; }
    if (isStill && asks) { this.changed(); return; }
    this.#on = { page, key, craft, market, orb };
    if (paste) this.read(paste.text, paste.choices); else this.changed();
  }

  /** Any finished item. If it's the craft's, with everything that wanted, only that counts. Otherwise everything on it does. */
  read(text, choices = {}) {
    if (!isText(text)) throw new Error("That isn't an item copied from the game.");
    const { page, key, craft, market, orb, item: before, asks: waiting } = this.#on;
    const now = { page, key, craft, market, orb, text, choices }; // another item, so no price of the last one
    if (isCorrupted(text)) { this.#on = { ...now, isCorrupted: true }; this.changed(); return; }
    const { value: item, asks, error } = readAs(() => readWhole(text, this.data, choices));
    if (error && (before || waiting)) throw new Error(error); // what he had is still there
    if (!item) { this.#on = { ...now, asks, error }; this.changed(); return; }
    const isHis = craft && item.baseId === craft.baseId && !missingFrom(item, craft, this.data).length;
    this.#on = now;
    this.#count(item, item.rows.map((r) => !isHis || isWanted(r, craft, this.data)));
  }
  /** What he said a line is, or its level, and the reading again with that. */
  choose(said) {
    const { text, choices, asks } = this.#on;
    this.read(text, moreChoices(asks, choices, said));
  }

  /** The odds, with only those affixes counting. They take under half a second at worst, so there's nothing to wait for. */
  #count(item, counts) {
    try {
      const known = this.rules(this.league());
      const wanted = wanting(item, (r) => counts[item.rows.indexOf(r)], this.data);
      this.#set({ item, counts, wanted, known, odds: worked(wanted, known.rules, this.data), error: undefined });
    } catch (e) { if (!isPlain(e)) throw e; this.#set({ error: inShort(e.message) }); }
  }
  /** Has that affix count, or not. */
  toggle(at) {
    const { item, counts } = this.#on;
    const i = Number(at);
    if (!counts || !(i in counts)) throw new Error("I don't know that affix.");
    const next = counts.map((c, k) => (k === i ? !c : c));
    if (!next.some(Boolean)) throw new Error('At least one affix has to count.');
    this.#count(item, next);
  }
  /** One of the prices: in div or as "130c", or a number of chaos for the orb. An empty one is taken away. */
  price(name, typed) {
    if (!BOXES.includes(name)) throw new Error("I don't know that price.");
    const amount = typed === '' ? undefined : name === 'orb' ? { n: numberFrom(typed, 'A price') } : amountFrom(typed, 'A price');
    if (amount?.n < LEAST_PRICE) throw new Error('A price has to be more than 0.');
    this.#set({ [name]: amount && (name === 'orb' ? amount.n : written(amount)) });
  }

  /** What the page draws, at the prices there are now. */
  shown(newest) {
    const { market: its, page, item, asks, error, isCorrupted: isDone, counts, wanted, odds, known, ...prices } = this.#on;
    const on = { page, asks, error, isCorrupted: isDone };
    if (!odds) return on;
    return {
      ...on, item: itemShown(item, counts, odds.got), keeps: { says: range(odds.got.safe, odds.got.most), tip: keepsTip(odds.got) },
      marks: marksOf({ wanted, odds, known }), lines: linesOf(odds.got, known.rules, item.enchanted), ...pricesShown(odds, prices, newest ?? its),
    };
  }
}

/** The item, each affix with how often it goes. */
function itemShown(item, counts, { goes }) {
  const about = (r, i) => {
    const click = item.rows.length > 1 ? `\nClick if it ${counts[i] ? "doesn't matter" : 'counts'}.` : '';
    if (!counts[i]) return `Doesn't count.${click}`;
    const { least, most } = goes[counts.slice(0, i).filter(Boolean).length];
    return `${r.fractured ? "Fractured, so it can't go." : `Goes ${between(least, most)}.\nBack at its tier or better counts as kept.`}${click}`;
  };
  const rows = item.rows.map((r, i) => ({ side: r.side, kind: counts[i] ? 'got' : 'junk', text: r.lines.join(' / '), tip: about(r, i), fractured: Boolean(r.fractured), safe: counts[i] && Boolean(r.fractured), counts: counts[i], name: String(i) }));
  return { name: item.itsName ?? item.baseName, base: item.baseName, rarity: item.rarity, about: `Item level ${item.level}`, rows: ['prefix', 'suffix'].map((side) => rows.filter((r) => r.side === side)) };
}

function keepsTip({ past, safe, most }) {
  const what = 'How often everything with a tick is still on it, as good or better.';
  if (past.one) return `${what}\n${share(safe)} if a jewel always loses an affix, ${share(most)} if it always gets one more.`;
  return past.unknown ? `${what}\n${share(most)} if "Not known" takes nothing off, ${share(safe)} if it's one of the other three instead.` : what;
}

/** The four things it can do, with what's left of what counts. */
function linesOf({ past, tries, lost }, rules, enchanted) {
  const all = tries.reduce((sum, t) => sum + t.all, 0) / tries.length;
  const isSafe = all > 0.99999;
  const rerolls = { chance: rules.vaalRerolls, text: `1 to ${tries.length} affixes rerolled`, keeps: `keeps all ${share(all)}`, good: isSafe, tip: isSafe ? 'Nothing that counts can be rerolled.' : `Keeps all:\n${tries.map((t, i) => `${share(t.all)} with ${i + 1}`).join('\n')}` };
  const last = past.unknown ? { text: 'Not known', tip: `${capital(past.unknown)}.\n${past.does}.\n${past.win}, so no price says whether it pays.` }
    : past.one ? { text: '+1 affix or −1 affix', tip: `Which it does how often isn't known.\nOne taken off: keeps all ${share(1 - lost)}.` } : { text: past.short, good: true, tip: 'Keeps all.' };
  return [
    { chance: rules.vaalNothing, text: 'Nothing changes', good: true, tip: 'Keeps all. It only gets Corrupted.' },
    { chance: rules.vaalEnchants, text: 'Corrupted enchantment', good: true, tip: `Keeps all.\nWhich one, and how often each comes up, isn't known.${enchanted ? "\nNor is whether it replaces the one that's on it." : ''}` },
    { chance: rules.vaalPast, ...last }, rerolls,
  ].map((l) => ({ ...l, chance: `${l.chance}%` }));
}

/** What the numbers lean on that nobody has proved, for the amber mark. */
function marksOf({ wanted, odds: { got, one, most }, known: { rechecks, changed } }) {
  const isLocked = wanted.rows.every((r) => r.fractured);
  const kinds = unsaid(wanted);
  const n = got.tries.length;
  return [
    ...changed,
    !isLocked && `1, 2 or ${n} rerolls count as equally likely. That's a guess.\nAlways 1: keeps all ${range(one.safe, one.most)}.\nAlways ${n}: ${range(most.safe, most.most)}.`,
    !isLocked && kinds && `A ${kinds} affix goes like any other here. That's a guess too.`,
    'The 25% each is what players worked out, not the game\'s own number.',
    ...rechecks.map((r) => `Not proven yet: ${r.id}.\nTo test it: ${r.cheapest_test}.`),
  ].filter(Boolean);
}

/** The price boxes, and what they come to. Where nobody knows what there is to win there are none, because no price could say. */
function pricesShown(odds, { worth: now, good: then, orb: typed }, market) {
  const { past, tries } = odds.got;
  if (!market) return { noPrices: true };
  const { divine: div, chaos } = market.sheet.prices;
  const listed = orbPrice(market.sheet);
  const orb = listed ?? (typed && typed * chaos);
  const on = { orb: orb && { ...moneyIn({ div, chaos }).inChaos(orb), sign: '−' }, needsOrb: listed === undefined, typed };
  if (past.unknown) return { ...on, noPrices: true };
  const [worth, good] = [now, then].map((price) => price && divOf(amountOf(price), market));
  const [{ n: his, unit: worthIn }, { n: wants, unit: goodIn }] = [now, then].map(amountOf);
  const boxes = { ...on, worth: his, worthIn, good: wants, goodIn, goodName: past.one ? 'With +1 affix' : `With ${past.short}`, isLess: good !== undefined && worth !== undefined && good <= worth };
  if (orb === undefined || worth === undefined) return boxes;
  const pays = paysOf(odds, { worth, good, orb: orb / div });
  const always = pays.always ? `\nAlways 1 reroll: ${digits(pays.always[0])}. Always ${tries.length}: ${digits(pays.always[1])}.` : '';
  const breaksEven = { over: { n: digits(pays.from), unit: 'div' }, ifOne: Boolean(past.one), tip: `What that one has to sell for before the Vaal pays, on average.${past.one ? "\nThat's if it always adds one. If it always takes one off, it never pays." : ''}${always}` };
  if (good === undefined) return { ...boxes, breaksEven };
  const gain = pays.ends - worth;
  const signed = (n) => `${n < 0 ? '−' : '+'}${digits(Math.abs(n))}`;
  const ends = past.one ? `\n${signed(pays.least - worth)} div if it always takes one off, ${signed(gain)} if it always adds one.` : '';
  return { ...boxes, breaksEven, profit: { n: digits(Math.abs(gain)), unit: 'div', sign: gain < 0 ? '−' : '+', verdict: pays.verdict, atBest: Boolean(past.one), tip: `On average, against selling it as it is. The orb is in it.\nOne that loses something counts as worth nothing.\nOne that's only Corrupted counts as what it sells for now.${ends}${pays.verdict === 'close' ? '\n1 or 3 rerolls decides it, and which is likelier isn\'t known.' : ''}` } };
}
