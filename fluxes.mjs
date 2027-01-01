// What Fluxes can do for the craft at hand, from fluxes.json. The move itself is in the engine (build/flux.patch).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** `voidKeeps`: as if a Void Flux kept the element's tier number, which is what's in doubt (void-flux-tiers in rules.txt). */
function table(voidKeeps) {
  const read = JSON.parse(readFileSync(join(import.meta.dirname, 'fluxes.json'), 'utf8'));
  if (!voidKeeps) return read;
  const kept = Object.fromEntries(Object.entries(read.fluxes.void.from).map(([family, becomes]) => [family, becomes.map((_, i) => Math.min(i + 1, Math.max(...becomes)))]));
  return { ...read, fluxes: { ...read.fluxes, void: { ...read.fluxes.void, from: kept } } };
}

/** What a base's modifiers go by. One that holds another number of them, like a Dusk Amulet ("Amulets_p4s2"), rolls the ones all amulets do. */
export const rollsAs = (baseId) => baseId.replace(/_p\d+s\d+$/, '');

/** The Fluxes that make a modifier this craft wants, each with its `listing`, the ids of what it makes and takes, and the lowest tier it can start from. */
export const fluxesFor = ({ baseId, targets }, voidKeeps) => Object.entries(table(voidKeeps).fluxes)
  .flatMap(([name, { makes, from }]) => {
    const wanted = targets.find((t) => t.modId === `${rollsAs(baseId)}/${makes}`);
    const start = (becomes) => becomes.findLastIndex((tier) => tier <= wanted.tierDisplay) + 1;
    return wanted ? [{ listing: `flux:${name}`, makes: wanted.modId, takes: Object.keys(from).map((family) => `${rollsAs(baseId)}/${family}`), start: Math.min(...Object.values(from).map(start)) }] : [];
  });

/**
 * The table as the engine takes it, where tiers count up from the worst. Stops if the game's tiers aren't the ones it was read for.
 * `hybrids`: whether a Void Flux takes a desecrated "Fire and Chaos" kind (void-flux-hybrids in rules.txt).
 */
export function fluxTable(data, baseId, voidKeeps, hybrids) {
  const { fluxes, alsoPicks, read } = table(voidKeeps);
  const tiers = (family) => data.mods.get(`${rollsAs(baseId)}/${family}`).tiers.length;
  const upward = ([family, becomes], makes) => {
    if (becomes.length !== tiers(family) || Math.max(...becomes) !== tiers(makes)) throw new Error(`fluxes.json was read on ${read}, and ${family} or ${makes} has other tiers now. Read its source again.`);
    return [family, becomes.map((tier) => tiers(makes) - tier).reverse()];
  };
  return { alsoPicks, fluxes: Object.entries(fluxes).map(([name, { makes, from, desecrated = {} }]) => ({
    name, makes, from: Object.fromEntries(Object.entries(from).map((row) => upward(row, makes))),
    ...(hybrids && { desecrated: Object.fromEntries(Object.entries(desecrated).map(([family, tier]) => [family, tiers(makes) - tier])) }),
  })) };
}
