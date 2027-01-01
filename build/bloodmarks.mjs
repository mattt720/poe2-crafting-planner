// The modifiers a Bloodvial can bring, from the RePoE export: POE2HTC leaves them out. The game's files give no weights for
// them, so each counts as 1. Which vial brings which is read off the modifier's tags. On an amulet two vials work, and that each
// has a list of its own rests on those tags alone.
const VIALS = { conquerors_karui_mod: 'komaki', conquerors_ezomyte_mod: 'eldra', conquerors_maraketh_mod: 'rithva', conquerors_vampire_mod: 'sevira' };

/** "(15-20)% of [ElementalDamage|Elemental Damage]" as the engine writes it: "#% of Elemental Damage", rolls [[15, 20]]. */
export function readText(text) {
  const ranges = [];
  const shown = text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\((-?)(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g, (_, minus, a, b) => {
    ranges.push([a, b].map((x) => Number(minus + x)).sort((x, y) => Math.abs(x) - Math.abs(y)));
    return '#';
  });
  return { text: shown, ranges };
}

/** `mods` and `items` are RePoE's mods.json and base_items.json, `bases` POE2HTC's list. Each base gets a list for each vial. */
export function bloodmarks(mods, items, bases) {
  const all = Object.entries(mods).filter(([, m]) => m.domain === 'conquerors');
  if (!all.length || all.some(([, m]) => m.generation_type !== 'suffix')) throw new Error("RePoE's Bloodforged modifiers aren't all suffixes any more, or have gone. Read them before going on.");
  const usable = all.filter(([, m]) => m.text && m.spawn_weights.some((w) => w.weight > 0));
  const tagsOf = Map.groupBy(Object.values(items), (i) => i.name);
  const rolls = (m, tags) => (m.spawn_weights.find((w) => tags.includes(w.tag))?.weight ?? 0) > 0; // the first tag that fits decides
  const listFor = (tags) => {
    const list = {};
    for (const [id, m] of usable) if (rolls(m, tags)) for (const t of m.implicit_tags) if (VIALS[t]) (list[VIALS[t]] ??= []).push(id);
    return list;
  };
  const out = {};
  for (const base of bases) {
    // A few names belong to two sorts of item. Whichever list most of the base's names give is its own.
    const lists = base.bases.flatMap((name) => tagsOf.get(name) ?? []).map((i) => JSON.stringify(listFor(i.tags)));
    const [most] = [...Map.groupBy(lists, (l) => l)].sort((a, b) => b[1].length - a[1].length);
    if (most && most[0] !== '{}') out[base.id] = JSON.parse(most[0]);
  }
  const used = new Set(Object.values(out).flatMap((v) => Object.values(v).flat()));
  return {
    mods: Object.fromEntries(usable.filter(([id]) => used.has(id)).map(([id, m]) => [id, { ...readText(m.text), families: m.groups.length ? m.groups : [id], level: m.required_level }])),
    bases: out,
  };
}
