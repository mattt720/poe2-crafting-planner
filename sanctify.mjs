// What sanctifying a finished item could make of its numbers, how often, and what one good result costs. It never changes which
// modifiers are on an item, so the engine has no part in it: it's one last step, and its few odds are counted here, one by one.
//   node sanctify.mjs item.txt --cost "40 div"                       the best level on it
//   node sanctify.mjs item.txt --cost "40 div" --aim "+6 Spell Skills"  a result he names. Several --aim: all of them on one item
//   node sanctify.mjs item.txt --price "Omen of Sanctification=10c"  a price of his own
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import * as E from './engine/engine.mjs';
import { digits, howOften, list, moneyAt, percent, plain } from './answer.mjs';
import { lastLeague } from './craft.mjs';
import { leagueNews } from './firstdays.mjs';
import { fetchPosts, patchCheck } from './patch.mjs';
import { loadPrices, mergePrices, nameListings, priceAt, pricesTyped, sheetMoved, some, toEx, withMyPrices } from './prices.mjs';
import { readItem } from './read.mjs';
import { isOff, isUnsure, readMechanics, readRules } from './rules.mjs';
import { gameData } from './solve.mjs';
import { roundingLink } from './trade.mjs';

/** What it costs, under the names prices.mjs files them by. */
const LISTINGS = { OmenofSanctification: 'Omen of Sanctification', infuser_catalysing: 'Vaal Catalysing Infuser' };
const ESSENCE = 'Essence of the Breach';
const JEWELLERY = ['Rings', 'Amulets']; // what an Essence of the Breach and a Vaal Catalysing Infuser work on
const FEW = 4; // up to this many results are listed one by one
const NUMBER = /\d+(?:\.\d+)?/g;
/** The numbers in a modifier's text that are its values: a roll, or one it starts with. "per 100 maximum Life" isn't one. */
const VALUE = /#|(?<=^[+-]?)\d+(?:\.\d+)?|(?<=^\d+ to )\d+/gm;
const LEVEL = /\bto Level of\b/;
const wordsOf = (line) => line.toLowerCase().replace(NUMBER, ' ').replace(/[+%]/g, ' ').replace(/\s+/g, ' ').trim();

// ---- Reading the item
/** Its quality, and which modifiers that raises: `tag` is the engine's word for them. On anything but jewellery and jewels it raises none. */
export function qualityOf(text) {
  const [, kind, amount] = /^Quality(?: \((.+) Modifiers\))?: \+(\d+)%/m.exec(text) ?? [];
  const word = kind?.toLowerCase().replace(/s$/, '');
  const tag = word && E.CATALYST_TAGS.find((t) => t.replace(/s$/, '') === (/armour|evasion|energy shield/.test(word) ? 'defence' : word));
  if (word && !tag) throw new Error(`I don't know which modifiers "Quality (${kind} Modifiers)" raises.`);
  return { quality: Number(amount ?? 0), tag, kind };
}

/** A modifier's numbers as rolled: which line each is on, whether it's a value (`counts`), and the most it can roll. `by` is the quality that raises it. */
function numbersOf(row, mod, by) {
  const line = row.lines.join('\n');
  const text = mod.text.split(' or ').find((t) => t.replace(/#|\d+(?:\.\d+)?/g, '').trim() === line.replace(NUMBER, '').trim());
  if (text === undefined) throw new Error(`I can't tell which numbers in "${row.lines.join(' / ')}" are its values.`);
  const values = new Set([...text.matchAll(VALUE)].map((m) => m.index));
  const slots = [...text.matchAll(/#|\d+(?:\.\d+)?/g)].map((m) => ({ roll: m[0] === '#', counts: values.has(m.index) }));
  const { ranges } = mod.tiers.at(-row.tierDisplay);
  return [...line.matchAll(NUMBER)].map(({ 0: n, index }, i) => {
    const range = slots[i].roll ? ranges[slots.slice(0, i).filter((s) => s.roll).length].map(Math.abs) : undefined; // "35% reduced" is held as -35
    const [low, most] = range ? [Math.min(...range), Math.max(...range)] : [Number(n), Number(n)];
    const raised = low === most && Math.floor((most * (100 + by)) / 100) === Number(n); // a set number, shown with its quality in
    if (Number(n) > most && !raised) throw new Error(`"${row.lines.join(' / ')}" is more than it can roll (${most}), so I can't tell what it rolled.`);
    const places = [n, low, most].some((x) => String(x).includes('.')) ? 2 : 0; // the game holds a leech or a regeneration finer than it shows
    return { value: Math.min(Number(n), most), counts: slots[i].counts, most, places, line: line.slice(0, index).split('\n').length - 1 };
  });
}

/** A finished item he pasted: its modifiers with their numbers, its quality, how far catalysts can fill it (`full`), and what on it `refuses` an Essence of the Breach: 'maybe' is something fractured, while that still needs its test. */
export function readFinished(text, data, rules) {
  if (!/^\{ .*Modifier/m.test(text)) throw new Error('Copy it with Ctrl+Alt+C. That shows what each modifier rolled. A plain copy has the quality in its numbers already.');
  if (!/^Rarity: Rare\s*$/m.test(text)) throw new Error('Only a Rare item can be sanctified.');
  if (/^Sanctified\s*$/m.test(text)) throw new Error("It's Sanctified already, and that only works once.");
  if (/^Corrupted\s*$/m.test(text)) throw new Error("It's Corrupted, so no Divine Orb works on it, and that's what sanctifies.");
  if (/increased Effect of (Prefixes|Suffixes)/.test(text)) throw new Error('It has "increased Effect of Prefixes" or Suffixes, and I don\'t know how that and sanctifying add up. So I can\'t do this one.');
  const item = readItem(text, data);
  const { quality, tag, kind } = qualityOf(text);
  const { category } = data.bases.get(item.baseId);
  const mods = item.rows.map((row) => {
    const mod = data.mods.get(row.modId);
    const raised = Boolean(tag) && (mod.tags ?? []).includes(tag);
    return { lines: row.lines, line: row.lines.join(' / '), numbers: numbersOf(row, mod, raised ? quality : 0), fractured: row.fractured, crafted: row.crafted, raised, raisable: E.takesCatalysts(category) && E.CATALYST_TAGS.some((t) => (mod.tags ?? []).includes(t)) };
  });
  const extra = [...text.matchAll(/^\+(\d+)%? to Maximum Quality/gm)].reduce((sum, [, n]) => sum + Number(n), 0);
  const breach = mods.some((m) => /to Maximum Quality/.test(m.line));
  const refuses = breach || !JEWELLERY.includes(category) ? undefined : mods.some((m) => m.crafted) ? 'crafted' : mods.some((m) => m.fractured) && !rules.breachOnFractured ? (rules.breachUnsure ? 'maybe' : 'fractured') : undefined;
  return { name: item.baseName, category, level: item.level, quality, kind, mods, full: Math.min(rules.qualityCap, rules.qualityUsual + extra), breach, refuses, uncounted: [...new Set(item.skipped.map((s) => s.kind))] };
}

// ---- The odds
const scaled = (value, by, places, round) => round((Math.round(value * 10 ** places) * by) / 100) / 10 ** places;
const nearest = (x) => Math.floor(x + 0.5);
/** The same rules, but rounding the other way. */
const other = (rules) => ({ ...rules, sanctifyRoundsUp: !rules.sanctifyRoundsUp });

/** What a modifier shows after sanctifying, at this quality: [its numbers, how often], lowest first. The order is the game's: the roll, rounded, then the quality, rounded down. */
export function results(mod, quality, rules) {
  const shown = (by) => mod.numbers.map((n) => (n.counts ? scaled(scaled(n.value, by, n.places, rules.sanctifyRoundsUp ? Math.ceil : nearest), mod.raised ? 100 + quality : 100, n.places, Math.floor) : n.value));
  const all = mod.fractured ? [shown(100)] : Array.from({ length: rules.sanctifyTo - rules.sanctifyFrom + 1 }, (_, i) => shown(rules.sanctifyFrom + i));
  return [...Map.groupBy(all, String)].map(([, same]) => [same[0], same.length / all.length]);
}
/** What it shows now. */
export const now = (mod, quality) => results({ ...mod, fractured: true }, quality, {})[0][0];
/** The number on a line that counts: the biggest, for "Adds 1 to 65". */
const mainOn = (mod, line) => mod.numbers.map((n, i) => [n, i]).filter(([n]) => n.counts && n.line === line).sort(([a], [b]) => b.value - a.value)[0]?.[1];
const levelOn = (mod) => { const line = mod.lines.findIndex((l) => LEVEL.test(l)); return line < 0 ? undefined : mainOn(mod, line); };
const bestOf = (mod, at, quality, rules) => Math.max(...results(mod, quality, rules).map(([v]) => v[at]));

/** How often one item comes out with every goal met: `at` is which number of `mod`, `least` what it has to show. One modifier's numbers all move together. */
export function chanceOf(goals, quality, rules) {
  return [...Map.groupBy(goals, (g) => g.mod)].reduce((p, [mod, own]) => p * results(mod, quality, rules).filter(([v]) => own.every(({ at, least }) => v[at] >= least)).reduce((sum, [, q]) => sum + q, 0), 1);
}

/** Infusers from `from` past the maximum to `to`, stopping when it corrupts: how often that works, and how many it uses either way. */
export function infusing(from, to, rules) {
  if (from >= to) return { works: 1, uses: 0 };
  const [one, two] = [1, 2].map((n) => infusing(Math.min(from + n, rules.infuserPast), to, rules));
  const [safe, twos] = [1 - (from * rules.infuserCorrupts) / 100, rules.infuserTwos / 100];
  return { works: safe * ((1 - twos) * one.works + twos * two.works), uses: 1 + safe * ((1 - twos) * one.uses + twos * two.uses) };
}

/** A goal he typed, like "+6 Spell Skills". Two modifiers with the same line: he means the bigger. */
function goalOf(text, item) {
  const [number, ...more] = text.match(NUMBER) ?? [];
  if (more.length) throw new Error(`"${text}" has more than one number. Give the one you care about, like "70 Lightning damage": on a line with two, I go by the bigger.`);
  const words = wordsOf(text);
  const lines = item.mods.flatMap((mod) => mod.lines.map((line, i) => ({ mod, words: wordsOf(line), at: mainOn(mod, i) }))).filter((l) => l.at !== undefined && words && l.words.includes(words));
  const exact = lines.filter((l) => l.words === words);
  const fits = exact.length ? exact : lines;
  if (!number || !fits.length || new Set(fits.map((f) => f.words)).size > 1) throw new Error(`"${text}" has to be a number and words from one line of the item, like "+6 Spell Skills". Its lines are: ${item.mods.flatMap((m) => m.lines).join('; ')}.`);
  const { mod, at } = fits.sort((a, b) => b.mod.numbers[b.at].value - a.mod.numbers[a.at].value)[0];
  return { mod, at, least: Number(number) };
}
/** What he's after: what he named, or the best the biggest level on it can do. If that's nothing the way we take it to round, then the best it can do the other way. */
export function goalsOf(item, typed, rules) {
  if (typed.length) return [...Map.groupBy(typed.map((text) => goalOf(text, item)), (g) => g.mod.numbers[g.at]).values()].map((same) => same.reduce((a, b) => (b.least > a.least ? b : a)));
  const [top] = item.mods.filter((m) => !m.fractured && levelOn(m) !== undefined).map((mod) => ({ mod, at: levelOn(mod) })).sort((a, b) => b.mod.numbers[b.at].value - a.mod.numbers[a.at].value);
  if (!top) return [];
  const best = [rules, other(rules)].map((r) => bestOf(top.mod, top.at, item.quality, r)).find((b) => b > now(top.mod, item.quality)[top.at]);
  return best ? [{ ...top, least: best }] : [];
}

/** How much quality the item can get to: `full` with catalysts and `infused` with infusers after, or `essence` and `end` with an Essence of the Breach on first, if it may take one. */
function reachOf({ category, full, breach, refuses }, { qualityCap, breachQuality, infuserPast }) {
  const jewellery = JEWELLERY.includes(category);
  const essence = jewellery && !breach && (!refuses || refuses === 'maybe') ? Math.min(qualityCap, full + breachQuality) : full;
  const [infused, end] = [full, essence].map((top) => (jewellery ? Math.min(qualityCap, top + infuserPast) : top));
  return { full, infused, essence, end };
}

/** The qualities worth getting to for a goal, for each of the `ways` it could round: where the goal comes up more often, or a level's best result goes up. */
export function ladder(item, { mod, at, least }, rules, ways) {
  if (mod.fractured || !mod.raisable) return [];
  const [reach, full, level] = [reachOf(item, rules), { ...mod, raised: true }, levelOn(mod) === at];
  const from = mod.raised ? item.quality : 0;
  const worth = (q) => ways.flatMap((r) => [chanceOf([{ mod: full, at, least }], q, r), level ? bestOf(full, at, q, r) : 0]);
  const stops = (level ? Array.from({ length: reach.end }, (_, i) => i + 1) : [...new Set(Object.values(reach))].sort((a, b) => a - b)).filter((q) => q > from);
  return stops.filter((q, i) => { const before = worth(i ? stops[i - 1] : from); return worth(q).some((x, j) => x > before[j] + 1e-9); });
}

// ---- The answer
const said = (mod, values) => values.filter((_, i) => mod.numbers[i].counts).join('/');
const oneOf = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}`);
const wayOf = (rules) => (rules.sanctifyRoundsUp ? 'rounds up' : 'rounds to the nearest');

/** The first quality at which a fractured level shows more, and whether the item can get there. */
function fracturedLevel(item, mod, quality, rules) {
  const at = levelOn(mod);
  if (at === undefined || !mod.raisable) return '';
  const from = mod.raised ? quality : 0;
  const shows = (q) => now({ ...mod, raised: true }, q)[at];
  const next = Array.from({ length: rules.qualityCap - from }, (_, i) => from + i + 1).find((q) => shows(q) > shows(from));
  const { infused, end } = reachOf(item, rules);
  const far = next > end ? `, but this can't get past ${end}%` : next > infused ? `, but getting past ${infused}% takes an ${ESSENCE}${item.refuses === 'maybe' ? ', and I count that as refused on an item with something fractured' : ''}` : '';
  return ` Quality still counts on it${next ? `: at ${next}% of the right kind it shows ${shows(next)}${far}` : ''}.`;
}

/** Everything a modifier could become at this quality, one by one: "3 (13%), 4 (73%) or 6 (13%)". */
function outcomes(mod, quality, rules, unsettled) {
  const [here, there] = [rules, other(rules)].map((r) => { const all = results(mod, quality, r); return oneOf(all.map(([v, p]) => `${said(mod, v)}${all.length > 1 ? ` (${percent(p)})` : ''}`)); });
  return `${here}.${unsettled && there !== here ? ` If the game ${wayOf(other(rules))}: ${there}.` : ''}`;
}

function modLine(item, mod, rules, unsettled) {
  const { quality } = item;
  if (!mod.numbers.some((n) => n.counts)) return `- **${mod.line}**: ${mod.numbers.length ? "only has a set number, and I don't know if that moves." : 'has no number to change.'}`;
  const before = now(mod, quality);
  const start = `- **${mod.line}**${mod.raised && quality ? `, ${said(mod, before)} with its quality` : ''}`;
  if (mod.fractured) return `${start}: fractured, so it stays as it is.${fracturedLevel(item, mod, quality, rules)}`;
  const all = results(mod, quality, rules);
  if (all.length <= FEW) return `${start}: becomes ${outcomes(mod, quality, rules, unsettled)}`;
  const total = (v) => v.reduce((sum, x) => sum + x, 0);
  const moved = (sign) => all.filter(([v]) => Math.sign(total(v) - total(before)) === sign).reduce((sum, [, p]) => sum + p, 0);
  const [best, otherBest] = [rules, other(rules)].map((r) => said(mod, results(mod, quality, r).at(-1)[0]));
  return `${start}: becomes ${said(mod, all[0][0])} to ${best}${unsettled && otherBest !== best ? ` (${otherBest} if the game ${wayOf(other(rules))})` : ''}. Up ${howOften(moved(1))}, down ${percent(moved(-1))}.`;
}

/** What one good result costs. Each try takes the item, and a miss counts as worth nothing. */
export const costOf = ({ item, omen, divine, chance }) => (item + omen + divine) / chance;

/** How the item gets to a quality from what it `has` of the right kind. `refused`: whether we take it to refuse the Essence. `price` says what so many infusers cost. */
function climb(quality, has, { full, infused, essence }, refused, rules, price) {
  const infuse = (top) => { const { works, uses } = infusing(Math.max(0, has - top), quality - top, rules); return `Infusers from ${Math.max(has, top)}% get it there about ${howOften(works)}, using ${digits(uses)} a try (${price(uses)}).`; };
  if (quality <= full) return 'Catalysts get it there.';
  if (quality <= infused) return `${has < full ? `Catalysts to ${full}% first. ` : ''}${infuse(full)}${quality <= essence && !refused ? ` Or an ${ESSENCE} and catalysts do.` : ''}`;
  return `${refused ? 'Only if it isn\'t refused here: an' : 'It takes an'} ${ESSENCE}, then catalysts${quality <= essence ? '' : ` to ${essence}%`}.${quality <= essence ? '' : ` ${infuse(essence)}`}`;
}

/** What more quality would do for the one number he's after. */
function qualityLines({ item, goal, rules, unsettled, prices, priceOf }) {
  const { mod, at, least } = goal;
  const ways = unsettled ? [rules, other(rules)] : [rules];
  const steps = ladder(item, goal, rules, ways);
  const further = item.refuses && ladder({ ...item, refuses: undefined }, goal, rules, ways).length > steps.length;
  if (!steps.length && !further) return [];
  const [reach, full, has] = [reachOf(item, rules), { ...mod, raised: true }, mod.raised ? item.quality : 0];
  const often = (q) => { const [here, there] = ways.map((r) => howOften(chanceOf([{ mod: full, at, least }], q, r))); return `${least} or better ${here}${there && there !== here ? `, or ${there} if the game ${wayOf(ways[1])}` : ''}.`; };
  const alone = (q) => (now(full, q)[at] >= least && now(mod, item.quality)[at] < least ? ` **It shows ${now(full, q)[at]} without sanctifying.**` : '');
  const rows = steps.map((q) => `- **${q}%:** ${levelOn(mod) === at ? outcomes(full, q, rules, unsettled) : often(q)}${alone(q)} ${climb(q, has, reach, item.refuses === 'maybe', rules, (uses) => priceOf(LISTINGS.infuser_catalysing, prices.infuser, uses))}`);
  const [past, essence] = [steps.some((q) => q > reach.full), rows.some((row) => row.includes(ESSENCE))];
  const clash = item.refuses ? "I count it as refused on this, because something's fractured: the game refuses a Potent Liquid Contempt that way, and words the two the same." : `Nothing can be fractured after it${rules.breachOnFractured ? '' : rules.breachUnsure ? ', and I count on it being refused once something is' : ", and it's refused once something is"}.`;
  return [
    '', `**More quality first?**${item.quality && !mod.raised ? ` What's on it now doesn't count on "${mod.line}", and another kind replaces it.` : ''}`,
    ...rows,
    essence && `The Essence (${priceOf(ESSENCE, prices.essence)}) takes a random modifier off and keeps a slot for good, so put it on before the dear modifiers. ${clash}`,
    further && `An ${ESSENCE} would take it further, but ${item.refuses === 'crafted' ? 'an item holds one crafted modifier, and this has one' : 'the game refuses one on an item with something fractured'}.`,
    past && `An infuser is a ${LISTINGS.infuser_catalysing}. Each one can corrupt the item, and then it can't be sanctified. So infuse a cheap rare first and craft the dear modifiers on it after. Its quality should stay on through Chaos and Exalted Orbs, but an Omen of Catalysing Exaltation uses it up. The infuser odds are a wide guess, from one player's 1,734 uses on weapons and armour in 0.4.`,
    '',
  ];
}

/** Rules this answer stands on that are marked "recheck". How it rounds has its own test, and those about getting more quality only count where what it says so far names them. */
const unprovenLines = (rechecks, item, far) => rechecks.filter((r) => !r.engine.includes('sanctifyRoundsUp') && (r.depends_on.includes('Omen of Sanctification') ? !/fractured/.test(r.id) || item.mods.some((m) => m.fractured) : [LISTINGS.infuser_catalysing, item.refuses !== 'crafted' && ESSENCE].some((x) => x && r.depends_on.includes(x) && far.includes(x))))
  .map((r) => `**Unproven:** rule ${r.id}.${/^none/.test(r.cheapest_test) ? '' : ` To test it: ${r.cheapest_test}.`}`);

/** Where the item has that line twice, which one this is about. */
function twinLine(item, { mod, at }) {
  const line = mod.lines[mod.numbers[at].line];
  const twin = item.mods.filter((m) => m !== mod).flatMap((m) => m.lines).find((l) => wordsOf(l) === wordsOf(line));
  return twin && `That's about its "${line}". Its other one, "${twin}", counts by itself and comes on top.`;
}

const goalText = ({ mod, at, least }, quality, rules) => {
  const line = mod.lines[mod.numbers[at].line];
  const more = [rules, other(rules)].some((r) => bestOf(mod, at, quality, r) > least) ? ' or better' : '';
  return LEVEL.test(line) ? `${line.replace(NUMBER, least)}${more}` : `"${line}" at ${least}${more}`;
};

/** The first line: what he's after, how often, and what one costs. */
function headline({ item, goals, rules, unsettled, priced }) {
  if (!goals.length) return `**${item.mods.some((m) => m.fractured && levelOn(m) !== undefined) ? "The level on this is fractured, so sanctifying can't touch it." : 'There\'s no level on this that sanctifying can raise.'}** To price something else, add --aim, like --aim "45 Spell Damage".`;
  const [chance, elsewhere] = [rules, other(rules)].map((r) => chanceOf(goals, item.quality, r));
  const goal = list(goals.map((g) => goalText(g, item.quality, rules)));
  if (!chance && !(unsettled && elsewhere)) return `**${goal}: it can't get there at ${item.quality}% quality.**`;
  if (!chance) return `**${goal}: only if the game ${wayOf(other(rules))}, and then ${howOften(elsewhere)}.${priced(elsewhere)}** If it ${wayOf(rules)}, never.`;
  const doubt = !unsettled || howOften(elsewhere) === howOften(chance) ? '' : `\n**If the game ${wayOf(other(rules))}, it's ${elsewhere ? howOften(elsewhere) : 'never'}.**${priced(elsewhere)}`;
  return `**${goal}: ${howOften(chance)}.${priced(chance)}**${doubt}`;
}

/** The whole answer. `prices` are in exalts: `omen`, `divine`, `infuser`, and `cost`, what another item like this costs him, if he said. */
export function answer({ item, goals, rules, unsettled, rechecks, prices, priceOf, sheet, stamp, warnings, notes, link }) {
  const money = moneyAt(sheet);
  const priced = (p) => (prices.cost === undefined || !p ? '' : ` About ${money(costOf({ ...prices, item: prices.cost, chance: p }))} for each one.`);
  const low = item.mods.filter((m) => !m.fractured && m.numbers.some((n) => n.counts && n.value < n.most)).map((m) => `"${m.line}"`);
  const [from, to] = [rules.sanctifyFrom, rules.sanctifyTo];
  const uncounted = item.uncounted.filter((k) => ['implicit', 'rune'].includes(k)).map((k) => (k === 'rune' ? 'runes' : k));
  const each = item.mods.map((m) => modLine(item, m, rules, unsettled));
  const more = goals.length === 1 ? qualityLines({ item, goal: goals[0], rules, unsettled, prices, priceOf }) : [];
  return [
    ...warnings.map((w) => `**${w}**`),
    headline({ item, goals, rules, unsettled, priced }), stamp,
    `This ${item.name}: item level ${item.level}, ${item.quality}% quality${item.kind ? ` on ${item.kind} modifiers` : ''}.`, ...goals.map((g) => twinLine(item, g)),
    goals.length > 0 && (prices.cost === undefined ? 'What does one like this cost you to make or buy? Add --cost "40 div" and I\'ll price a good one.'
      : `Each try counts ${money(prices.cost)} for the item, ${priceOf(LISTINGS.OmenofSanctification, prices.omen)} for the omen, and a Divine Orb. A miss counts as worth nothing, so take off what you'd sell one for.`),
    '', `Each modifier is multiplied by its own ${from}% to ${to}%:`, ...each, '',
    item.quality > 0 && item.mods.some((m) => m.raised) && "I take the numbers in your paste as the rolls, with no quality in them. I've only seen one tool say the game copies them that way, so check one against the item.",
    uncounted.length > 0 && `Not counted: its ${list(uncounted)}. I don't know if sanctifying moves ${uncounted.join() === 'implicit' ? 'that' : 'those'} too.`,
    `It works once, and after it most crafting stops working on the item. So finish everything else first, quality${item.category === 'Amulets' ? ' and anoint' : ''} included.`,
    low.length > 0 && `Not at the top of ${low.length > 1 ? 'their ranges' : 'its range'}: ${some(low, 4)}. A Divine Orb first can fix that, and sanctifying starts from what's there.`,
    ...more,
    `**Weakest number:** ${unsettled ? 'how it rounds. The sources disagree, and nobody shows a count. I also take' : 'I take'} every 1% from ${from} to ${to} as equally likely, which GGG doesn't say.`,
    unsettled && `**Free test:** open this [trade search](${link}), for Sanctified quivers with +2 to Level of all Projectile Skills. A quiver's stops at +1. If it finds even one, the game rounds up. None proves little. Tell me either way.`,
    ...unprovenLines(rechecks, item, [...each, ...more].join('\n')), ...notes.map((n) => `- ${n}`),
  ].filter((l) => l !== false && l !== undefined).join('\n');
}

/** What so many of a thing cost, and why that might be off: "33.8c", "33.8c, but only 3 traded that hour". */
const priceWith = (sources, mine, money) => (name, price, uses = 1) => {
  if (price === undefined) return 'no price for it right now';
  const { thin, traded, alone } = [...sources.values()].find((s) => s.name === name) ?? {};
  const doubt = name in mine || !thin ? '' : alone ? `, **but only ${traded} traded that hour, so check it**` : `, **from poe.ninja, because ${traded || 'none'} traded that hour, so check it**`;
  return `${money(price * uses)}${doubt}`;
};

/** The answer for what he pasted. `opt` is what he typed, `prices` what loadPrices gives, and `posts` a promise of GGG's patch posts. The check passes its own `done`, `league`, `leagues`, `mechanics` and `rulebook`. */
export async function sanctifyFor({ text, opt, prices, posts, done, league = lastLeague(), leagues = [], mechanics = readMechanics(), rulebook = readRules(mechanics), at = Date.now() }) {
  const data = gameData();
  const { rules: records } = rulebook;
  const rules = { ...rulebook.finishing, breachOnFractured: rulebook.switches.breachOnFractured, breachUnsure: isUnsure(records, 'breachOnFractured') };
  const mechanic = mechanics.find((m) => m.items.includes(LISTINGS.OmenofSanctification));
  if (isOff(mechanic, prices.sheet.league)) throw new Error(`mechanics.txt has ${mechanic.name.toLowerCase()} as "${mechanic.status}" in ${prices.sheet.league}, so I won't price it.`);
  const item = readFinished(text.replace(/^\uFEFF/, '').replace(/\r/g, ''), data, rules);
  const goals = goalsOf(item, opt.aim ?? [], rules);
  const currency = JSON.parse(readFileSync(join(import.meta.dirname, 'engine', 'currency.json'), 'utf8'));
  const { names: known } = nameListings(prices.sheet, data, currency);
  const names = new Map([...known, ...Object.entries(LISTINGS)]);
  const market = mergePrices(prices, names, currency, at);
  const mine = pricesTyped(opt.price, LISTINGS.OmenofSanctification);
  const sheet = withMyPrices(market.sheet, mine, names);
  const [omen, infuser] = Object.keys(LISTINGS).map((l) => priceAt(sheet, l));
  const essence = [...names].filter(([, name]) => name === ESSENCE).map(([l]) => priceAt(sheet, l)).find((ex) => ex !== undefined);
  if (omen === undefined && opt.cost !== undefined) throw new Error(`What does an ${LISTINGS.OmenofSanctification} cost? Neither price source has one right now. Add --price "${LISTINGS.OmenofSanctification}=10c".`);
  const patch = await patchCheck(posts, { mechanics, rules: records }, done);
  return answer({
    item, goals, rules, sheet, unsettled: isUnsure(records, 'sanctifyRoundsUp'),
    rechecks: records.filter((r) => r.status.startsWith('recheck')), priceOf: priceWith(market.sources, mine, moneyAt(sheet)), notes: market.notes, link: await roundingLink(data, market.league),
    stamp: `[${market.league}, softcore trade · ${patch.label} · ${market.label}]`,
    warnings: [patch.warning, market.stale, ...sheetMoved(prices.sheet, prices.sheet, league, []), ...leagueNews(prices.leagues ?? [], leagues, market.league, at), mechanic.status === 'changed' && `${mechanic.name} changed in a patch and hasn't been rechecked yet (see mechanics.txt).`].filter(Boolean),
    prices: { omen, infuser, essence, divine: sheet.prices.divine, cost: opt.cost === undefined ? undefined : toEx(opt.cost, sheet) },
  });
}

async function main() {
  const many = { type: 'string', multiple: true };
  const { values: opt, positionals: [file, ...more] } = parseArgs({ allowPositionals: true, options: { cost: { type: 'string' }, aim: many, price: many } });
  if (!file || more.length) throw new Error('Usage: node sanctify.mjs <item.txt> [--cost "40 div"] [--aim "+6 Spell Skills"] [--price "Omen of Sanctification=10c"]');
  const own = (name) => JSON.parse(readFileSync(join(import.meta.dirname, name), 'utf8'));
  const [text, posts] = [readFileSync(file, 'utf8'), fetchPosts()];
  const got = await sanctifyFor({ text, opt, posts, prices: await loadPrices(own('engine/currency.json')), leagues: own('leagues.json') });
  process.stdout.write(`${process.stdout.isTTY ? plain(got) : got}\n`, () => process.exit());
}

if (import.meta.main) await main().catch((e) => { console.error(e.constructor === Error || e.code?.startsWith('ERR_PARSE_ARGS') ? e.message : e); process.exitCode = 1; });
