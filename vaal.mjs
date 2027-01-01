// What a Vaal Orb could do to a finished item: how often it keeps everything he wants on it, and what goes how often. It's one last step, so no plan
// has it. The rerolls are the engine's own Chaos Orb, one after another, every way they can go.
//   node vaal.mjs item.txt                                      everything on it counts as wanted
//   node vaal.mjs item.txt --want "Movement Speed" --want Life   only what he names does
//   node vaal.mjs item.txt --worth "40 div" --good "70 div"      whether it pays: what it sells for now, and with the good outcome
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import * as E from './engine/engine.mjs';
import { howOften, list, moneyAt, percent, plain } from './answer.mjs';
import { lastLeague } from './craft.mjs';
import { leagueNews } from './firstdays.mjs';
import { fetchPosts, patchCheck } from './patch.mjs';
import { loadPrices, mergePrices, nameListings, priceAt, pricesTyped, sheetMoved, toEx, withMyPrices } from './prices.mjs';
import { isCorrupted, readItem } from './read.mjs';
import { isOff, readMechanics, readRules } from './rules.mjs';
import { gameData } from './solve.mjs';

const [ORB, LISTING] = ['Vaal Orb', 'vaal']; // its name, and what prices.mjs files it by
const ARMOUR = ['Body_Armours', 'Boots', 'Gloves', 'Helmets', 'Targes', 'Crest_Shields', 'Tower_Shields', 'Bucklers', 'Foci'];
const MARTIAL = ['Bows', 'Crossbows', 'Daggers', 'OneHand_Maces', 'TwoHand_Maces', 'OneHand_Swords', 'TwoHand_Swords', 'Quarterstaves', 'Spears', 'Talismans'];
/**
 * What it can do past the limit, by kind of item. `good` is what that can be worth something for, `one` is a jewel's: an affix more, or one less. `unknown` is why
 * nobody can say, `does` what's known of it all the same, and `win` what there is to win.
 */
export function pastOn(category) {
  if ([...ARMOUR, ...MARTIAL].includes(category)) return { says: 'One more rune socket', good: 'a socket more', short: '+1 socket' };
  if (['Wands', 'Staves'].includes(category)) return { says: 'Quality, up to 23%', good: '23% quality', short: '23% quality' };
  if (category === 'Jewels') return { says: 'An affix added, or one taken off', one: true };
  const says = 'Something past the limit';
  if (['Rings', 'Amulets', 'Belts'].includes(category)) return { says, unknown: "gear gets a rune socket there, and this can't have one", does: "Nothing more happens, or one of the other three does. Which isn't known", win: 'All there is to win is the enchantment, and how often each comes up isn\'t known' };
  return { says, unknown: 'no source says what this kind of item gets there', does: "It's counted as taking nothing off, or as one of the other three", win: "What there is to win there isn't known" };
}

// ---- Reading the item
const wordsOf = (line) => line.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const whole = (line) => line.toLowerCase().replace(/\s+/g, ' ').trim();
/** Which of its affixes these words of his mean: the one with exactly that line, numbers and all, or else every one that has a line with those words. */
function meant(typed, rows) {
  const same = rows.filter((r) => r.lines.some((l) => whole(l) === whole(typed)));
  if (same.length) return same;
  const words = wordsOf(typed);
  const mine = words ? rows.filter((r) => r.lines.some((l) => wordsOf(l).includes(words))) : [];
  if (!mine.length) throw new Error(`"${typed}" isn't on it. Give words from one of its lines: ${rows.map((r) => r.lines.join(' / ')).join('; ')}.`);
  return mine;
}

/** The finished item as he pasted it, or an Error that says why a Vaal Orb can't be worked out on it. */
export function readWhole(text, data, choices) {
  if (!/^Rarity:/mi.test(text)) throw new Error("That isn't an item copied from the game. Hover it and press Ctrl+Alt+C.");
  if (!/^Rarity: Rare\s*$/mi.test(text)) throw new Error(`I only know what a ${ORB} does to rare gear and jewels.`);
  if (isCorrupted(text)) throw new Error(`It's Corrupted already, and a ${ORB} doesn't work on that.`);
  if (/^Sanctified\s*$/m.test(text)) throw new Error(`It's Sanctified, and I don't know if a ${ORB} works on that.`);
  const item = readItem(text, data, choices);
  const { prefixes, suffixes, dropped } = E.itemModsFrom(item);
  if (dropped || prefixes.length + suffixes.length !== item.rows.length) throw new Error("I can't read every affix on it. Copy it with Ctrl+Alt+C.");
  const twice = item.rows.find((r, i) => item.rows.findIndex((x) => x.modId === r.modId) < i);
  if (twice) throw new Error(`It has "${twice.lines.join(' / ')}" twice or more, and I can't work out a reroll on an item like that.`);
  return { ...item, enchanted: /\(enchant\)\s*$/m.test(text) };
}
/** That item as the engine holds one, with each affix he wants marked (`want` is its place in `rows`). `isWanted` picks those out. */
export function wanting(item, isWanted, data) {
  const { prefixes, suffixes } = E.itemModsFrom(item);
  const rows = item.rows.filter(isWanted);
  const placed = (mods) => mods.map((m) => ({ ...m, tierName: data.mods.get(m.modId).tiers.at(-m.tierDisplay).name, want: rows.findIndex((r) => r.modId === m.modId) }));
  const base = { ...E.withRunes(data.bases.get(item.baseId), item.runes), limits: item.limits }; // a Contempt's room for a third counts
  return { name: item.baseName, category: base.category, limits: item.limits, enchanted: item.enchanted, rows, all: item.rows, state: { base, level: item.level, rarity: 'rare', prefixes: placed(prefixes), suffixes: placed(suffixes) } };
}
/** The same for the command. `typed` are his --want. */
export function readFinished(text, typed, data) {
  const item = readWhole(text, data);
  const wanted = new Set(typed.flatMap((t) => meant(t, item.rows)));
  return wanting(item, (r) => !typed.length || wanted.has(r), data);
}

// ---- The odds
const modsOn = ({ prefixes, suffixes }) => [...prefixes, ...suffixes];
const without = (state, m) => ({ ...state, prefixes: state.prefixes.filter((x) => x !== m), suffixes: state.suffixes.filter((x) => x !== m) });
const withMod = (state, m, type) => { const side = type === 'prefix' ? 'prefixes' : 'suffixes'; return { ...state, [side]: [...state[side], m] }; };
/** What tells two items apart here: which affixes they have, and which of those are still as good as he had them. */
const keyOf = (state) => modsOn(state).map((m) => `${m.modId}${m.want < 0 ? '' : `=${m.want}`}`).sort().join();
const keeps = (state) => modsOn(state).filter((m) => m.want >= 0).map((m) => m.want).sort().join();
const add = (into, key, value, p) => { const at = into.get(key); if (at) at.p += p; else into.set(key, { value, p }); };

/** What can land on this item in place of what went: `[affix, how often]`. One he had counts as wanted again from the tier it had. `only` leaves out all but those. */
function lands(data, state, had, only) {
  const { normal } = state.base.pools;
  const ids = only ? had.map((h) => h.modId) : [...normal.prefixes, ...normal.suffixes];
  return ids.flatMap((modId) => {
    const p = E.exaltProbability(data, state, modId);
    const his = p > 0 && had.find((h) => h.modId === modId);
    const good = his ? E.exaltProbability(data, state, modId, { minTierIndex: data.mods.get(modId).tiers.length - his.tierDisplay }) : 0;
    return [[{ modId, tierName: his?.tierName, want: his ? his.want : -1 }, good], [{ modId, want: -1 }, p - good]].filter(([, q]) => q > 1e-15);
  });
}

/** One Chaos Orb on each of these items. `last` is for the last one, where only what he wants still matters. */
function rerolled(data, states, had, last) {
  const next = new Map();
  for (const { value: state, p } of states.values()) {
    for (const m of modsOn(state)) {
      const taken = p * E.chaosRemovalProbability(data, state, m.modId);
      if (!taken) continue;
      const left = without(state, m);
      const back = lands(data, left, had, last);
      for (const [mod, q] of back) { const to = withMod(left, mod, data.mods.get(mod.modId).type); add(next, last ? keeps(to) : keyOf(to), to, taken * q); }
      if (last) add(next, keeps(left), left, taken * (1 - back.reduce((sum, [, q]) => sum + q, 0)));
    }
  }
  if (!next.size) return states; // all of it is fractured
  return next;
}

/** After each number of rerolls up to `most`: how often everything he wants is still there (`all`), and how often each of it is gone (`gone`). */
export function rerolls({ state, rows }, most, data) {
  const had = modsOn(state).filter((m) => m.want >= 0 && !m.fractured);
  const told = (states) => {
    const ends = [...states.values()].map(({ value, p }) => [new Set(modsOn(value).filter((m) => m.want >= 0).map((m) => m.want)), p]);
    const often = (test) => ends.reduce((sum, [on, p]) => sum + (test(on) ? p : 0), 0);
    return { all: often((on) => on.size === rows.length), gone: rows.map((_, i) => often((on) => !on.has(i))) };
  };
  const all = [];
  for (let [n, states] = [1, new Map([['', { value: state, p: 1 }]])]; n <= most; n++) {
    all.push(told(rerolled(data, states, had, true)));
    if (n < most) states = rerolled(data, states, had, false);
  }
  return all;
}

/** How often each affix he wants is the one a jewel loses, if it loses one. */
const removed = ({ state, rows }, data) => rows.map((r) => E.chaosRemovalProbability(data, state, r.modId));
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;

/**
 * The whole of it. `safe` is how often nothing he wants goes: the least it can be, and `most` where what the last outcome does isn't known. `goes` is how often
 * each goes, `[least, most]`. `unhurt` is `safe` without the last outcome. `tries` are the rerolls to count with. Where nobody knows what the last one does, it
 * does nothing at best, and at worst the other three share its quarter: a socket or some quality takes nothing off either.
 */
export function outcomes(item, rules, data, tries = rerolls(item, rules.vaalMostRerolls, data)) {
  const [plainly, enchants, rerolling, beyond] = [rules.vaalNothing, rules.vaalEnchants, rules.vaalRerolls, rules.vaalPast].map((x) => x / 100);
  const past = pastOn(item.category);
  const takes = item.rows.map((_, i) => (past.one ? removed(item, data)[i] : 0)); // at worst
  const lost = Math.min(1, takes.reduce((sum, p) => sum + p, 0));
  const unhurt = plainly + enchants + rerolling * mean(tries.map((t) => t.all));
  return {
    past, tries, lost, beyond, unhurt, safe: past.unknown ? unhurt / (1 - beyond) : unhurt + beyond * (1 - lost), most: unhurt + beyond,
    goes: item.rows.map((_, i) => { const reroll = rerolling * mean(tries.map((t) => t.gone[i])); return { least: reroll, most: past.unknown ? reroll / (1 - beyond) : reroll + beyond * takes[i] }; }),
  };
}

/** The whole of it, and what it would be if it always rerolled `one`, or the `most` it can. */
export function worked(item, rules, data) {
  const got = outcomes(item, rules, data);
  const [one, most] = [got.tries.at(0), got.tries.at(-1)].map((only) => outcomes(item, rules, data, [only]));
  return { got, one, most };
}

/** What the good outcome has to sell for before it pays, all in one unit: `worth` is the item now, and one that lost something counts as nothing. */
export const breakEven = ({ unhurt, beyond }, worth, orb) => (worth + orb - unhurt * worth) / beyond;

/** What he gets on average, and from what price it pays. */
const worthOf = (got, { worth, good, orb }) => ({ from: breakEven(got, worth, orb), ends: got.unhurt * worth + got.beyond * good - orb });
/**
 * Whether it pays, in one unit. `from` is the price it pays from, and `always` that with always one reroll and always the most. With a `good` price also what he has
 * left on average (`ends`, and `least` for a jewel that always loses one), and the `verdict`: "close" where how many it rerolls decides it, "maybe" for a jewel.
 */
export function paysOf({ got, one, most }, { worth, good, orb }) {
  const [us, low, high] = [got, one, most].map((g) => worthOf(g, { worth, orb, good: good ?? 0 }));
  const from = { from: us.from, always: percent(one.unhurt) === percent(most.unhurt) ? undefined : [low.from, high.from] };
  if (good === undefined) return from;
  const pays = [low, us, high].map((x) => x.ends > worth);
  return { ...from, ends: us.ends, least: got.past.one ? got.safe * worth - orb : us.ends, verdict: !pays.some(Boolean) ? 'no' : got.past.one ? 'maybe' : pays.every(Boolean) ? 'yes' : 'close' };
}
/** What kinds of affix are on it that nobody says a Vaal Orb can take: "desecrated or crafted". */
export const unsaid = (item) => ['desecrated', 'crafted'].filter((k) => item.all.some((r) => r[k] && !r.fractured)).join(' or ');

// ---- The answer
export const NEVER = 1e-9; // odds under this are the computer's rounding
const nameOf = (r) => r.lines.join(' / ');
const often = (p) => (p < NEVER ? 'never' : howOften(p));
export const between = (low, high) => (percent(low) === percent(high) ? often(low) : `${percent(low)} to ${percent(high)} of the time`);
const KEEPS = 'you keep everything';

/** The four things it can do, each with how often and what's left of what he wants. */
function fourLines({ tries, past, lost }, rules, enchanted) {
  const last = past.unknown ? `${past.unknown}. ${past.does}` : past.one ? `${KEEPS} if one's added, and ${often(1 - lost)} if one's taken off. Which it does how often isn't known` : KEEPS;
  const left = tries.every((t) => t.all > 1 - NEVER) ? KEEPS : `${KEEPS} ${tries.map((t, i) => `${i && t.all >= NEVER ? percent(t.all) : often(t.all)} with ${i + 1}`).join(', ')}. One that comes back at the tier it had, or better, counts as kept`;
  return [
    `- **Nothing more**, ${rules.vaalNothing}%: ${KEEPS}.`,
    `- **A corrupted enchantment**, ${rules.vaalEnchants}%: ${KEEPS}. Which one, and how often each comes up, isn't known.${enchanted ? " Nor is whether it replaces the enchantment that's on it." : ''}`,
    `- **1 to ${tries.length} affixes rerolled**, ${rules.vaalRerolls}%: ${left}.`,
    `- **${past.says}**, ${rules.vaalPast}%: ${last}.`,
  ];
}

const goesLine = (r, { least, most }) => `- **${nameOf(r)}**: ${r.fractured ? "never, it's fractured" : between(least, most)}.`;

const VERDICTS = { no: "It doesn't pay", maybe: 'It pays only if it adds one often enough', yes: 'It pays', close: "It's too close to call" };
/** Whether it pays, or what he'd have to say for that. */
function worthLines({ got, one, most, prices, money }) {
  const { past, tries } = got;
  const { worth, good } = prices;
  if (past.unknown) return worth === undefined ? [] : [`**I can't say whether it pays:** ${past.win[0].toLowerCase()}${past.win.slice(1)}.`];
  const what = past.one ? 'one with an affix more' : `one with ${past.good}`;
  if (worth === undefined) return [`**Does it pay?** Tell me what it sells for now, and ${what}: --worth "40 div" --good "70 div".`];
  const pays = paysOf({ got, one, most }, prices);
  const from = `It pays if ${what} sells for over ${money(pays.from)}.`;
  const moves = pays.always ? ` Always 1 reroll makes that ${money(pays.always[0])}, always ${tries.length} ${money(pays.always[1])}.` : '';
  const counts = "One that lost something counts as worth nothing, and one that's only Corrupted as what it's worth now.";
  const never = past.one ? " That's if it always adds one. If it always takes one off, it never pays." : '';
  if (good === undefined) return [`**${from}**${moves}${never} ${counts}`];
  return [`**${VERDICTS[pays.verdict]}: ${past.one ? `${money(pays.least)} to ${money(pays.ends)}` : money(pays.ends)} on average, against ${money(worth)} now.** ${from}${moves}${never} ${counts}`];
}

/** What the first line leans on most, and how far it moves. */
function weakest({ got, one, most }) {
  const { past, tries } = got;
  const each = (g) => (percent(g.safe) === percent(g.most) ? percent(g.safe) : `${percent(g.safe)} to ${percent(g.most)}`);
  const rerolling = `I take 1, 2 and ${tries.length} as equally likely, which is a guess: always 1 makes it ${each(one)}, and always ${tries.length} ${each(most)}`;
  if (percent(got.safe) === percent(got.most)) return `**Weakest number:** how many it rerolls. ${rerolling}.`;
  return `**Weakest number:** what the last of those does. The first line runs from ${past.one ? 'it always taking one off to always adding one' : 'the other three coming up instead to it taking nothing off'}. Then how many it rerolls. ${rerolling}.`;
}

export function answer({ item, got, one, most, rules, rechecks, prices, money, stamp, warnings, enchanted }) {
  const { past } = got;
  const kinds = unsaid(item);
  const locked = item.rows.every((r) => r.fractured);
  return [
    ...warnings.map((w) => `**${w}**`),
    locked ? `**A ${ORB} takes nothing you want off it: ${item.rows.length > 1 ? "it's all" : "that's"} fractured.**` : `**A ${ORB} takes nothing you want off it ${between(got.safe, got.most)}.**`, stamp,
    `This ${item.name}: item level ${item.state.level}. ${item.rows.length === item.all.length ? 'Everything on it counts as wanted. Add --want "Life" to name only what matters.' : `Wanted: ${list(item.rows.map(nameOf))}.`}`,
    '', 'It does one of these:', ...fourLines(got, rules, enchanted), '',
    ...(locked ? [] : [`How often each goes, ${past.one ? 'by a reroll alone, and if the last of those takes one off too' : 'always by a reroll'}:`, ...item.rows.map((r, i) => goesLine(r, got.goes[i])), '']),
    ...worthLines({ got, one, most, prices, money }),
    !locked && weakest({ got, one, most }),
    !locked && kinds !== '' && `I take a ${kinds} affix to go like any other. Nobody says so, and it's my guess.`,
    "The 25% each and the affixes' odds are what players worked out, not the game's own numbers.",
    ...rechecks.map((r) => `**Unproven:** rule ${r.id}. To test it: ${r.cheapest_test}.`),
    'It works once. A Corrupted item takes no more crafting, so finish everything else first.',
  ].filter((l) => typeof l === 'string').join('\n');
}

/** What's known of the orb in that league: its odds, what's waiting to be tested, and whether a patch `changed` it. An Error if it isn't in the game. */
export function vaalRules(league, mechanics = readMechanics(), rulebook = readRules(mechanics)) {
  const mechanic = mechanics.find((m) => m.items.includes(ORB));
  if (isOff(mechanic, league)) throw new Error(`mechanics.txt has ${mechanic.name.toLowerCase()} as "${mechanic.status}" in ${league}, so I won't work it out.`);
  return {
    rules: rulebook.finishing, rechecks: rulebook.rules.filter((r) => r.status.startsWith('recheck') && r.trigger.includes(ORB)),
    changed: mechanic.status === 'changed' ? [`${mechanic.name} changed in a patch and hasn't been rechecked yet (see mechanics.txt).`] : [],
  };
}
export const orbPrice = (sheet) => priceAt(sheet, LISTING);

/** The answer for what he pasted. `opt` is what he typed. The check passes its own `done`, `league` and `leagues`. */
export async function vaalFor({ text, opt, prices, posts, done, league = lastLeague(), leagues = [], mechanics = readMechanics(), rulebook = readRules(mechanics), at = Date.now() }) {
  const data = gameData();
  const { rules, rechecks, changed } = vaalRules(prices.sheet.league, mechanics, rulebook);
  if (opt.good !== undefined && opt.worth === undefined) throw new Error('And what does it sell for as it is? Add --worth "40 div".');
  const item = readFinished(text.replace(/^\uFEFF/, '').replace(/\r/g, ''), opt.want ?? [], data);
  const { got, one, most } = worked(item, rules, data);
  const currency = JSON.parse(readFileSync(join(import.meta.dirname, 'engine', 'currency.json'), 'utf8'));
  const { names } = nameListings(prices.sheet, data, currency);
  const market = mergePrices(prices, names, currency, at);
  const sheet = withMyPrices(market.sheet, pricesTyped(opt.price, ORB), names);
  const inEx = (price) => (price === undefined ? undefined : toEx(price, sheet));
  const orb = orbPrice(sheet);
  if (orb === undefined && opt.worth !== undefined) throw new Error(`What does a ${ORB} cost? Neither price source has one right now. Add --price "${ORB}=1c".`);
  const patch = await patchCheck(posts, { mechanics, rules: rulebook.rules }, done);
  return answer({
    item, got, one, most, rules, rechecks, enchanted: item.enchanted, money: moneyAt(sheet), prices: { worth: inEx(opt.worth), good: inEx(opt.good), orb },
    stamp: `[${market.league}, softcore trade · ${patch.label} · ${market.label}]`,
    warnings: [patch.warning, opt.worth !== undefined && market.stale, ...sheetMoved(prices.sheet, prices.sheet, league, []), ...leagueNews(prices.leagues ?? [], leagues, market.league, at), ...changed].filter(Boolean),
  });
}

async function main() {
  const { values: opt, positionals: [file, ...more] } = parseArgs({ allowPositionals: true, options: { want: { type: 'string', multiple: true }, worth: { type: 'string' }, good: { type: 'string' }, price: { type: 'string', multiple: true } } });
  if (!file || more.length) throw new Error('Usage: node vaal.mjs <item.txt> [--want "Movement Speed"] [--worth "40 div"] [--good "70 div"]');
  const own = (name) => JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8'));
  const [text, posts] = [readFileSync(file, 'utf8'), fetchPosts()];
  const got = await vaalFor({ text, opt, posts, prices: await loadPrices(own('engine/currency.json')), leagues: own('leagues.json') });
  process.stdout.write(`${process.stdout.isTTY ? plain(got) : got}\n`, () => process.exit());
}

if (import.meta.main) await main().catch((e) => { console.error(e.constructor === Error || e.code?.startsWith('ERR_PARSE_ARGS') ? e.message : e); process.exitCode = 1; });
