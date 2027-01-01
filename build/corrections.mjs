// Weights we have better evidence for than POE2HTC, laid over its modifiers by the build. weight-corrections.json says why for each.

/**
 * `mods` with each of `changes` made: `{ mods, left }`, where `left` says which weren't and why. One is only made while the weight is
 * still what it was corrected from, so when POE2HTC fixes it, POE2HTC's wins.
 */
export function corrected(mods, changes) {
  const known = new Map(mods.map((m) => [m.id, m]));
  const ruling = ({ mod, itemLevel, from, to }) => {
    if (![from, to].every((w) => Number.isFinite(w) && w > 0)) throw new Error(`build/weight-corrections.json has no usable weight for ${mod} at item level ${itemLevel}.`);
    const tiers = known.get(mod)?.tiers.filter((t) => t.ilvl === itemLevel) ?? [];
    if (!known.has(mod)) return "isn't in the game data any more";
    if (tiers.length !== 1) return `has ${tiers.length || 'no'} tier${tiers.length > 1 ? 's' : ''} at that level`;
    return tiers[0].weight === from ? undefined : `is ${tiers[0].weight} now, not ${from}`;
  };
  const judged = changes.map((c) => ({ ...c, why: ruling(c) }));
  const making = new Map(judged.filter((c) => !c.why).map((c) => [`${c.mod} ${c.itemLevel}`, c.to]));
  const tier = (m, t) => { const to = making.get(`${m.id} ${t.ilvl}`); return to ? { ...t, weight: to, weightSource: 'build/weight-corrections.json' } : t; };
  return {
    mods: mods.map((m) => (judged.some((c) => c.mod === m.id && !c.why) ? { ...m, tiers: m.tiers.map((t) => tier(m, t)) } : m)),
    left: judged.filter((c) => c.why).map((c) => `${c.mod} at item level ${c.itemLevel} ${c.why}`),
  };
}
