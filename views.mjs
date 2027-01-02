// What each window shows, as data: facts.mjs and moves.mjs put in the few words the approved screens have. The pages in web/ only draw it.
// Nothing is worked out here but what's written on the item, and no odds.
import { heldTierOf } from './engine/engine.mjs';
import { digits, howLong, percent, TIME_NAMES, TIMED, unprovenLine, UNTIMED, warned } from './answer.mjs';
import { doesOf } from './does.mjs';
import { short } from './facts.mjs';
import { CHEAPEST, nextTo, TIMES } from './pace.mjs';
import { namedIn } from './plays.mjs';
import { priceAt } from './prices.mjs';
import { ASTRIDS, wantedIn } from './read.mjs';
import { choiceOf, isJewel, isLordsMark, modLabel, roomsOf } from './solve.mjs';
import { landsAs, leastOf, sliderOf } from './tiers.mjs';
import { amountOf, COUNTED, lastSale, saleShown } from './typed.mjs';
import { iconOf } from './web/icons.mjs';

const SMALL = 0.02; // of the materials: what costs less than this goes under "Small stuff"
const MOST = 8; // of them by name
const SEEN = 0.005; // of all crafts: what fewer than this need isn't mentioned
const HALF = 0.5; // of all crafts: what fewer than this need is a maybe
const SURE = 0.995; // of them: what takes a rune socket is a maybe unless this many do. And a result this likely leaves nothing to ask
const SELDOM = 0.05; // and what fewer than this need is only on hover, like what costs a craft that needs it less than PETTY of the total. Not what's dear enough to be named anyway
const PETTY = 0.005;
export const SHOWS = 0.05; // of a div: a smaller change in what's to go isn't shown
const TIER = / \(T(\d+)(\+?)\)/;
const TIERS = new RegExp(TIER, 'g');
const title = (text) => text[0].toUpperCase() + text.slice(1);
const list = (xs) => xs.join('\n');

/**
 * Exalts as he counts them. A page has one orb for each kind of sum, so that nobody has to look which it is: `inDiv` for what a craft costs, `inChaos`
 * for one move. In words it's whichever reads best.
 */
export const moneyIn = ({ div, chaos }) => ({
  inDiv: (ex) => ({ n: digits(Math.abs(ex) / div), unit: 'div' }), inChaos: (ex) => ({ n: digits(Math.abs(ex) / chaos), unit: 'chaos' }),
  words: (ex) => (ex >= div * 0.995 ? `${digits(ex / div)} div` : `${digits(ex / chaos)} chaos`),
});
/** Never two decimals: "0.1" for 0.07. */
export const tenths = (n) => digits(Math.round(n * 10) / 10);
/** What something adds to what's to go, or takes off it, to a tenth of a div. Nothing for less than that. */
export const changeIn = (ex, div) => { return Math.abs(ex / div) >= SHOWS ? { n: tenths(Math.abs(ex / div)), unit: 'div', sign: ex < 0 ? '−' : '+' } : undefined; };
export const chanceOf = (p) => percent(p).replace('always', '100%').replace('.0%', '%');
/** How likely it is that playing a card's move once lands an affix he's missing. Nothing for one that never does, like a move that only clears the way. */
const hitOf = ({ hit }) => (hit ? chanceOf(hit).replace('under ', '<') : undefined);
const RARE = 0.01; // of finished items: one with a dead fracture less often than this isn't worth a line
const NEW_BASE = { name: 'New base', icons: ['base'] };
const TAKES_OFF = /removes the desecrated mod/;
/** The outline a base is drawn as. */
const OUTLINES = [[/^Boots/, 'boots'], [/^Rings/, 'ring'], [/^Amulets/, 'amulet'], [/^(Ruby|Emerald|Sapphire|Diamond)/, 'jewel'], [/^(Body|Gloves|Helmets|Crest|Tower|Targes|Bucklers|Foci|Belts|Quivers)/, 'armour']];
export const outlineOf = (baseId) => (OUTLINES.find(([p]) => p.test(baseId)) ?? [, 'weapon'])[1];

/** A move's name and what goes with it: "Chaos Orb with Omen of Whittling · replaces a mod" as "Chaos Orb", "Omen of Whittling" and "Replaces a mod". `icons` are its pictures. */
export function moveNamed(action, names) {
  if (/^Start over/.test(action)) return { ...NEW_BASE, plus: '', note: '' };
  if (SOCKETS.test(action)) return { name: action.replace(SOCKETS, ''), plus: '', note: 'Socket it now', icons: namedIn(action, names).map(iconOf) };
  const [what, note = ''] = action.split(' · ');
  const [first, then] = what.split(', then a ');
  const [name, ...rest] = first.split(' with ');
  const plus = [rest.join(' with '), then].filter(Boolean).map((part) => `+ ${part}`).join(' ');
  return { name, plus, note: note && title(note.replace(/\ba mod\b/g, 'an affix').replace(/\bmods\b/g, 'affixes').replace(/\bmod\b/g, 'affix')), icons: namedIn(action, names).sort((a, b) => action.indexOf(a) - action.indexOf(b)).map(iconOf) };
}
const SOCKETS = /^Socket /; // the move that puts Astrid's Creativity in
const nextOf = (action, names) => { const { name, plus, icons } = moveNamed(action, names); return { name: [name, plus].filter(Boolean).join(' '), ...(plus && { short: name }), icons }; };

// ---- The item
const plain = (label) => label.replace(TIER, '');
/** What the game calls some at length, in a word or two. */
const BRIEFLY = [[/\bmovement speed while sprinting/i, 'sprint speed'], [/\bmovement speed/i, 'speed'], [/\beffect of socketed augment items/i, 'augment effect'], [/\bcooldown recovery rate/i, 'cooldown'], [/\ball maximum resistances/i, 'max res'], [/\bmaximum(?=[\w ]* resistance)/i, 'max'],
  [/\bflask (mana|life) recovery rate/i, '$1 Recovery'], [/\bflasks gain .*charges per second/i, 'Flask Charges']];
/** What comes flat too, on the same item: "% Armour" and "Armour". */
const IN_PERCENT = /^[\d.,()–-]+% increased (maximum (life|mana|energy shield)|armour|evasion rating|energy shield|physical damage)\b[^/]*$/i;
/** An affix in a word or two: "+31% to Cold Resistance (T3)" is "Cold". */
export function wordOf(label) {
  const word = BRIEFLY.reduce((text, [long, brief]) => text.replace(long, brief), label.replaceAll(TIERS, '')).replace(/^(either|adds)\b/i, '').replace(/[+−-]?\d[\d.,–-]*%?/g, '').replace(/\b(to|increased|reduced|maximum|resistances?|rating)\b/gi, '').replace(/\s+/g, ' ').trim();
  const once = (text, by) => [...new Set(text.split(by))].join(by); // flat Armour and % Armour in one affix is still Armour
  const short = title(once(once(word.replace(/^of /i, ''), ' / '), ' or '));
  return word ? `${IN_PERCENT.test(label) ? '% ' : ''}${short}` : label;
}
/** The lowest roll that counts, where a modifier has one number: "31 or more counts." */
function countsFrom(label) {
  const [least, ...more] = plain(label).match(/[\d.]+/g) ?? [];
  return TIER.test(label) && least && !more.length ? `${least} or more counts.` : undefined;
}
/**
 * What he wants on one side, one for each place it takes: `{ any, nth, says, is, tip }`. `any` is what will do there, more than one for a rune that turns
 * either, and `nth` which of its kind this place is, where any two of them will do. It says the lowest roll that counts, like the results do, whatever his own item had.
 */
function wantedOn(side, targets, data) {
  const here = targets.filter((t) => data.mods.get(t.modId).type === side);
  const places = [...Map.groupBy(here, (t, i) => t.slot ?? `alone ${i}`).values()];
  return [...Map.groupBy(places, (all) => all.map((t) => t.modId).join()).values()].flatMap((same) => {
    const [all] = same; // the places the same choices are for: more than one where any two of them will do
    const any = all.map((t) => { const mod = data.mods.get(t.modId); return { modId: t.modId, tier: t.tierDisplay, text: mod.text, label: modLabel(mod, t.tierDisplay, isJewel(data.bases.get(mod.id.split('/')[0]))) }; });
    const says = choiceOf(any.map((t) => t.label));
    const [, tier, more] = TIER.exec(says) ?? [];
    const least = any.length === 1 && countsFrom(says);
    const count = all[0].two ? 2 : same.length; // `two` is how a plan kept before January 2027 says it
    return Array.from({ length: count }, (_, nth) => ({ any, nth, says: plain(says), is: count > 1 ? undefined : `${side}|${any[0].text}`, tip: tier ? `Tier ${tier}${more ? ' or better' : ''}${least ? `: ${least}` : '.'}` : 'Any roll will do.' }));
  });
}
const slotsOn = (side, wanted, { spare }) => { const free = spare[`${side}es`]; return wanted.length + (Number.isFinite(free) ? free : Math.max(0, 3 - wanted.length)); };
const row = (kind, text, tip, more) => ({ kind, text, tip, ...more });

const ON_THE_MARK = 'The next bone turns it into a desecrated affix.';

/** Why something can't be costed. */
const whyNot = ({ needs, error } = {}) => (needs ? `That takes ${needs}, which has no price right now. Type one under Materials.` : error);
/** The place of an affix he asked for that this version does without. If that's only for want of a price, or it can't be made, it says so on the item. */
const droppedRow = (side, { says, but, why }) => (but ? row('amber', `${says}: ${why}`, `Left out. ${but}`) : row('any', `Any ${side}`, `Your ${says} is dropped here.`));
/** The finished item, for Versions: what counts for each place, and what's left to chance. For a lesser `version` it says what he asked for in each. */
export function targetRows(craft, data, { choices = [], version = [], lacks = {} } = {}) {
  const asked = choices.map(({ mod, tiers }, i) => ({ mod, each: tiers.at(-1).map((t) => plain(modLabel(mod, t))), says: tiers.at(-1).map((t) => plain(modLabel(mod, t))).join(' and '), gone: version[i] === 0, less: version[i] < tiers.length - 1, but: whyNot(lacks[i]), why: lacks[i]?.needs ? 'no price' : 'no answer' }));
  return ['prefix', 'suffix'].map((side) => {
    const wanted = wantedOn(side, craft.ends, data);
    const free = Math.max(0, slotsOn(side, wantedOn(side, craft.targets, data), craft) - wanted.length);
    const dropped = asked.filter((a) => a.gone && a.mod.type === side).flatMap((a) => a.each.map((says) => ({ ...a, says }))); // two of one affix were two places
    const less = (w) => asked.find((a) => a.less && !a.gone && w.any.some((t) => t.modId === a.mod.id));
    return [...wanted.map((w) => row('wanted', w.says, [w.tip, less(w) && `You asked for ${less(w).says}.`, less(w)?.but].filter(Boolean).join('\n'))),
      ...Array.from({ length: free }, (_, i) => (dropped[i] ? droppedRow(side, dropped[i]) : anyRow(side)))];
  });
}

const signed = (text, sign) => text.split(' / ').map((part) => (/^[+-]?\d/.test(part) ? `${sign}${part.replace(/^[+-]/, '')}` : `${sign} ${part}`)).join(' / ');
/** What one version of an item has over another, a line for each affix that differs: "+20 to maximum Life" in green, or "−31% to Cold Resistance" in red. */
export function changesBetween(choices, from, to) {
  return choices.flatMap(({ mod, tiers }, i) => {
    if (from[i] === to[i]) return [];
    const good = to[i] > from[i];
    const [less, more] = (good ? [from, to] : [to, from]).map((version) => tiers[version[i]]);
    const lowest = (t) => mod.tiers.at(-t).ranges.map(([low]) => low);
    return more.map((t, n) => {
      const whole = plain(modLabel(mod, t));
      if (!less.length) return { text: signed(whole, good ? '+' : '−'), good };
      let at = 0;
      const [now, was] = good ? [t, less[n]] : [less[n], t];
      const by = lowest(t).map((low, k) => digits(Math.abs(low - lowest(less[n])[k])));
      if (by.includes('0') || !/^[+-]?#/.test(mod.text)) return { text: `${good ? '+' : '−'} ${plain(modLabel(mod, now))}, was ${plain(modLabel(mod, was)).match(/[\d.]+/g)?.join(' to ')}`, good }; // "Adds 7 to 12, was 3 to 8" says more than what's between them
      return { text: signed(mod.text.replace(/\n/g, ' / ').replace(/#/g, () => by[at++] ?? '#'), good ? '+' : '−'), good };
    });
  });
}

/**
 * The versions of an item side by side, cheapest first: a tab for each, and what one step down loses and one step up gains. `key` is the one on the page, and with
 * `more` there are still some to come. What he pasted is one of the tabs, or `rest` says why it isn't.
 */
export function stepsView({ choices, made, keys, pick, chosen, over, final, whole, budget, asked, lacks }, key, more) {
  const { inDiv } = moneyIn(made[key].facts);
  const isWhole = (k) => made[k].version.every((level, i) => level === choices[i].tiers.length - 1);
  const isDear = (k) => budget !== undefined && made[k].most > budget;
  const overOf = ({ n, unit }) => `80% of crafts finish under ${n} ${unit}. Your budget is ${amountOf(asked).n} ${amountOf(asked).unit}.`;
  const overBy = (k) => overOf(inDiv(made[k].most * made[k].facts.div));
  const dear = (facts) => { const { eighty, played, div } = facts; return budget !== undefined && (played?.eighty ?? eighty) / div > budget ? overOf(costsOf(facts).most) : undefined; };
  const isHis = made[key].on !== CHEAPEST; // the other tabs go by Cheapest, and the page doesn't then
  const about = (k) => [k === pick && bestOf({ final, more, budget, over, isLast: k === keys.at(-1), isPart: Object.keys(lacks).length > 0 }), isWhole(k) && '1:1. Everything you asked for.',
    k !== pick && !isWhole(k) && list(changesBetween(choices, made[pick].version, made[k].version).map((c) => c.text)), isDear(k) && overBy(k)].filter(Boolean).join('\n');
  const step = (k) => k && { key: k, by: { ...inDiv(made[k].avg - made[key].avg), sign: made[k].avg < made[key].avg ? '−' : '+' }, lines: changesBetween(choices, made[key].version, made[k].version) };
  const at = keys.indexOf(key);
  return {
    tabs: keys.map((k) => ({ key: k, on: k === key, avg: inDiv(made[k].avg), tip: [about(k), isHis && 'At Cheapest, like all of these.'].filter(Boolean).join('\n') })), down: step(keys[at - 1]), up: at < 0 ? undefined : step(keys[at + 1]),
    over: dear(made[key].facts) ? [over && !more && key === pick && !isHis && (final ? 'Nothing finishes under your budget. This is the cheapest.' : 'Nothing priced so far finishes under your budget.'), dear(made[key].facts)].filter(Boolean).join('\n') : undefined, dear,
    looking: Boolean(more) && !final && !chosen, rest: more || keys.some(isWhole) || Object.keys(lacks).length ? undefined : restOf(whole, final),
  };
}
/** What makes the pick the pick, as far as that's known yet. */
function bestOf({ final, more, budget, over, isLast, isPart }) {
  if (!final) return more ? 'The best so far. This can still change.\nClick a tab to stay on it.' : 'The best of those priced before you stopped it.';
  if (isPart) return 'The best of what has a price.';
  if (budget !== undefined) return over ? 'The cheapest there is.' : 'The best I found under your budget.';
  return isLast ? 'Best value.' : 'Best value.\nThe next steps cost more for less.';
}
/** Why the item as he pasted it isn't one of the tabs. */
function restOf(whole, final) {
  if (whole?.error) return { text: 'All you asked for: no answer', tip: whyNot(whole), amber: true };
  return final ? { text: 'All you asked for: dearer still', tip: 'It costs more than any of these, so it was left at that.\n1:1 on Craft prices it.' } : { text: 'All you asked for: not priced', tip: 'You stopped it before that one was done.' };
}

/** The rune in the socket of an item he has, for a place of its own under the affixes. */
export const socketRow = () => row('got', ASTRIDS, "In the rune socket for good.\nWith it the item can hold two crafted affixes.");

/** That item once he has it. */
export const finishedRows = (craft, data) => targetRows(craft, data).map((side) => side.map((r) => (r.kind === 'wanted' ? { ...r, kind: 'got', tip: `Got it. ${r.tip}` } : r)));

/** Whether that line of an item is this modifier, at that tier or better. What an emotion put on a jewel is as good as the same one rolled, and so is what an Essence or an Alloy did where it rolls as high. */
const isMod = (r, modId, tier, data) => (r.modId.replace('/Emotion_', '/') === modId ? r.tierDisplay : heldTierOf(data, [r], modId)) <= tier;
/** Whether it's one the craft wants, at that tier or better. */
export const isWanted = (r, craft, data) => craft.targets.some((t) => isMod(r, t.modId, t.tierDisplay, data));
/**
 * What he pasted, line by line: what's on the target and what isn't. Without a `craft`, all of it is what he wants, and any other place is left to chance. `asked` is
 * which `tiers` of each he'll take on a base of that item `level`, and whether that's a range (tiersOf).
 * On Craft it also has what he can change about each: its lock (`locks`), and whether it may be `any`thing.
 */
export function pastedRows(item, data, craft, locks, any = [], asked = undefined) {
  const sliderFor = (r) => asked?.tiers[r.want] && sliderOf(data.mods.get(r.modId), asked.tiers[r.want], { name: r.want, level: asked.level, isRange: asked.isRange, copied: { tier: r.tierDisplay, says: r.lines.join(' / ') } });
  const his = (r) => locks && r.want && !r.room;
  const isLast = new Set(item.rows.filter((r) => his(r) && !any.includes(r.want)).map((r) => r.want)).size < 2; // one has to stay
  const change = (r, side, slide) => ({ slide, ...lockOn(r.want, locks, !slide && data.mods.get(r.modId).tiers.length > r.tierDisplay ? 'drop a tier or go' : 'go'), ...(!isLast && { drop: { name: r.want, tip: `Don't need this one? Then any ${side} will do.` } }) });
  const counts = (r) => !craft || isWanted(r, craft, data);
  const topOf = ({ at, most = at }) => Math.max(at, most);
  const lowered = (r, slide) => (!slide && asked?.tiers[r.want] ? landsAs(data.mods.get(r.modId), r.tierDisplay, asked.level) : undefined); // one without a slider says what's asked of it on that base too
  const tiersFor = (r, slide) => { const only = lowered(r, slide)?.tier ?? r.tierDisplay; const [low, top] = slide ? [slide.at, topOf(slide)].map((at) => slide.tiers[at].tier) : [only, only]; return low > top ? `Tier ${top} to ${low} will do.` : `Tier ${low}${craft || low === 1 ? '' : ' or better will do'}.`; };
  const about = (r, slide) => [isLordsMark(r.modId) ? ON_THE_MARK : data.mods.get(r.modId).tiers.length > 1 ? tiersFor(r, slide) : craft ? '' : 'Any roll will do.', r.fractured && craft ? 'Fractured, so it stays.' : '', r.desecrated ? 'Desecrated.' : '', r.crafted ? 'Crafted.' : ''].filter(Boolean).join(' ');
  return ['prefix', 'suffix'].map((side) => {
    const rows = item.rows.filter((r) => (r.side ?? data.mods.get(r.modId).type) === side) // the first crafts he saved don't have it
      .map((r) => [r, sliderFor(r)]).map(([r, slide]) => (his(r) && any.includes(r.want) ? row('any', `Any ${side}`, 'You said this one can be anything.', { was: { name: r.want, text: r.lines.join(' / ') } }) : row(counts(r) ? (craft ? 'got' : 'wanted') : 'junk', slide ? slide.tiers[topOf(slide)].says : lowered(r, slide)?.says ?? r.lines.join(' / '), craft ? `${counts(r) ? 'On your target.' : 'Not on your target.'} ${about(r)}` : about(r, slide), { fractured: Boolean(r.fractured), ...(his(r) && change(r, side, slide)) })));
    const free = Math.max(0, item.limits[`${side}es`] - rows.length);
    return [...rows, ...Array.from({ length: free }, () => (craft ? row('empty', `Empty ${side}`, `Room for one more ${side}.`) : anyRow(side)))];
  });
}
/** Whether an affix he wants has to be there as he asked, what it `may` do if not, and what a click on it does. With "all", for 1:1, there's nothing to click. */
function lockOn(name, locks, may) {
  if (locks === 'all') return { lock: 'shut', about: 'Must have. 1:1 keeps everything.' };
  return locks.includes(name) ? { lock: 'shut', name, about: `Must have. Click to let it ${may}.` } : { lock: 'open', name, about: `Can ${may}. Click to lock it.` };
}
/** The lines on that item that count, by their modifier: what he rolled, to go on showing for as long as they're there. */
export const rolledOn = (item, craft, data) => Object.fromEntries(item.rows.filter((r) => isWanted(r, craft, data)).map((r) => [data.mods.get(r.modId).text, r.lines.join(' / ')]));
const anyRow = (side) => row('any', `Any ${side}`, `You didn't ask for this ${side}. Whatever lands is fine.`);
/** What's on the target and not on that item. */
export const missingFrom = (item, craft, data) => ['prefix', 'suffix'].flatMap((side) => wantedOn(side, craft.targets, data)).filter((w) => item.rows.filter((r) => w.any.some((t) => isMod(r, t.modId, t.tier, data))).length <= w.nth).map((w) => w.says);

const FOR_FLUX = 'A Flux turns this into one you want.';
/** Whether a line he pasted is this resistance, or one of these. */
const isIt = (one, line) => { const [is, may] = [line, one].map(({ text }) => text.match(/Fire|Cold|Lightning|Chaos/g) ?? []); return /Resistance/.test(line.text) && is.length > 0 && is.every((x) => may.includes(x)) && parseInt(line.text.replace(/^\D+/, ''), 10) >= parseInt(one.text.replace(/^\D+/, ''), 10); };

/**
 * The item in his hand while he crafts. `known` are the lines he pasted, for the move after that; without them nobody can say which junk is there, or
 * whether there is any once it's `finished`. `rolled` are the lines of his last paste that are still on it. A line of one he wants says which it `is`, for a click that
 * says it landed or went. For those clicks `all` has every one he wants, each in its own place, also where there's no room for it now.
 */
export function heldRows({ item, craft, data, known, finished, rolled = {}, all }) {
  return ['prefix', 'suffix'].map((side) => {
    const wanted = wantedOn(side, craft.targets, data);
    const onIt = (w) => item.have.filter((h) => h.type === side && w.any.some((t) => t.text === h.text))[w.nth];
    const isOn = (w) => Boolean(onIt(w));
    const gotRow = (w) => { const { text, fractured } = onIt(w); const { label } = w.any.find((t) => t.text === text); return row('got', rolled[text] ?? plain(label), ['Got it.', countsFrom(label)].filter(Boolean).join('\n'), { fractured: Boolean(fractured), is: fractured ? undefined : w.is, word: wordOf(w.says) }); };
    const stillRow = (w) => row('still', w.says, `Still to get. ${w.tip}`, { is: w.is });
    const got = wanted.filter(isOn).map(gotRow);
    const closed = Array.from({ length: item.closed[`${side}es`] }, () => row('junk', 'Closed mark', "Its new affix can't be seen until it's reforged."));
    const labels = new Set(item.have.map((h) => h.says));
    const will = side === 'suffix' ? item.also.filter((h) => /Resistance/.test(h) && !labels.has(h.replace(/ \((desecrated|crafted|fractured)\)$/, ''))).map((h) => row('got', plain(h).replace(TIER, ''), FOR_FLUX)) : [];
    const isOf = (l) => got.find((g) => g.is && g.text === l.text)?.is; // which wanted one a pasted line is
    const lines = known?.[side === 'prefix' ? 0 : 1].map((l) => (l.kind === 'got' ? { ...l, is: isOf(l) } : l));
    const lords = !lines && item.abyssalMark === side ? [row('junk', 'Mark of the Abyssal Lord', ON_THE_MARK)] : [];
    const [least, most] = item[`${side}es`];
    const others = lines?.filter((l) => l.kind === 'junk') ?? [];
    const seen = [...others.filter((l) => will.some((w) => isIt(w, l))).map((l) => ({ ...l, kind: 'got', tip: FOR_FLUX })), ...will.filter((w) => !others.some((l) => isIt(w, l)))]; // as he pasted them
    const low = (item.low ?? []).filter((m) => m.type === side).map((m) => row('junk', tooLow(m.says), `You need ${plain(m.says)}, so this one has to go.`));
    const junk = lines ? others.filter((l) => !will.some((w) => isIt(w, l))) : [...low, ...Array.from({ length: Math.max(0, least - low.length) }, () => row('junk', `A ${side} you don't want`, 'Not one you need. Paste the item to see which.')), ...Array.from({ length: most - least }, () => row('maybe', `Maybe a ${side} you don't want`, 'It could have landed here. Paste the item to be sure.'))];
    const slots = slotsOn(side, wanted, craft);
    const emptyRow = () => (finished && !lines ? anyRow(side) : row('empty', `Empty ${side}`, `Room for one more ${side}.`));
    if (all) {
      const rest = [...closed, ...lords, ...seen, ...junk];
      const room = Math.max(slots, wanted.length + rest.filter((r) => r.kind !== 'maybe').length);
      return [...wanted.map((w) => (isOn(w) ? gotRow(w) : stillRow(w))), ...rest, ...Array.from({ length: slots }, emptyRow)].slice(0, room);
    }
    const on = [...(lines ? lines.filter((l) => l.kind === 'got') : got), ...closed, ...lords, ...seen, ...junk];
    const free = Math.max(0, slots - on.length);
    const still = wanted.filter((w) => !isOn(w)).slice(0, free).map(stillRow);
    return [...on, ...still, ...Array.from({ length: free - still.length }, emptyRow)];
  });
}

// ---- Saved crafts
/** One wanted modifier in a word or two: "35% speed", "T2 Life", "T3 Cold". */
function inBrief(label) {
  const [, speed] = /^(\d+)% increased Movement Speed/.exec(label) ?? [];
  if (speed) return `${speed}% speed`;
  const [, tier] = TIER.exec(label) ?? [];
  const name = plain(label).replace(/ \/ /g, ' + ').replace(/[+-]?[\d.]+%? to (?=\d)/g, '').replace(/[+-]?[\d.]+%? ?(to |increased )?(maximum )?/g, '').replace(/ Resistance\b/g, '');
  return `${tier ? `T${tier} ` : ''}${name}`;
}
/** What to call these crafts, `{ base, wants, level, at, settings }`, so that no two are called the same. */
export function namesOf(crafts) {
  const plainly = crafts.map(({ base, wants }) => [base, wants.map(inBrief).join(', ')].filter(Boolean).join(': '));
  const names = plainly.map((name, i) => { const { time = CHEAPEST } = crafts[i].settings ?? {}; return time === CHEAPEST || plainly.indexOf(name) === plainly.lastIndexOf(name) ? name : `${name} (${TIME_NAMES[time].toLowerCase()})`; });
  const when = (at) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return names.map((name, i) => {
    const levels = crafts.filter((_, j) => names[j] === name).map((c) => c.level);
    if (levels.length === 1) return name;
    return `${name} (${new Set(levels).size === levels.length ? `item level ${crafts[i].level}` : when(crafts[i].at)})`;
  });
}

/** "30 Dec", of a time. */
export const dayOf = (at) => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
/**
 * The Saved page: his crafts by league, this `league` first and each as he left it, the last one he worked on first. What one came to is `old` where another
 * planner or another league's prices said so. `spent` is on the item in his hand, or on the last one he finished, and `sold` what that went for.
 */
export function savedView(crafts, { league, stamp }) {
  const names = namesOf(crafts.map((c) => ({ base: c.target.name ?? c.target.base, wants: c.wants, level: c.target.level, at: c.at, settings: c.settings })));
  const div = (n) => ({ n: digits(n), unit: 'div' });
  const rows = crafts.map(({ id, target, wants, league: its, stamp: by, cost = {}, spent, made, done, underWay, gone }, i) => {
    const last = made.at(-1);
    const from = cost.league ?? its; // he may have gone on with it in another league since
    const old = by !== stamp || (league !== undefined && from !== league);
    return {
      id, league: its, name: names[i], wants, outline: outlineOf(target.base), gone: Boolean(gone), avg: cost.avg, bound: cost.bound, day: dayOf(cost.at), old,
      about: [cost.avg ? `Average, by the prices of ${dayOf(cost.at)}.` : "There's no average from a white base yet.", cost.avg && old && (from === league || !league ? 'The planner has changed since.' : `That was in ${from}.`), old && 'Open it to work it out again.'].filter(Boolean).join('\n'),
      spent: underWay && spent ? { ...div(spent.div), atLeast: spent.atLeast } : last ? { ...div(last.spent.div), atLeast: last.spent.atLeast } : undefined, finished: Boolean(done && last), ...saleShown(last),
      made: made.map((m) => `${dayOf(m.when)}: spent ${digits(m.spent.div)} div${m.sold === undefined ? '' : `, sold for ${digits(m.sold)} div`}`),
    };
  });
  const leagues = [...new Set([league, ...rows.map((r) => r.league)])].filter((l) => rows.some((r) => r.league === l));
  return leagues.map((name) => ({ league: name, isNow: name === league, rows: rows.filter((r) => r.league === name) }));
}

// ---- His own prices
const DAY = 86_400_000;
/** How old a price of his from that `day` is: `old` from the day after, and `says` in words. */
export function ageOf(day) {
  const days = Math.floor((Date.now() - Date.parse(day)) / DAY);
  return days > 0 ? { old: true, says: `Your price from ${days} day${days > 1 ? 's' : ''} ago.` } : { old: false, says: 'Your price from today.' };
}
/** What he gets for one of a craft: what he typed since he last sold one, or what that one went for. Nothing where he did neither. */
function sellsOf(craft) {
  const { sold, soldAs, soldOn, when } = lastSale(craft) ?? {};
  if (craft.sells) return { ...craft.sells, ...ageOf(craft.sells.asOf) };
  if (sold === undefined) return undefined;
  const { old } = ageOf(soldOn ?? when);
  return { div: sold, as: soldAs, old, says: `You sold one for this on ${dayOf(Date.parse(soldOn ?? when))}.` };
}
const ROUND = { 'At most': 'At least', 'At least': 'At most' }; // what a profit is where its cost is only known from one side
/** What one makes at what it `costs` in div: his price for its box, `typed` with how old that is, and the `profit`, which is as old as the older of the two. */
export function worthShown(craft, { costs, bound, old }) {
  const his = sellsOf(craft);
  const { sold: sells, soldIn: sellsIn } = saleShown({ sold: his?.div, soldAs: his?.as });
  const by = his && his.div - costs;
  return { sells, sellsIn, by, typed: his && { old: his.old, says: his.says }, profit: his && { n: digits(Math.abs(by)), unit: 'div', sign: by < 0 ? '−' : '+', bound: ROUND[bound], old: old || his.old } };
}
/** Each price he typed for that craft, `{ name, price, unit, old, tip }`: a base in either and anything else in chaos, `old` from the day after. */
export function pricesView({ prices: { asOf, ...prices }, since = {} }) {
  return Object.entries(prices).sort(([a], [b]) => (b === 'base') - (a === 'base')).map(([name, price]) => {
    const { old, says } = ageOf(since[name] ?? asOf);
    const { n, unit } = amountOf(price);
    return { name, price: n, unit, old, says, tip: name === 'base' ? `What one clean base costs you.\n${says}` : `${says}\nEmpty it and press Enter to go by the market.` };
  });
}

// ---- Versions
const wholeOf = (count) => digits(Math.max(1, Math.round(count)));
/** How many of it are enough, for the box on hover. A plan an earlier planner made doesn't say. */
function enoughOf({ middle, enough }) {
  if (enough === undefined) return '';
  if (!enough) return '\n4 in 5 crafts need none.';
  const half = middle && middle !== enough ? `Half of crafts use ${digits(middle)} or fewer. ` : '';
  return `\n${half}${digits(enough)} ${enough === 1 ? 'is' : 'are'} enough for 4 in 5 crafts.`;
}
/**
 * What one finished item takes, dearest first, `cost` being the price of one in chaos: the average in whole ones for what at least half of them use, with what's small together, then what
 * fewer than half need, with how often that is (`maybe`). `seldom` is what isn't worth a line, and `total` what it all comes to on average.
 */
function materialsOf(facts, base) {
  const { materials, total, chaos, craft, names } = facts;
  const { words: each } = moneyIn(facts);
  const runes = craft.runes.map((r) => names.get(`rune:${r}`));
  const all = materials.filter((m) => m.count > 0).map((m) => ({ often: m.count, ...m })).map((m) => ({
    isBase: m.base, name: m.base ? base : m.name, icon: m.base ? 'base' : iconOf(m.name), count: m.count, often: m.often, isSure: m.often >= (m.name === ASTRIDS ? SURE : HALF), sum: m.count * m.price,
    tip: `${m.base ? `White, item level ${craft.level}.\n` : ''}${each(m.price)} each${m.base && runes.length ? `, with ${runes.join(' and ')}` : ''}, ${digits(m.count)} on average.${enoughOf(m)}${m.name in facts.mine ? '\nYour own price.' : m.thin ? '\nHardly traded, so its price may be off.' : ''}`,
    cost: digits(m.price / chaos), each: m.base || COUNTED.includes(m.name) ? undefined : digits(m.price / chaos),
  })).sort((a, b) => b.sum - a.sum);
  const sure = all.filter((m) => m.isSure);
  const named = sure.filter((m, i) => i < MOST && m.sum >= total * SMALL);
  const small = sure.filter((m) => !named.includes(m));
  const maybe = all.filter((m) => !m.isSure);
  const worth = maybe.filter((m) => m.sum >= total * SMALL || (m.often >= SELDOM && m.sum / m.often >= total * PETTY));
  const line = ({ name, icon, cost, tip, each: one, isBase }) => ({ name, icon, cost, tip, each: one, isBase });
  const lines = (ms) => ms.map((m) => ({ ...line(m), count: wholeOf(m.count) }));
  const rest = small.length > 1 ? [{ name: 'Small stuff', count: '', tip: list([`${each(small.reduce((sum, m) => sum + m.sum, 0))} in all, on average.`, ...small.map((m) => `${wholeOf(m.count)} ${m.name}`)]) }] : lines(small);
  return {
    rows: [...lines(named), ...rest, ...worth.map((m) => ({ ...line(m), maybe: true, count: m.often >= HALF ? chanceOf(m.often) : `1 in ${Math.max(2, Math.round(1 / m.often))}` }))],
    seldom: maybe.filter((m) => !worth.includes(m) && m.often >= SEEN).map((m) => m.name), total: digits(all.reduce((sum, m) => sum + m.sum, 0) / chaos),
  };
}

/** What could have been used and has no price: the plan leaves it out until he gives one. */
export const unpricedIn = ({ noPrice, unpricedToo, jewel }) => [...new Set([...noPrice, ...unpricedToo, ...(jewel?.noPrice ?? [])])];

/** The costs of a solved craft: `avg` and `most`, whether it's `atMost`, what's on hover and what's amber beside it. */
export function costsOf(facts) {
  const { total, eighty, played, bound, range, solved: { plan }, chaos, div } = facts;
  const { inDiv, words } = moneyIn({ div, chaos });
  const tip = [
    'Everything included: bases, misses and leftovers.', 'The odds are community estimates.',
    ...(range ? [`If they're off, it's ${words(range.low)} to ${words(range.high)}.`] : []),
    ...(played ? [`Played out ${plan.plays.toLocaleString('en-GB')} times on the real affix list. The shortcut said ${words(total)}.`] : []),
  ];
  return {
    avg: inDiv(played?.cost ?? total), most: inDiv(played?.eighty ?? eighty), bound: { exact: '', upper: 'At most', lower: 'At least' }[bound], tip: list(tip),
    marks: [...(plan.ranOut ? ['The engine stopped before it was sure, so there may be a cheaper way.'] : []), ...warned(facts).filter((l) => !l.startsWith('The engine stopped before'))],
  };
}

/** What a plan that sockets Astrid's Creativity says of that: on how many finished items, if not on all, and how much more it costs with the socket kept `free`, if it can be made that way. */
function socketOf({ socket, total, div, chaos }) {
  if (!socket) return undefined;
  const { share, free, rough, both, anyway } = socket;
  const why = both ? `${both.map(plain).join(' and ')} are both crafted, and only this makes room for two.` : 'It makes room for a second crafted affix.';
  return { often: share < SURE ? chanceOf(share) : undefined, tip: list([`${ASTRIDS} goes in when a step says so.`, why, "It stays in, so that socket is gone.", ...(anyway ? ['You asked for the socket to stay free. Cross one of those two off for that.'] : [])]), free: free > total ? { ...moneyIn({ div, chaos }).inDiv(free - total), sign: '+', rough } : undefined };
}

/** How many bases one takes and how long that is, on average. Nothing for a plan from before that was counted. */
function paceOf({ takes, materials }) {
  if (takes === undefined) return {};
  const base = materials.find((m) => m.base);
  return { bases: { n: wholeOf(base.count), tip: `White ones, on average.${enoughOf(base)}` }, takes: { says: howLong(takes), tip: `On average, at ${TIMED}.\nThat's without ${UNTIMED}.` } };
}
const plusOr = (x, says) => `${x < 0 ? '−' : '+'}${says(Math.abs(x))}`;
const someBases = (n) => `${digits(n)} ${digits(n) === '1' ? 'base' : 'bases'}`;
/** How much longer one takes, and how many more bases, leaving out what's nothing: "−14 min", "−15 bases". */
const inTime = (seconds, bases) => [...(Math.abs(seconds) < 1 ? [] : [plusOr(seconds, howLong)]), ...(Math.abs(bases) < 0.05 ? [] : [plusOr(bases, someBases)])];
/** A plan next to the cheapest, by what each was worked out to: "+1.7 div, −14 min, −15 bases". */
function besides(facts, cheapest) {
  const { cost, seconds, bases, isSame } = nextTo(facts.solved.plan, cheapest.solved.plan);
  const { words } = moneyIn(facts);
  return isSame ? 'Same plan as Cheapest.' : `${[plusOr(cost, words), ...inTime(seconds, bases)].join(', ')} next to Cheapest.`;
}
/**
 * The version on the page at each time setting: a tab for each, with what it comes to or `isNone` where it isn't worked out. `timing` is the one that's being worked out. `dear` says what's wrong with one that's over the budget, in the
 * words of the other tabs.
 */
export function timesView(times, { on, timing, dear = () => undefined }) {
  return TIMES.map((time) => {
    const { facts, error } = times[time] ?? {};
    const cheapest = times[CHEAPEST]?.facts;
    const over = facts && dear(facts);
    const { avg } = facts ? costsOf(facts) : {};
    const { bases, takes } = facts ? paceOf(facts) : {};
    const says = facts ? time === CHEAPEST ? 'The cheapest way there is.' : cheapest ? besides(facts, cheapest) : 'Click Cheapest to see it next to that.' : error ? `No answer. ${error}` : timing === time ? 'Working it out.' : 'Click to work it out.';
    return { time, name: TIME_NAMES[time], on: time === on, avg, takes: takes?.says, bases: bases && `${bases.n} ${bases.n === '1' ? 'base' : 'bases'}`, isNone: !facts, isTiming: timing === time, amber: Boolean(over || (error && !facts)), tip: [says, over].filter(Boolean).join('\n') };
  });
}

/** The Versions window for a solved craft. `name` is what the item's base is called, and `lesser` which version of the item it is, if it's one of several. */
export function versionView(facts, data, name, lesser) {
  const { locked } = facts.solved.plan;
  return { name, about: `Item level ${facts.craft.level}`, rows: targetRows(facts.craft, data, lesser), ...costsOf(facts), ...paceOf(facts), dead: locked >= RARE ? chanceOf(locked) : undefined, socket: socketOf(facts), materials: materialsOf(facts, name), unpriced: unpricedIn(facts), buy: facts.trade.link };
}

/** The ways on from a pasted item, and which one is `open`: the plan's own first, then others with how much `more` each costs, and a new base last. Where his time counts the plan's own is the best for both, so another can cost less and take longer. `cards` are their first moves, `card` is the cheapest's, and `known` are the lines he pasted. `apart` is why a new base isn't for the craft he saved, if it isn't: the plan is made for what he holds. */
export function routesView(facts, cards, open, apart, known) {
  const { inDiv } = moneyIn(facts);
  const best = (facts.time ?? CHEAPEST) === CHEAPEST ? 'cheapest' : 'best';
  const longer = ({ seconds, bases }) => { const { plan } = facts.solved; const by = best === 'best' ? inTime(seconds - plan.seconds, bases - plan.overs.times) : []; return by.length ? `\n${by.join(', ')} next to the first.` : ''; };
  const { avg, most, bound, marks } = costsOf(facts);
  const own = () => ({ card: cardView(cards[0], facts, facts.solved.plan.now?.instead, known), avg, most, bound, marks });
  const other = (o, card) => ({
    card: cardView(card, facts, undefined, known), fresh: o.fresh, avg: inDiv(o.total), most: inDiv(o.eighty), bound: o.fresh && apart.length ? 'At least' : undefined,
    marks: o.fresh && apart.length ? [`${apart.join(' ')} It's worked out properly once you start it.`] : o.unproven.map(unprovenLine),
    tip: `${o.fresh ? `Puts this one aside and starts clean.\nA white base is included, item level ${facts.craft.level}.` : `Starts with this move once, then goes the ${best} way from there.`}${longer(o)}`,
  });
  const [cheapest] = facts.waysOn;
  const { instead } = facts.solved.plan.now ?? {};
  const isRefused = (w) => w.own && instead && !instead.use; // and nothing does its job, so it lands nothing
  const isMore = (w) => inDiv(w.total - cheapest.total).n !== '0';
  const ways = facts.waysOn.map((w, i) => ({ ...(w.own ? own() : other(w, cards[i])), hit: isRefused(w) ? undefined : hitOf(cards[i]), ...(i ? { more: isMore(w) ? { ...inDiv(w.total - cheapest.total), sign: w.total < cheapest.total ? '−' : '+' } : undefined } : { tip: `${title(best)} from here.` }) }));
  const isAlike = (a, b) => a !== b && a.card.name === b.card.name && a.card.plus === b.card.plus;
  return { card: ways[0].card, open, ways: ways.map((w) => ({ ...w, note: ways.some((x) => isAlike(w, x)) ? w.card.note : undefined })) }; // where two would read the same
}

// ---- One move at a time
/** What a mark that's left closed is put on: "+6 to Strength becomes a closed mark", or which side it's on where what he pasted doesn't say which affix it can only be. */
function closesOver({ move }, known) {
  const what = /mark (.+), leave it closed$/.exec(move)?.[1] ?? 'an affix';
  const [, side] = /^any unwanted (prefix|suffix)$/.exec(what) ?? [];
  const could = side ? known?.[side === 'prefix' ? 0 : 1].filter((l) => l.kind === 'junk' && !l.fractured) ?? [] : [];
  return `${could.length === 1 ? could[0].text : side ? `A ${side} you don't want` : title(what.replace(/\bmod\b/, 'affix'))} becomes a closed mark`;
}
/** What a step says that brought nothing. */
export const MISS = 'miss';
const ROLL = /\d[\d.,]*%?(?: to \d[\d.,]*%?)?/; // the number an affix has
/** A roll of something he wants that's too low, by the number it had to be: "Strength under 28". */
export function tooLow(label) { const [least] = ROLL.exec(plain(label)) ?? []; const word = wordOf(label); return least ? `${word} under ${least}` : `A low ${word}`; }
/** What a miss did to how many there are on each side. */
const MOVED = { '1,0': 'Another prefix', '0,1': 'Another suffix', '1,1': 'One of each', '2,0': 'Two other prefixes', '0,2': 'Two other suffixes', '-1,0': 'A prefix went', '0,-1': 'A suffix went' };
/** What's different about an item that landed nothing, for him to stop at. */
function lookNow({ empty, full, bothOpen, green, freed, taken }) {
  const count = (n, side) => `${n || 'no'} ${side}${n === 1 ? '' : 'es'}`;
  if (freed) return `${[...new Set(freed.map((l) => `the low ${wordOf(l)}`))].join(' and ')} went`;
  if (green) return green === 'came' ? 'a green affix is on it' : 'the green affix went';
  if (empty) return bothOpen ? 'both sides have room now' : `a ${empty[0]} is empty now`;
  if (full) return full.length > 1 ? 'both sides are full now' : `the ${full[0]}es are full now`;
  return `it has ${count(taken[0], 'prefix')} and ${count(taken[1], 'suffix')} now`;
}
/**
 * What a result brings, each in a `word` too and with whether it's good: "+31% to Cold Resistance", "Cold went". One that's neither says nothing of it: nothing he wants came or went. A roll that's
 * too `low` is neither.
 */
export function bringsOf(r, card, known) {
  const better = r.finished || r.toGo <= card.was; // a resistance that's only good for a Flux can still be a step back. One he asked for is always good, and what it cost him is named beside it
  const further = better ? undefined : 'Still further from done than before.';
  const said = (text, tip, word = wordOf(text)) => ({ text: plain(text), word, good: better, tip: [tip, further].filter(Boolean).join('\n') || undefined });
  const took = (label, tip) => ({ text: `${wordOf(label)} went`, word: `−${wordOf(label)}`, good: false, tip: [plain(label), tip].filter(Boolean).join('\n') });
  const makes = r.makes?.length === 1 ? `a Flux makes it ${wordOf(r.makes[0])}` : 'for a Flux';
  const good = [...(r.room ? [said(`Room for a third ${r.room}`, undefined, 'Room')] : []), ...r.lands.map((l) => ({ ...said(l, countsFrom(l)), good: true })), ...r.nearer.map((l) => ({ ...said(l, `${plain(l)}\nNot one you asked for. A Flux turns it into one you want.`), text: `${wordOf(l)} (${makes})` })), ...r.locks.map((l) => said(`${l} is fractured`, 'It stays for good.', wordOf(l)))];
  const isSwapped = (l) => r.loses.includes(l) && Boolean(r.low?.includes(l)); // one he had came back too low
  const low = (r.low ?? []).filter((l) => !isSwapped(l)).map((l) => ({ text: tooLow(l), word: `${wordOf(l)} too low`, low: true, tip: `You need ${plain(l)}.` }));
  const bad = [...(r.dead ? [{ text: 'Dead fracture', word: 'Dead fracture', good: false, tip: 'A fractured affix keeps one you want off for good.' }] : []), ...r.loses.map((l) => (isSwapped(l) ? { ...took(l, 'A worse roll of it took its place.'), text: `${tooLow(l)} now` } : took(l))), ...r.farther.map((l) => took(l, 'Not one you asked for. A Flux would have turned it into one you want.'))];
  if (good.length + low.length + bad.length) return [...good, ...low, ...bad];
  if (r.finished) return [{ text: 'Finished', word: 'Finished', good: true }];
  if (card.first || r.socketed) return [{ text: "It's in the socket", word: 'Socketed', good: true }];
  if (card.over) return [{ text: 'Got a new base', word: 'New base', good: true }];
  const neither = (text, tip, word = 'cleared') => [{ text, word, good: better || undefined, tip }];
  if (r.marks > 0) return neither(closesOver(card, known), "It keeps its slot until you reforge. Then it's a new affix, and fractured.", 'marked');
  if (r.isMarked) return neither('The Mark is on', 'The next bone turns it into a green affix, one of three to pick from.', 'marked');
  const missed = (text, tip) => [{ text, word: MISS, tip }];
  if (r.now) return missed(`Nothing you want, but ${lookNow(r.now)}`);
  if (r.cleared && TAKES_OFF.test(card.move)) return neither('The green affix is gone');
  const [before, after] = [card.item.junk, r.junk ?? card.item.junk].map(([least, most]) => least + most);
  if (r.moved) return after < before ? neither(MOVED[r.moved.join()]) : missed(MOVED[r.moved.join()]);
  if (!r.over && after < before) return neither("One you don't want is gone");
  if (!r.over && after === before && r.marks < 0) return neither('A closed mark is gone');
  return missed(r.chance >= SURE ? 'Done' : 'Something else', r.chance >= SURE ? undefined : 'Nothing you want came or went.');
}

/** One answer: what he got, in so many words, and on hover what comes next and what it leaves to pay. */
function resultView(r, card, { money: { words }, names, div, known }) {
  const brings = bringsOf(r, card, known);
  const next = r.finished ? undefined : r.over ? NEW_BASE : r.next && nextOf(r.next, names);
  const change = card.over || card.first || r.finished ? undefined : changeIn(r.toGo - card.was, div);
  const then = r.finished ? 'Then it\'s finished.' : next ? `Next: ${next.name}` : 'Next: that hangs on how it looks.';
  const left = r.finished || card.first ? undefined : `${words(r.toGo)} to go${change ? `, ${change.n} ${change.unit} ${change.sign === '−' ? 'less' : 'more'}` : ''}`;
  return {
    chance: chanceOf(r.chance), share: r.chance * 100, brings, good: Boolean(r.finished) || brings.some((b) => b.good && b.word !== MISS && b.word !== 'cleared'), bad: brings.some((b) => b.good === false), finished: Boolean(r.finished),
    next, tip: [...brings.map((b) => b.tip), then, left].filter(Boolean).join('\n'),
  };
}

// ---- Which of these is it
const PLACES = { mark: ['The Mark', "The Mark of the Abyssal Lord."], closed: ['Closed mark', "What's under it can't be seen until you reforge."], green: ['Green one', "Desecrated, and you don't want it."], locked: ['Something else', "Fractured, and you don't want it."] };
/** One place on a side of a small item: what it says, and what sort of thing it is. */
function placeView({ kind, labels = [], green, crafted, fractured }) {
  const word = [...new Set(labels.map(wordOf))].join(' or ');
  const named = { got: word, low: `${word}, too low`, other: word }[kind] ?? PLACES[kind][0];
  const says = [green && 'green', crafted && 'crafted'].filter(Boolean);
  return { kind, text: `${named}${says.length ? ` (${says.join(', ')})` : ''}`, fractured: Boolean(fractured || kind === 'locked'), tip: PLACES[kind]?.[1] ?? labels.map(plain).join('\n') };
}
/** The small items he picks from where the next move hangs on how his looks: what's in each place on the sides that matter. The rune socket is there where that's what matters. `vague` is one where only the item itself can say, and `rest` how often it's none of them. */
export function looksView(looks) {
  const sideView = (type, side) => {
    const [least, most] = side.junk;
    const places = [...side.named.map(placeView), ...Array.from({ length: least }, () => ({ kind: 'junk', text: 'Something else' })), ...Array.from({ length: most - least }, () => ({ kind: 'maybe', text: 'Maybe another' }))];
    return { name: `${title(type)}es`, places: [...places, ...Array.from({ length: Math.max(0, side.holds - places.length) }, () => ({ kind: 'none', text: 'Empty' }))] };
  };
  const shown = looks.slice(0, MOST_LOOKS);
  const rest = 1 - shown.reduce((sum, l) => sum + l.chance, 0);
  return { rest: rest >= 0.005 ? chanceOf(rest) : undefined, items: shown.map((l, look) => ({ look, rarity: l.rarity, vague: Boolean(l.vague), chance: chanceOf(l.chance), sides: [...['prefix', 'suffix'].flatMap((type) => (l[type] ? [sideView(type, l[type])] : [])), ...(l.rune === undefined ? [] : [{ name: 'Rune socket', places: [l.rune ? { kind: 'got', text: ASTRIDS } : { kind: 'none', text: 'Empty' }] }])] })) };
}
const MOST_LOOKS = 6; // more than that is no quicker than copying it

/** What the odds count on, a line each with the rest on hover. */
export function countsOn(card, { plan, money }) {
  const lines = [];
  const say = (text, tip) => lines.push({ text, tip });
  if (SOCKETS.test(card.move)) say('Takes a rune socket', "No socket yet? An Artificer's Orb first.");
  if (card.keepsOne) say('Keep whichever is best below', "A bone offers three. The odds count on you keeping the one that's cheapest to finish from: one you want if it's there, or else the easiest to get rid of.");
  if (card.reroll !== undefined) say(card.reroll === Infinity ? 'Reroll unless one is wanted' : `Reroll if the best has over ${money.words(card.reroll)} to go`, 'Omen of Abyssal Echoes lets you reroll the three once.');
  if (/Omen of Whittling/.test(card.move)) say('Takes the lowest-level affix', "Even if it's one you want. The plan knows every level. If you're not sure which goes, paste the item.");
  const words = (texts) => texts.map((t) => plain(t).replace(/^[^a-z]*/i, '').replace(/#/g, '…')).join(' or ');
  for (const k of plan.keptOff ?? []) if (card.move.startsWith(k.name)) say(`Refused with ${words(k.by)} on it`, `An item holds one of a kind. Paste the item, and the planner says what to use instead.`);
  for (const b of plan.blockers ?? []) if (card.move.startsWith(b.name)) say(`Refused with ${words(b.by)} fractured`, 'Paste the item, and the planner says what to use instead.');
  return lines;
}

/** The move the game would refuse on the very item he pasted, put right: another that clears the same place, or something to take off first. */
function instead(card, { by, use, clears, fractured }) {
  const why = { text: `${short(card.move)} would be refused`, tip: `It has ${plain(by).replace(/#/g, '…')} on it, and an item holds one of a kind.` };
  if (clears) return { ...card, move: `${use} · removes the desecrated mod`, why };
  return { ...card, move: use ?? 'Start over', results: [], rest: 1, why: { ...why, tip: `${why.tip}${use ? ' Take something off first, then paste it again.' : fractured ? ' It\'s fractured, so start on a new base.' : ' Nothing here takes it off, so start on a new base.'}` } };
}

/** What each thing a move uses costs. A plan for an item that turned out finished has no `materials`, and the last card is still there for a moment. */
function pricesOf(move, { names, materials = [], craft, sheet }, { words }) {
  const price = new Map([...materials.map((m) => [m.name, m.price]), ...craft.runes.map((r) => [names.get(`rune:${r}`), priceAt(sheet, `rune:${r}`)])]);
  return list(namedIn(move, names).map((name) => (price.get(name) > 0 ? `${name}: ${words(price.get(name))}` : name))) || undefined;
}

const REFORGE = /^reforge the closed marks$/i;
const HOW = /^(Mark|Socket) /; // what to put it on, which what it does leaves out
/** Why this move: what each one you use can land and take, and how often. One that can't do either says what it's for by what comes after it. */
export function whyOf({ lands = [], loses = [], then, over }, names) {
  const some = (all, good) => all.filter(([, chance]) => chance >= 0.0005).map(([label, chance]) => ({ text: `${good ? '' : 'loses '}${wordOf(label)} ${chanceOf(chance)}`, good, tip: `${plain(label)}\nFor each one you use.` }));
  if (lands.length || loses.length) return [...some(lands, true), ...some(loses, false)];
  return !over && then ? [{ text: `Then ${moveNamed(then, names).name}`, tip: `It can't land one you want by itself. What does is next:\n${nextOf(then, names).name}` }] : [];
}
/** One card: the move, what can come of it, and where that leaves him. `known` are the lines he pasted. */
export function cardView(card, facts, swap, known) {
  const { names, solved: { plan }, div, chaos } = facts;
  const money = moneyIn({ div, chaos });
  if (card.finished) return { finished: true };
  const mine = swap ? instead(card, swap) : card;
  const named = { ...moveNamed(mine.move, names), ...(card.first && { note: 'Socket it in the base first' }) };
  const does = (card.first ? mine.move.split(' + ') : [mine.move]).map((move) => doesOf(move, { open: card.item.open, isMarked: Boolean(card.item.abyssalMark) }));
  const isAsked = mine.results.length > 0 && !(mine.results[0].chance >= SURE);
  return {
    asks: card.repeats ? 'Keep using it until you see one of these' : isAsked ? 'What did you get?' : undefined, why: isAsked && !card.repeats && mine.lands?.length ? [] : whyOf(mine, names), // on its answers already
    ...named, does: does.filter(Boolean).join('. '), ...(HOW.test(named.note) && { how: named.note }), cost: card.first ? undefined : money.inChaos(card.cost), about: pricesOf(mine.move, facts, money) ?? (card.over ? 'Start again on a clean white one.' : REFORGE.test(mine.move) ? 'One reforge opens every closed mark.\nEach becomes a new affix, fractured. After it no Hide or Fracturing Orb works.' : undefined), repeats: card.repeats ? digits(card.uses) : undefined, lines: [...(mine.why ? [mine.why] : []), ...(card.over && plan.drop ? [{ text: 'Not worth saving', tip: plan.drop }] : []), ...countsOn(mine, { plan, money })],
    results: mine.results.map((r) => resultView(r, card, { money, names, div, known })), rest: mine.rest >= 0.005 ? chanceOf(mine.rest) : undefined, toGo: money.inDiv(card.toGo), closed: card.item.closed.prefixes + card.item.closed.suffixes > 0,
  };
}

/** The first thing a craft can need: runes that have to be in the base before what he wants can land. What they cost is in what a base costs. */
const firstCard = ({ craft, names }, card, at) => ({ move: craft.runes.map((r) => names.get(`rune:${r}`)).join(' + '), first: true, cost: 0, uses: 1, repeats: false, toGo: card.toGo, was: card.toGo, item: card.item, rest: 0, results: [{ chance: 1, lands: [], nearer: [], locks: [], loses: [], farther: [], toGo: card.toGo, next: card.move, at }] });

export const openingCard = (facts, card, at) => (!card.finished && !card.over && card.item.rarity === 'normal' && facts.craft.runes.length > 0 ? firstCard(facts, card, at) : card);

/** The last thing a craft can need: a rune that turns what's on it. */
export const lastCard = ({ last, lastCost }, item) => ({ move: last.name, cost: lastCost, uses: 1, repeats: false, toGo: lastCost, was: lastCost, item, rest: 0, results: [{ finished: true, chance: 1, lands: [], nearer: [], locks: [], loses: [], farther: [], toGo: 0 }] });

// ---- What a saved craft is after
export const targetsOf = (target, data) => (target ? wantedIn(target, data) : []);
export const wantsOf = (target, data) => targetsOf(target, data).map((t) => modLabel(data.mods.get(t.modId), t.tierDisplay, isJewel(data.bases.get(target.base))));
/** The item it asks for, for one whose text wasn't kept. Each line is the least of its tier, and with what it's called in the craft he can change it like one he pasted. */
export function wantedItem(target, data) {
  const base = data.bases.get(target.base);
  const { prefix, suffix } = roomsOf(base).rare;
  const rowsOf = ([name, tier]) => { const one = { ...target, want: { [name]: tier } }; const wants = wantsOf(one, data); return targetsOf(one, data).map((t, i) => { const mod = data.mods.get(t.modId); return { ...t, want: name, lines: [mod.tiers.length > 1 ? leastOf(mod, t.tierDisplay) : wants[i]] }; }); };
  return { baseId: target.base, baseName: base.name, level: target.level, rarity: 'rare', limits: { prefixes: prefix, suffixes: suffix }, rows: Object.entries(target.want).flatMap(rowsOf) };
}
