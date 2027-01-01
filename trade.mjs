// The searches on the trade site an answer links to.
import * as E from './engine/engine.mjs';
import { fluxTable, fluxesFor } from './fluxes.mjs';
import { isJewel } from './solve.mjs';

const CHANGEABLE = { corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } }; // nothing can be used on one that is

/** That search with these filters in it as well, each under its group. */
function filtered(link, more) {
  const url = new URL(link);
  const { query, ...rest } = JSON.parse(url.searchParams.get('q'));
  const filters = Object.entries(more).reduce((all, [group, its]) => ({ ...all, [group]: { filters: { ...all[group]?.filters, ...its } } }), query.filters ?? {});
  return `${url.origin}${url.pathname}?q=${encodeURIComponent(JSON.stringify({ query: { ...query, filters }, ...rest }))}`;
}

/** White ones of that base to start on, at the item levels where what he wants is no harder to get (`levelsFor` in tiers.mjs). */
export const whiteLink = (baseName, { low, high }, league) => filtered(E.tradeUrl({ league, baseName, rarity: 'normal', stats: [] }), { type_filters: (low > 1 || high) && { ilvl: { min: low, ...(high && { max: high }) } }, misc_filters: CHANGEABLE });

/**
 * What to look for instead of the finished item: the same with another resistance where the wanted one goes, for the Flux that puts it
 * right. `fluxes` are the ones the craft could use. Only where one Flux does it, and it could pick nothing else that's wanted. He pays
 * for this one before the Flux, so its tier has to be good enough whichever way a Void Flux counts them.
 */
function swapOf(craft, data, fluxes) {
  const { baseId, ends, last } = craft;
  const [found, ...more] = fluxes;
  if (!found || more.length || last) return undefined;
  const flux = { ...found, start: Math.min(found.start, fluxesFor(craft, true).find((f) => f.listing === found.listing).start) };
  const { alsoPicks } = fluxTable(data, baseId);
  const picks = ({ modId }) => { const mod = data.mods.get(modId); return flux.takes.includes(modId) || (mod.families ?? [mod.family]).some((f) => alsoPicks.includes(f)); };
  if (ends.some((t) => picks(t) || (t.either && t.modId === flux.makes))) return undefined;
  return { flux, slots: [...E.slotsOfTargets(ends.filter((t) => t.modId !== flux.makes)), flux.takes.map((modId) => ({ modId, tierDisplay: flux.start }))] };
}

/** The search for `swapOf`. Its last filter is the resistance, which has to be a plain one: a Flux leaves a crafted, desecrated or fractured one alone, or can't be followed. */
function swapLink(trade, data, craft, about, { slots }) {
  const { search, loose } = E.gearSearch(trade, data, craft.baseId, slots);
  const { ids, values } = search.stats.at(-1);
  const plain = ids.map((id, i) => ({ id, value: values[i] })).filter(({ id }) => id.startsWith('explicit.'));
  const stats = [...search.stats.slice(0, -1), { ids: plain.map((p) => p.id), values: plain.map((p) => p.value) }];
  return { link: filtered(E.tradeUrl({ ...search, ...about, stats, rarity: 'rare' }), { misc_filters: CHANGEABLE }), loose };
}

/**
 * What to look for instead of a `version` of an item that does without some of what he asked for: one as good, so with what's locked on it and as many of the rest as
 * this version has, whichever they are. Each has to be as good as it is here, or as he asked where this version has none: `{ link, least, of, locked }`, `least` being how
 * many of the other `of`, and `locked` whether any is. Nothing where the version's own search is the one to use, or where they can't be told apart by one line each.
 */
export async function asGoodLink({ baseId }, data, about, { choices, version }) {
  const at = choices.map((c, i) => ({ ...c, has: version[i] > 0, tiers: c.tiers[version[i] || c.tiers.length - 1] }));
  const [must, rest] = [true, false].map((is) => at.filter((c) => Boolean(c.locked) === is));
  const least = rest.filter((c) => c.has).length;
  if (!least || least === rest.length || at.some((c) => c.tiers.length > 1)) return undefined;
  const trade = await E.loadGearTrade();
  const searchFor = (some) => E.gearSearch(trade, data, baseId, some.map(({ mod, tiers }) => [{ modId: mod.id, tierDisplay: tiers[0] }])).search;
  const lines = rest.map((c) => searchFor([c]).stats);
  if (lines.some((its) => its.length !== 1)) return undefined;
  const any = lines.flatMap(([{ ids, value, values }]) => ids.map((id, i) => ({ id, value: values?.[i] ?? value })));
  if (new Set(any.map((s) => s.id)).size < any.length) return undefined; // one line would count as two
  const search = searchFor(must);
  if (search.stats.some(({ ids }) => ids.some((id) => any.some((s) => s.id === id)))) return undefined; // and so would one that has to be there
  const stats = [...search.stats, { ids: any.map((s) => s.id), values: any.map((s) => s.value), atLeast: least }];
  const base = data.bases.get(baseId);
  return { link: E.tradeUrl({ ...search, ...about, ...(isJewel(base) && { baseName: base.name }), stats, rarity: 'nonunique' }), least, of: rest.length, locked: must.length > 0 };
}

/** Sanctified quivers that show a number no quiver can roll: proof that sanctifying rounds up, if there are any (rules.txt, sanctify-rounds-to-the-nearest). */
export async function roundingLink(data, league) {
  const level = { modId: 'Quivers/GlobalIncreaseProjectileSkillGemLevel', tierDisplay: 1 };
  const { search } = E.gearSearch(await E.loadGearTrade(), data, 'Quivers', E.slotsOfTargets([level]));
  const url = new URL(E.tradeUrl({ ...search, league, rarity: 'rare' }));
  const { query, ...rest } = JSON.parse(url.searchParams.get('q'));
  const stats = query.stats.map((s) => ({ ...s, filters: s.filters.map((f) => ({ ...f, value: { min: 2 } })) }));
  const q = { query: { ...query, status: { option: 'any' }, stats, filters: { ...query.filters, misc_filters: { filters: { sanctified: { option: 'true' } } } } }, ...rest };
  return `${url.origin}${url.pathname}?q=${encodeURIComponent(JSON.stringify(q))}`;
}

/** The finished item's search, `loose` if it finds others too, and `swap`: one that's a Flux away, where there is such a thing. `about`: the league, and a jewel's name. */
export async function tradeLinks(craft, data, about, fluxes) {
  const trade = await E.loadGearTrade();
  const { search, loose } = E.gearSearch(trade, data, craft.baseId, E.slotsOfTargets(craft.ends));
  const swap = swapOf(craft, data, fluxes);
  return { link: E.tradeUrl({ ...search, ...about, rarity: 'nonunique' }), loose: loose || Boolean(craft.last), ...(swap && { swap: { ...swap.flux, ...swapLink(trade, data, craft, about, swap) } }) };
}
