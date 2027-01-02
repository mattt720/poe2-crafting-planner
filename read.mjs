// Reads what it's given: a craft file, or an item pasted from the game. Everything that could be mistyped or misread stops here,
// with a sentence saying what to do about it.
import * as E from './engine/engine.mjs';
import { rollsAs } from './fluxes.mjs';
import { fromPob, isPob } from './pob.mjs';
import { TIMES } from './pace.mjs';
import { APART } from './rules.mjs';
import { isJewel, isLordsMark, modLabel, placesOf, vialsFor } from './solve.mjs';

const LOCKS = ['forgemark', 'forgemark_greater', 'forgemark_perfect', 'fracture']; // the engine's steps that fracture a modifier
const NOT_NAMED = ['OmenofSinistralCrystallisation', 'OmenofDextralCrystallisation']; // their text names alloys and essences, not the emotions that do the same to a jewel
const CONTEMPT = 'Potent Liquid Contempt';
/** The rune that lets an item hold a second crafted modifier. The plan says when it goes in, so it's never among the `runes` a base starts with. */
export const ASTRIDS = "Astrid's Creativity";
/** What has no rune socket, and what can have two: body armour and two-handed weapons. The rest of armour and weapons have one. None of our data says, so that's from poe2wiki.net's "Augment socket" (1 January 2027), and two guides agree. */
const [NO_SOCKET, TWO_SOCKETS] = [/^(Rings|Amulets|Belts|Quivers|Jewels|Tablets)$/, /^(Body_Armours|Bows|Crossbows|Quarterstaves|Staves|Talismans|TwoHand_\w+)$/];
export const socketsOn = ({ category }) => (NO_SOCKET.test(category) ? 0 : TWO_SOCKETS.test(category) ? 2 : 1);
const title = (word) => word[0].toUpperCase() + word.slice(1);
const CLOSED_MARK = "If that's a closed Forgemark, I can't work from an item with one on yet, because nobody has shown me how one reads. Send the whole paste to Claude.";
const NOT_BASIC = "I can't price a Time-Lost or Timeless jewel. I only do the four basic ones: Ruby, Emerald, Sapphire and Diamond.";
const FIELDS = ['name', 'base', 'level', 'want', 'others', 'runes', 'avoid', 'time', 'fracturedJunk', 'astrid', ...Object.values(APART).map((a) => a.field), 'then', 'myPrices'];

/** Whether a modifier's header has no line of its own: the game's data gives a closed Forgemark no text, so it could read like that. */
const emptyHeader = (text) => { const lines = text.trimEnd().split(/\r?\n/).map((l) => l.trim()); return lines.some((l, i) => /^\{ .*Modifier\b.*\}$/.test(l) && /^($|\{|-{4,})/.test(lines[i + 1] ?? '')); };

/** Of the modifiers a line could be, the only one with the range printed beside its roll, like "8(4-8)%". */
function byRange(row, text, data) {
  const line = text.split('\n').find((l) => /\d\(/.test(l) && l.replace(/\([^)]*\)/g, '').trim() === row.lines[0]);
  const left = line ? row.modIds.filter((id) => data.mods.get(id).tiers.some((t) => t.ranges.some(([a, b]) => line.includes(`(${a}-${b})`)))) : [];
  return left.length === 1 && left[0] !== row.modId ? left[0] : undefined;
}

/** Whether a jewel shows bigger numbers than it rolled, with these worked in, so that neither roll nor range has to fit. */
const isBoosted = (text) => /^Item Class: .*Jewel/m.test(text) && /^Quality \(|increased Effect of (Prefixes|Suffixes)/m.test(text);

/** The same, by the name in its header. */
function byName(row, text, data) {
  const lines = text.split('\n').map((l) => l.replace(/\([^)]*\)/g, '').trim());
  const at = lines.findIndex((l, i) => l === row.lines[0] && /^\{ Desecrated /.test(lines[i - 1]) === Boolean(row.desecrated)); // a rolled one can read the same
  const name = /Modifier "([^"]+)"/.exec(lines[at - 1] ?? '')?.[1];
  return row.modIds.find((id) => data.mods.get(id).source !== 'perfect_essence' && data.mods.get(id).tiers.some((t) => t.name === name));
}

/** A jewel's line that says bigger numbers than it rolled, and could be a desecrated modifier or a rolled one, with nothing to tell which. */
const boostedEither = (row, text, data) => isBoosted(text) && row.desecrated && new Set(row.modIds.map((id) => data.mods.get(id).source === 'desecrated')).size > 1 && !byName(row, text, data);

/**
 * The engine's reading. A Bloodmark can read like a desecrated modifier (2% to maximum Block chance is either), and then the
 * modifier's header says which. A desecrated one can read like a rolled one, and then its range does.
 */
function parsed(text, data, { modId, tier, split }) {
  const chosen = { split: new Set(split), modId: new Map(Object.entries(modId ?? {})), tier: new Map(Object.entries(tier ?? {})) };
  const item = E.readPastedItem(data, text, chosen);
  const isMark = (id) => data.mods.get(id).source === 'bloodforged';
  const either = item?.advanced ? item.rows.filter((r) => !r.modId && r.modIds.some(isMark)) : [];
  const ranged = (item?.rows ?? []).filter((r) => r.modIds.length > 1 && !either.includes(r)).map((r) => [r.key, [isBoosted(text) ? byName(r, text, data) : byRange(r, text, data)]]).filter(([, [id]]) => id);
  const which = [...either.map((r) => [r.key, r.modIds.filter((id) => isMark(id) !== r.desecrated)]).filter(([, left]) => left.length === 1), ...ranged];
  return which.length ? E.readPastedItem(data, text, { ...chosen, modId: new Map([...which.map(([key, [id]]) => [key, id]), ...chosen.modId]) }) : item;
}

/** What the game puts after a modifier that has no roll. The engine takes it for part of the modifier. */
const UNSCALABLE = / — Unscalable Value[ \t]*$/gm;
/** What it says at the bottom of every jewel. */
const SOCKETING = /^Place into an allocated Jewel Socket.*$/gm;

/** What a line that could be more than one thing could be: `{ key, line, options }`, each option with what to `choose` for it. A tier is asked for once it's clear which modifier it is. */
function choicesFor(row, data) {
  const line = row.lines.join(' / ');
  if (row.canSplit) return { key: row.key, line, options: [{ says: 'One modifier', choose: { whole: [row.key] } }, { says: `${row.lines.length} modifiers`, choose: { split: [row.key] } }] };
  const labels = row.modId ? row.tiers.map((t) => ({ says: `T${t.display}`, choose: { tier: { [row.key]: t.display } } }))
    : row.modIds.map((id) => { const { source, type } = data.mods.get(id); return { says: `${title({ normal: 'rolled', bloodforged: 'Bloodmark', desecrated: 'desecrated', rune: 'from a rune' }[source] ?? 'crafted')} ${type}`, choose: { modId: { [row.key]: id } } }; });
  return { key: row.key, line, options: labels };
}

/** The same item with what he answered to `choicesFor` added to what he'd answered before. */
export const withChoice = (choices, { split = [], whole = [], modId, tier }) => ({ split: [...(choices.split ?? []), ...split], whole: [...(choices.whole ?? []), ...whole], modId: { ...choices.modId, ...modId }, tier: { ...choices.tier, ...tier } });

/**
 * A pasted item, from the game or from Path of Building, or why it can't be used. `choices` is what he said a line is, where it could be more than one
 * thing, and the item's `level` where the text has none. If that's all that's missing, the error has it: `unclear` and `noLevel`.
 */
export function readItem(pasted, data, choices = {}) {
  if (/^Rarity: Unique\s*$/im.test(pasted)) throw new Error("That's a unique. Paste a rare or magic item.");
  const text = (isPob(pasted) ? fromPob(pasted, data, choices) : pasted).replace(UNSCALABLE, '').replace(SOCKETING, '');
  if (/\bTime-Lost\b|^Timeless /m.test(text)) throw new Error(NOT_BASIC);
  const found = parsed(text, data, choices);
  if (!found) throw new Error("That isn't an item copied from the game. Hover it and press Ctrl+Alt+C.");
  const item = { ...found, level: found.level ?? choices.level };
  if (/^Rarity: Normal\s*$/im.test(text)) throw new Error("That's a white item, so it has no modifiers to aim for or to save. Put what you want in a craft file instead.");
  const detailed = /^\{ .*Modifier/m.test(text); // Ctrl+Alt+C names each modifier. A plain copy can run two into one.
  const linesOf = (test) => item.rows.filter(test).map((r) => r.lines.join(' / '));
  const boosted = linesOf((r) => boostedEither(r, text, data));
  const isUnclear = (r) => (!E.isSettled(r) || (r.canSplit && !detailed && !choices.whole?.includes(r.key))) && !boostedEither(r, text, data);
  const unclear = linesOf(isUnclear);
  const trouble = [...item.problems, ...boosted.map((l) => `"${l}" could be a desecrated modifier or a rolled one. Its number includes the jewel's quality or its Effect of Prefixes or Suffixes, so I can't tell which. Copy it with Ctrl+Alt+C, which names it.`), ...(item.level ? [] : ['It has no item level.']), ...item.unresolved.map((l) => `I don't know the modifier "${l}".${/forgemark|unfinished|unrevealed|reforg/i.test(l) ? ` ${CLOSED_MARK}` : ''}`),
    ...(emptyHeader(text) ? [`It has a modifier with nothing written under it. ${CLOSED_MARK}`] : []),
    ...(unclear.length ? [`This could be more than one modifier or tier: ${unclear.join('; ')}. Copy the item with Ctrl+Alt+C, which says which.`] : [])];
  if (trouble.length) {
    const asks = { unclear: item.rows.filter(isUnclear).map((r) => choicesFor({ ...r, canSplit: r.canSplit && !detailed && !choices.whole?.includes(r.key) }, data)), noLevel: !item.level };
    const askable = trouble.length === (asks.noLevel ? 1 : 0) + (unclear.length ? 1 : 0) && asks.unclear.every((u) => u.options.length > 1);
    throw Object.assign(new Error(trouble.join('\n')), askable && asks);
  }
  // What a Contempt puts on is always fractured, whether or not the text says so.
  const contempt = (modId) => { const { room } = data.mods.get(modId); return room && isJewel(data.bases.get(item.baseId)) && { room, fractured: true, crafted: true }; };
  const [, own, under] = /^Rarity: Rare\s*\n(.+)\n(.+)/m.exec(text) ?? [];
  const itsName = under?.includes(item.baseName) ? own.trim() : undefined;
  return { ...item, ...(itsName && { itsName }), rows: item.rows.map((r) => ({ ...r, want: wantName(r.modId, data), ...contempt(r.modId) })) };
}

const CORRUPTED = /^(Twice )?Corrupted[ \t]*$/gm;
/**
 * The item he's aiming for. That one may be `corrupted`, because the plan makes it before that. One he holds may not. What a Lesser to Greater Essence put on it is as good
 * rolled at the same tier, so that's what it asks for, and the plan may still use the Essence. A craft kept from before that `asked` for the Essence's own goes on doing so.
 */
export function readTarget(pasted, data, choices, asked = {}) {
  const item = readItem(pasted.replace(CORRUPTED, ''), data, choices);
  return { ...item, rows: item.rows.map((r) => (r.want in asked ? r : { ...r, ...rolledLike(r, item.baseId, data) })), corrupted: isCorrupted(pasted) };
}
/** The modifier that rolls with the same numbers as this one from an Essence, and at which tier, if there is one. */
function rolledLike(row, baseId, data) {
  const { source, type } = data.mods.get(row.modId);
  if (source !== 'essence') return undefined;
  const [same] = data.bases.get(baseId).pools.normal[`${type}es`].map((modId) => ({ modId, tierDisplay: E.heldTierOf(data, [row], modId) })).filter((m) => m.tierDisplay !== undefined);
  return same && { ...same, want: nameOf(same.modId) };
}
export const isCorrupted = (pasted) => pasted.search(CORRUPTED) >= 0;

/** The white base in that text: `{ baseId, baseName, level, rows }`, with nothing on it. */
export function readWhite(pasted, data, choices = {}) {
  const item = parsed((isPob(pasted) ? fromPob(pasted, data, choices) : pasted).replace(SOCKETING, ''), data, choices);
  if (!item) throw new Error("That isn't an item copied from the game. Hover it and press Ctrl+Alt+C.");
  if (!data.bases.has(item.baseId)) throw new Error("I don't know that base.");
  if (isCorrupted(pasted)) throw new Error("That one is Corrupted, so nothing can be crafted on it.");
  const level = item.level ?? choices.level;
  if (!level) throw Object.assign(new Error('It has no item level.'), { unclear: [], noLevel: true });
  return { baseId: item.baseId, baseName: item.baseName, level, rarity: 'normal', limits: item.limits, rows: [] };
}

/** An item he's partway through, as the engine takes it. */
export function heldItem(item, craft) {
  if (item.baseId !== craft.baseId) throw new Error(`Your ${item.baseName} is "${item.baseId}", but this craft is for "${craft.baseId}". ${rollsAs(item.baseId) === rollsAs(craft.baseId) ? "They don't hold the same number of prefixes and suffixes" : 'Different modifiers roll on each'}, so set "base" in the craft file to match, or pick the right file.`);
  const { prefixes, suffixes, dropped } = E.itemModsFrom(item);
  if (dropped) throw new Error(`I read more modifiers than that item can hold, so I've misread one. Copy it with Ctrl+Alt+C.`);
  const mark = item.rows.find((r) => isLordsMark(r.modId));
  if (mark && !item.advanced) throw new Error(`Your item has "${mark.lines.join(' / ')}" on it, and a plain copy doesn't say whether that's a prefix or a suffix. Copy it with Ctrl+Alt+C, which does.`);
  const twice = item.rows.find((r, i) => item.rows.findIndex((x) => x.modId === r.modId) < i);
  const turned = item.skipped.some((s) => s.kind === 'rune' && s.lines.some((l) => /^(when socketed, )?transforms all .* modifiers .*to equivalent /i.test(l)));
  if (twice || turned) throw new Error(`An Aldur rune has already been in your item${twice ? `: it has "${twice.lines.join(' / ')}" twice or more` : ''}. I can only plan what comes before that.`);
  if (item.level !== craft.level) throw new Error(`Your item is item level ${item.level}, but this craft is for ${craft.level}. Which modifiers can roll depends on it, so set "level" in the craft file to ${item.level}.`);
  return { baseId: item.baseId, level: item.level, rarity: item.rarity, prefixes, suffixes, runes: item.runes, room: item.rows.find((r) => r.room)?.room };
}

export const readBack = (item) => `${item.rarity} ${item.baseName}, item level ${item.level}, ${item.runes?.includes(E.ASTRIDS) ? `${ASTRIDS} in its socket, ` : ''}${item.rows.length ? item.rows.map((r) => `${r.lines.join(' / ')} (T${r.tierDisplay}${r.fractured ? ', fractured' : ''}${r.desecrated ? ', desecrated' : ''}${r.crafted ? ', crafted' : ''})`).join(', ') : 'no modifiers'}`;

/** What a pasted item asks for. What a Contempt put on it is how it holds the rest, and nothing to want by itself. */
export const craftFromItem = (item, names) => ({
  name: item.baseName, base: item.baseId, level: item.level, ...(item.runes.length ? { runes: item.runes.map((r) => names.get(`rune:${r}`) ?? r) } : {}),
  want: Object.fromEntries([...Map.groupBy(item.rows.filter((r) => !r.room), (r) => r.want)].map(([mod, rows]) => [mod, rows.length > 1 ? rows.map((r) => r.tierDisplay) : rows[0].tierDisplay])),
});

/** Runes the craft needs that the item doesn't show. The engine takes them as in, so the cost leaves them out. */
export function runesMissing(item, craft) {
  const left = [...item.runes];
  return craft.runes.filter((r) => { const i = left.indexOf(r); if (i >= 0) left.splice(i, 1); return i < 0; });
}

/** A modifier's name in a craft file: its id without the base. A fire staff's plain modifiers are filed under "Staves", so it's not always this base's own. */
const nameOf = (modId) => modId.slice(modId.indexOf('/') + 1);
/** The same, for a modifier he already has: one an emotion put on a jewel is as good rolled, if it can roll there. */
const wantName = (modId, data) => { const rolled = modId.replace('/Emotion_', '/'); return nameOf(data.mods.has(rolled) ? rolled : modId); };

/** The modifier a craft file means: by its name, or a Bloodmark by its text, numbers aside ("Immune to Chill"). */
export function modNamed(data, baseId, name) {
  const plainly = (text) => text.toLowerCase().replace(/[\d.]+/g, '#');
  const idsIn = (pools) => Object.values(pools).flatMap((p) => (Array.isArray(p) ? p : idsIn(p)));
  const mine = idsIn(data.bases.get(baseId).pools).map((id) => data.mods.get(id));
  const known = mine.find((m) => nameOf(m.id) === name) ?? mine.find((m) => m.source === 'bloodforged' && plainly(m.text) === plainly(name));
  if (known?.room) throw new Error(`"${name}" is only how a jewel holds a third ${known.room}. Ask for the three you want, and I'll plan the ${CONTEMPT} myself.`);
  if (!known) throw new Error(`No modifier "${name}" on ${baseId}. They are: ${[...new Set(mine.map((m) => nameOf(m.id)))].join(', ')}.`);
  return known;
}

/** What a craft wants by name, as `{ modId, tierDisplay }`. A name nobody knows any more is left out. */
export const wantedIn = ({ base, want = {} }, data) => Object.entries(want).flatMap(([name, tiers]) => { try { const { id } = modNamed(data, base, name); return [tiers].flat().map((tierDisplay) => ({ modId: id, tierDisplay })); } catch { return []; } });

/** Modifiers of which any one will do, as `"anyOf": [{ name: tier, name: tier }]`. The engine takes those with one `slot` as one wanted modifier. */
function choicesOf(groups = [], wanted, data, base) {
  const shape = '"anyOf" is a list of choices, like "anyOf": [{ "FireResistance": 2, "ColdResistance": 1 }], with two modifiers or more in each.';
  if (!Array.isArray(groups)) throw new Error(shape);
  return groups.flatMap((group, i) => {
    if (typeof group !== 'object' || group === null || Array.isArray(group) || Object.keys(group).length < 2) throw new Error(shape);
    const all = Object.entries(group).map(([name, tier]) => ({ ...wanted(name, tier), slot: 100 + i, either: true }));
    const other = all.find((t) => data.mods.get(t.modId).type !== data.mods.get(all[0].modId).type);
    if (other) throw new Error(`"${nameOf(all[0].modId)}" is a ${data.mods.get(all[0].modId).type} and "${nameOf(other.modId)}" a ${data.mods.get(other.modId).type}. The choices in one "anyOf" have to be on the same side.`);
    const emotion = isJewel(base) && all.find((t) => data.mods.get(t.modId).source === 'perfect_essence');
    if (emotion) throw new Error(`"${nameOf(emotion.modId)}" is an emotion's, and a jewel holds one of those, so it can't be a choice in "anyOf": what else fits hangs on which one you get. Ask for each choice in a craft of its own.`);
    return all;
  });
}

const MIXES = 8; // of choices, each solved by itself
/** A craft file with choices, as one file for each way to choose. */
export function eachChoice(given) {
  const { anyOf, ...want } = given.want;
  const mixes = anyOf.reduce((all, group) => all.flatMap((mix) => Object.entries(group).map(([name, tier]) => ({ ...mix, [name]: tier }))), [{}]);
  if (mixes.length > MIXES) throw new Error(`That "anyOf" can come out ${mixes.length} ways, and I work each out by itself as well. ${MIXES} is the most, so leave some choices out.`);
  return mixes.map((mix) => ({ ...given, want: { ...want, ...mix } }));
}

/**
 * What the craft wants, as the engine's `targets`, and as the finished item has it (`ends`). A list of tiers is that many of one
 * modifier, which only an Aldur rune can do: its siblings get rolled, and the rune (`last`) turns them into it at the end.
 * `rows` are the modifiers of the item he holds, if he does.
 */
function targetsOf(craft, data, names, rows) {
  const base = data.bases.get(craft.base);
  let last;
  const wanted = (name, tier) => {
    const mod = modNamed(data, craft.base, name);
    if (!Number.isInteger(tier) || tier < 1 || tier > mod.tiers.length) throw new Error(`"${name}" has tiers 1 (best) to ${mod.tiers.length}. I got ${JSON.stringify(tier)}.`);
    if (mod.tiers.at(-tier).ilvl > craft.level) throw new Error(`${modLabel(mod, tier, isJewel(base))} needs item level ${mod.tiers.at(-tier).ilvl}, and this is ${craft.level}.`);
    return { modId: mod.id, tierDisplay: tier };
  };
  const { anyOf, ...want } = craft.want ?? {};
  const choices = choicesOf(anyOf, wanted, data, base);
  const each = Object.entries(want).flatMap(([name, tiers]) => [tiers].flat().sort((a, b) => a - b).map((tier) => wanted(name, tier)));
  const ends = [...each, ...choices];
  const targets = [...[...Map.groupBy(each, (t) => t.modId)].flatMap(([id, copies], n) => {
    if (copies.length === 1) return copies;
    const route = E.runeRoute(data, base, id, copies.length);
    if (!route) throw new Error(`An item can't have "${nameOf(id)}" ${copies.length} times. Only "Gain % of Damage as Extra" Fire, Cold or Lightning on a staff or wand can be there up to 3 times, with an Aldur rune.`);
    last = { listing: route.priceKey, name: names.get(route.priceKey), element: route.element, eats: E.aldurEats(route.rune), copies: copies.length, strict: copies.some((t) => t.tierDisplay !== copies[0].tierDisplay) };
    if (copies.length === 2 && !last.strict) return copies.flatMap(({ tierDisplay }, i) => route.slots.flat().map((modId) => ({ modId, tierDisplay, slot: n * 10 + i }))); // the same choice twice: any two of them
    // Of two tiers, the engine takes one version by name, then either of the others. On an item he holds, that's its best one, for the best tier it's good enough for.
    const tierOn = (modId) => rows.find((r) => r.modId === modId)?.tierDisplay ?? Infinity;
    const [best, ...others] = route.slots.flat().sort((a, b) => (tierOn(a) === tierOn(b) ? 0 : tierOn(a) - tierOn(b)));
    const open = [...copies];
    const claim = (modId) => open.splice(Math.max(0, open.findIndex((c) => tierOn(modId) <= c.tierDisplay)), 1)[0];
    const slots = copies.length === 2 ? [[best], others] : [best, ...others].map((modId) => [modId]);
    return slots.flatMap((ids, i) => { const { tierDisplay } = claim(ids[0]); return ids.map((modId) => ({ modId, tierDisplay, slot: n * 10 + i })); });
  }), ...choices];
  const eaten = last && ends.find(({ modId }) => { const { tags } = data.mods.get(modId); return !tags.includes(last.element) && tags.some((t) => last.eats.includes(t)); });
  if (eaten) throw new Error(`${last.name} turns every ${last.eats.join(' and ')} modifier on the item into ${last.element}, so "${nameOf(eaten.modId)}" wouldn't survive it. Take it out of "want".`);
  return { targets, ends, last };
}

/** The emotion that puts this rolled modifier on a jewel, by the engine's id. The engine offers it beside the roll. */
export const emotionFor = (data, modId) => { const id = modId.replace('/', '/Emotion_'); return data.mods.has(id) ? id : undefined; };

/** What a Contempt goes by in the price sheet. Both its modifiers cost the same. */
export const contemptListing = ({ contempt }) => `essence:perfect:${contempt.gives[contempt.side]}`;
/** What a jewel's plan could use and an old price sheet never has: the bone, the stone, and the emotion and Refined Catalysts of each modifier wanted. */
export const jewelListings = (craft, data) => ['bone:cranium', 'mark:bloodstone', ...(craft.contempt ? [contemptListing(craft)] : []), ...craft.targets.flatMap(({ modId }) => {
  const emotion = emotionFor(data, modId);
  const { source, tags } = data.mods.get(modId);
  return [...(emotion ? [`essence:perfect:${emotion}`] : []), ...(source === 'normal' ? E.CATALYST_TAGS.filter((t) => tags.includes(t)).map((t) => `catalyst_refined_${t}`) : [])];
})].filter((l, i, all) => all.indexOf(l) === i);

/** Every listing with this in-game name. */
function listingsNamed(names, name) {
  const found = [...names].filter(([, n]) => n === name).map(([l]) => l);
  if (!found.length) throw new Error(`"${name}" isn't a currency I price. Use its full in-game name.`);
  return found;
}

/** The engine's steps for a currency by its name, on this base: none if it doesn't work there. The engine leaves things out by step, not by listing. */
export function stepsOf(base, names) {
  const step = (l) => l.replace(/^bone:[a-z]+/, 'desecrate').replace(/^mark:[a-z]+/, 'forgemark'); // a Hide is a "forgemark", whichever material the base takes
  /** Bones, Hides, essences and vials come in kinds, one per sort of item. */
  const fits = (l) => {
    if (/^(bone|mark):/.test(l)) return E.listingOf(step(l), base.category) === l;
    if (l.startsWith('catalyst_')) return E.takesCatalysts(base.category) && l.startsWith('catalyst_refined_') === isJewel(base);
    if (l.startsWith('bloodvial:')) return l.slice(10) in (base.pools.bloodforged ?? {});
    if (l.startsWith('flux:')) return base.pools.normal.suffixes.includes(`${rollsAs(base.id)}/FireResistance`);
    return !l.startsWith('essence:') || l.split(':')[2].startsWith(`${rollsAs(base.id)}/`);
  };
  return (name) => [...names].filter(([l, n]) => n === name && !l.startsWith('rune:') && fits(l)).map(([l]) => step(l));
}

/** What must never be used: `off`, for every currency not in the game, and what the craft avoids. */
function excludedFor(craft, base, names, off) {
  const here = stepsOf(base, names);
  return [...off.flatMap(here), ...(craft.avoid ?? []).flatMap((name) => {
    if (listingsNamed(names, name).every((l) => l.startsWith('rune:'))) throw new Error(`"${name}" is a rune, and I only use the ones a craft can't do without. Take it out of "avoid", and what needs it out of "want" or "runes".`);
    if (!here(name).length) throw new Error(`"${name}" isn't used on ${base.id}, so there's nothing to avoid. Take it out of "avoid".`);
    return here(name);
  })];
}

/** Stops at a modifier that only rolls with a rune the craft doesn't name: the engine would price it as if it rolled anyway. */
function needsRune(targets, runes, data, names) {
  const [modId, rune] = targets.map((t) => [t.modId, data.mods.get(t.modId).rune]).find(([, rune]) => rune && !runes.includes(rune)) ?? [];
  if (rune) throw new Error(`"${nameOf(modId)}" only rolls with ${names.get(`rune:${rune}`) ?? rune} socketed. Put it in "runes"${runes.length ? ', and take out any that nothing you want needs' : ''}.`);
}

/** Stops at two wanted modifiers of one family, because an item only holds one of them, and at two choices of one. Copies for an Aldur rune have a slot each, and are its own business. */
function oneOfAFamily(targets, data) {
  const all = targets.filter((t) => t.slot === undefined || t.either).map(({ modId, slot }) => ({ modId, slot, families: data.mods.get(modId).families ?? [data.mods.get(modId).family] }));
  const [a, b] = all.flatMap((x, i) => all.slice(i + 1).filter((y) => (y.modId !== x.modId || y.slot !== undefined) && y.families.some((f) => x.families.includes(f))).map((y) => [x, y]))[0] ?? [];
  if (a && a.slot !== undefined && a.slot === b.slot) throw new Error(`"${nameOf(a.modId)}" and "${nameOf(b.modId)}" can't be in one "anyOf": the game counts them as one kind, and I only take choices of different kinds.`);
  if (a) throw new Error(`An item can't have both "${nameOf(a.modId)}" and "${nameOf(b.modId)}": the game counts them as one kind, and an item only holds one of a kind.`);
}

/** The runes to socket before anything else, by the engine's ids. An Aldur rune goes in last or not at all. */
function runesOf(craft, names, last) {
  const ids = (craft.runes ?? []).map((r) => (listingsNamed(names, r).find((l) => l.startsWith('rune:')) ?? '').slice(5)).filter((r) => r && `rune:${r}` !== last?.listing);
  const idle = ids.find((r) => E.aldurEats(r).length);
  if (idle) throw new Error(`I only use ${names.get(`rune:${idle}`)} to put one "Gain % of Damage as Extra" modifier on a staff or wand several times, and then "want" has to list its tiers, like "DamageGainedAsFire": [1, 3]. Otherwise take it out of "runes", want the modifiers as they were before it went in, and add its price to the base.`);
  return ids;
}

/**
 * How a jewel's plan may use a Potent Liquid Contempt, which makes room for a third modifier on one side and leaves one on the other:
 * `side` is the one to make room on, and `needed` whether the craft can't be made without. Undefined where it wouldn't be used. Throws
 * where no jewel can hold what's wanted.
 */
function contemptOf({ craft, given, wanted, off, base, data }) {
  const modId = (side) => `${base.id}/Emotion_CraftedJewelAdditional${title(side)}Allowed`;
  const sides = [['prefix', 'suffix'], ['suffix', 'prefix']];
  const [side, other] = sides.find(([s]) => wanted(s) > 2) ?? sides.find(([s, o]) => wanted(s) === 2 && wanted(o) === 0 && craft.others !== 'nothing' && !given.length) ?? [];
  if (!side) return undefined;
  if (wanted(side) > 3 || (wanted(side) === 3 && wanted(other) > 1)) throw new Error(`You want ${wanted('prefix')} prefixes and ${wanted('suffix')} suffixes. A jewel holds two of each. A ${CONTEMPT} makes room for a third on one side, but its own modifier is fractured and keeps a slot on the other, so three and one is the most. Take something out.`);
  const needed = wanted(side) === 3;
  if (!needed && off.includes(CONTEMPT)) return undefined;
  const only = `Only a ${CONTEMPT} makes room for three ${side === 'prefix' ? 'prefixes' : 'suffixes'}`;
  if (needed && given.length) throw new Error(`${only}, and it's the one crafted modifier a jewel can hold. ${given[0]} is an emotion's, so it can't be there too. For one that also rolls, use its name without "Emotion_".`);
  if (needed && off.includes(CONTEMPT)) throw new Error(`${only}, and ${craft.avoid?.includes(CONTEMPT) ? 'it\'s in "avoid"' : "mechanics.txt says that isn't in the game now, or might not be"}.`);
  return { side, needed, gives: { prefix: modId('prefix'), suffix: modId('suffix') } };
}
/** The emotion that picks a side by itself, if this craft can use one, and the switch for how often it picks right. Never both: a jewel holds one crafted modifier. */
function picking(contempt, targets, data, names) {
  const ferocity = targets.find((t) => data.mods.get(t.modId).eitherSide);
  if (ferocity) return { picks: names.get(`essence:perfect:${ferocity.modId}`), pickSwitch: 'sidePick' };
  return contempt ? { picks: CONTEMPT, pickSwitch: 'contemptPick' } : {};
}

/** The Mark an Essence of the Abyss puts on can't be wanted: a bone replaces it, and the essence is refused once that bone's modifier is revealed. */
function notToKeep(mods, data) {
  if (mods.some((m) => data.mods.get(m.modId).family === 'EssenceAbyss')) throw new Error('Mark of the Abyssal Lord is only a step: the next bone replaces it. In a craft file, leave it out of "want".');
}

/**
 * Whether the plan may socket `ASTRIDS`, as `{ needed, both, anyway }`: `needed` where he wants two crafted modifiers, from an Essence or an Alloy, `both` are
 * those, and `anyway` is that he wanted the socket kept. Undefined where it stays out: he keeps the socket free, or there's none left for it. `taken` is how many his other runes fill.
 */
function astridsOf({ craft, base, ends, taken, off, data }) {
  if (isJewel(base)) return undefined;
  const isCrafted = (t) => /^(perfect_)?essence$/.test(data.mods.get(t.modId).source);
  const crafted = placesOf(ends).filter((t) => (t.either ? ends.filter((x) => x.slot === t.slot) : [t]).every(isCrafted));
  const isFree = socketsOn(base) > taken && !off.includes(ASTRIDS);
  if (crafted.length < 2) return isFree && craft.astrid !== 'no' ? { needed: false } : undefined;
  const names = crafted.map((t) => `"${nameOf(t.modId)}"`);
  const all = `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are ${crafted.length > 2 ? 'all' : 'both'} crafted, from an Essence or an Alloy, and an item holds one crafted modifier`;
  if (crafted.length > 2) throw new Error(`${all}, or two with ${ASTRIDS} socketed. Take one out.`);
  if (!isFree) throw new Error(`${all}. Only ${ASTRIDS} makes room for a second, and ${off.includes(ASTRIDS) ? 'mechanics.txt says that isn\'t in the game now, or might not be' : taken ? 'your other runes fill the sockets' : `${base.id} have no rune socket`}. Take one out.`);
  return { needed: true, both: crafted, anyway: craft.astrid === 'no' };
}
/** A craft file with that rune out of its "runes", where it used to be asked for, and of its "avoid", which says the same as `"astrid": "no"`. */
const withoutAstrids = ({ runes, avoid, ...craft }) => {
  const others = (all) => all.filter((name) => name !== ASTRIDS);
  return { ...craft, ...(runes && { runes: others(runes) }), ...(avoid && { avoid: others(avoid) }), ...(avoid?.includes(ASTRIDS) && { astrid: 'no' }) };
};

/** The craft in the engine's terms. `off` is every currency that must never be used, `held` the modifiers of the item he holds. */
export function readCraft(said, data, names, off = [], held = []) {
  const extra = Object.keys(said).filter((k) => !FIELDS.includes(k));
  if (extra.length) throw new Error(`I don't know "${extra[0]}" in a craft file. It takes: ${FIELDS.join(', ')}.`);
  const craft = withoutAstrids(said);
  const base = data.bases.get(craft.base);
  if (/time-?lost|timeless/i.test(craft.base)) throw new Error(NOT_BASIC);
  const goesBy = (name) => [...data.bases.values()].find((b) => b.bases.includes(name))?.id;
  if (!base) throw new Error(goesBy(craft.base) ? `A ${craft.base} is "${goesBy(craft.base)}" in a craft file.` : `No base "${craft.base}". They are: ${[...data.bases.keys()].join(', ')}.`);
  if (rollsAs(goesBy(craft.name) ?? '') === base.id && goesBy(craft.name) !== base.id) throw new Error(`${/^[AEIOU]/.test(craft.name) ? 'An' : 'A'} ${craft.name} holds another number of prefixes and suffixes than most, which this one was saved without. Paste it again.`);
  if (!Number.isInteger(craft.level) || craft.level < 1 || craft.level > 100) throw new Error(`"level" is the item level, 1 to 100. I got ${craft.level}.`);
  if (![undefined, 'anything', 'nothing'].includes(craft.others)) throw new Error('"others" is "anything" (what else is on the item doesn\'t matter) or "nothing".');
  if (![undefined, 'no'].includes(craft.fracturedJunk)) throw new Error('"fracturedJunk" is "no", for a finished item with no fractured modifier you didn\'t want. If you don\'t mind one, take it out.');
  if (![undefined, 'no'].includes(craft.astrid)) throw new Error(`"astrid" is "no", to keep the rune socket free of ${ASTRIDS}. If you don't need the socket, take it out.`);
  if (![undefined, ...TIMES].includes(craft.time)) throw new Error(`"time" is ${TIMES.map((t) => `"${t}"`).join(', ')}. I got ${JSON.stringify(craft.time)}.`);
  for (const { field, without } of Object.values(APART)) if (![undefined, 'no'].includes(craft[field])) throw new Error(`"${field}" is "no", for no ${without}. If you don't mind that, take it out.`);
  const { targets, ends, last } = targetsOf(craft, data, names, held);
  if (!targets.length) throw new Error('"want" is empty: name at least one modifier.');
  notToKeep(targets, data);
  const room = E.limitsOf(base);
  const wanted = (side) => placesOf(ends).filter((t) => data.mods.get(t.modId).type === side).length;
  if (said.runes?.length && !socketsOn(base)) throw new Error(`${isJewel(base) ? 'A jewel has' : `${base.id} have`} no rune sockets. Take "runes" out.`);
  const given = ends.filter((t) => !t.either && data.mods.get(t.modId).source === 'perfect_essence').map((t) => `"${nameOf(t.modId)}"`);
  if (isJewel(base) && given.length > 1) throw new Error(`A jewel holds one crafted modifier, and ${given.join(' and ')} are both an emotion's. For one that also rolls, use its name without "Emotion_".`);
  const contempt = isJewel(base) ? contemptOf({ craft, base, given, wanted, off: [...off, ...(craft.avoid ?? [])], data }) : undefined;
  const free = (side, most) => (craft.others === 'nothing' ? 0 : Math.max(0, most - wanted(side)));
  const vials = targets.flatMap((t) => vialsFor(data, craft.base, t.modId)).map(([vial]) => `bloodvial:${vial}`);
  const noVial = vials.length > 0 && vials.every((l) => off.includes(names.get(l)));
  const gone = [...(craft.runes ?? []), last?.name].find((r) => off.includes(r)) ?? (noVial ? names.get(vials[0]) : undefined);
  const locked = last && held.find((r) => r.fractured && targets.some((t) => t.slot !== undefined && !t.either && t.modId === r.modId) && !data.mods.get(r.modId).tags.includes(last.element));
  if (locked) throw new Error(`"${locked.lines.join(' / ')}" is fractured on your item, and a fractured modifier can't be altered, so ${last.name} wouldn't turn it into ${last.element}.`);
  const runes = runesOf(craft, names, last);
  needsRune(targets, runes, data, names);
  oneOfAFamily(targets, data);
  const astrids = astridsOf({ craft, base, ends, taken: runes.length + (last ? 1 : 0), off, data });
  if (gone) throw new Error(`This craft needs ${gone}, and mechanics.txt says that isn't in the game now, or might not be. If it is, change its "status" there.`);
  return {
    baseId: craft.base, level: craft.level, others: craft.others, noFracturedJunk: craft.fracturedJunk === 'no', apart: Object.values(APART).filter((a) => craft[a.field] === 'no').map((a) => a.off), targets, ends, last, vials, spare: { prefixes: free('prefix', room.prefixes), suffixes: free('suffix', room.suffixes) },
    contempt, runes, astrids, excluded: [...excludedFor(craft, base, names, off), ...(last ? LOCKS : []), ...(isJewel(base) ? NOT_NAMED : [])],
    ...picking(contempt, targets, data, names),
    emotions: targets.map((t) => emotionFor(data, t.modId)).filter(Boolean).map((id) => `essence:perfect:${id}`),
    essences: targets.flatMap((t) => [t.modId, emotionFor(data, t.modId)]).map((modId) => ({ modId, name: names.get(`essence:perfect:${modId}`) })).filter((e) => e.name),
  };
}
