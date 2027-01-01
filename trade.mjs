// The searches on the trade site an answer links to.
import * as E from './engine/engine.mjs';
import { fluxTable, fluxesFor } from './fluxes.mjs';

const CHANGEABLE = { corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } }; // nothing can be used on one that is

/** That search with these filters in it as well, each under its group. */
function filtered(link, more) {
  const url = new URL(link);
  const { query, ...rest } = JSON.parse(url.searchParams.get('q'));
  const filters = Object.entries(more).reduce((all, [group, its]) => ({ ...all, [group]: { filters: { ...all[group]?.filters, ...its } } }), query.filters ?? {});
  return `${url.origin}${url.pathname}?q=${encodeURIComponent(JSON.stringify({ query: { ...query, filters }, ...rest }))}`;
}

/** White ones of that base to start on, at an item level where all the same can land (`levelsLike` in read.mjs). */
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
