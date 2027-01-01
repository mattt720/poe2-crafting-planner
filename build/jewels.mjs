// Ruby, Emerald, Sapphire and Diamond, as POE2HTC writes a base: it has none. Their modifiers are from the RePoE export, and which
// emotion brings which is in emotions.json. Nobody has published how likely one jewel modifier is next to another, so each counts as 1.
import { readText } from './bloodmarks.mjs';

const JEWELS = ['Ruby', 'Emerald', 'Sapphire', 'Diamond'];
const LIMITS = { prefixes: 2, suffixes: 2, crafted: 1 }; // two of each: Path of Building and Craft of Exile. One crafted: the game's own text
const EMOTION = /^(?!Ancient ).*\bLiquid (Ire|Guilt|Greed|Paranoia|Envy|Disgust|Despair|Fear|Suffering|Isolation|Melancholy|Ferocity|Contempt)$/;

/** One RePoE modifier in the engine's form. They all have one tier. */
function written(id, m, { source, name = m.name, more = {}, weight = 1 }) {
  const { text, ranges } = readText(m.text);
  const families = m.groups.length ? m.groups : [id];
  const stats = m.stats.map((s) => s.id);
  return { id, source, type: m.generation_type, family: families[0], ...(families.length > 1 ? { families } : {}), tags: m.implicit_tags, ...more, text, tiers: [{ name, ilvl: m.required_level, weight, ranges, stats }] };
}

const sides = (list) => ({ prefixes: list.filter((m) => m.type === 'prefix').map((m) => m.id), suffixes: list.filter((m) => m.type === 'suffix').map((m) => m.id) });

/** `mods` and `items` are RePoE's mods.json and base_items.json, `emotions` our emotions.json. Returns `{ mods, items }` to add to POE2HTC's. */
export function jewels(mods, items, emotions) {
  const known = Object.values(items).filter((i) => EMOTION.test(i.name)).map((i) => i.name);
  const lost = [...known.filter((n) => !emotions.gives[n]), ...Object.keys(emotions.gives).filter((n) => !known.includes(n))];
  if (lost.length) throw new Error(`The game's emotions and build/emotions.json differ: ${lost.join(', ')}. Find out what each does before going on.`);
  const all = [];
  const bases = JEWELS.map((name) => {
    const base = Object.values(items).find((i) => i.name === name && i.item_class === 'Jewel');
    if (!base) throw new Error(`RePoE has no jewel called ${name} any more.`);
    const rolls = (m) => (m.spawn_weights.find((w) => base.tags.includes(w.tag))?.weight ?? 0) > 0; // the first tag that fits decides
    const from = (domain, source) => Object.entries(mods).filter(([, m]) => m.domain === domain && ['prefix', 'suffix'].includes(m.generation_type) && m.text && rolls(m)).map(([id, m]) => written(`${name}/${id}`, m, { source }));
    const normal = from('misc', 'normal');
    const desecrated = from('desecrated', 'desecrated').map((m) => ({ ...m, id: m.id.replace('/', '/Desecrated_') }));
    const essence = Object.entries(emotions.gives).filter(([, on]) => on[name]).flatMap(([emotion, on]) => [on[name]].flat().map((id, _, picks) => {
      const m = mods[id];
      if (!m) throw new Error(`build/emotions.json gives ${emotion} "${id}" on a ${name}, which RePoE doesn't have.`);
      const room = /^\+1 (Prefix|Suffix) Modifier allowed$/.exec(readText(m.text).text)?.[1].toLowerCase(); // Contempt's, and they land fractured
      return written(`${name}/Emotion_${id}`, m, { source: 'perfect_essence', name: emotion, more: { alloy: true, ...(picks.length > 1 ? { eitherSide: true } : {}), ...(room ? { fractures: true, room } : {}) }, weight: 0 });
    }));
    if (!normal.length || !desecrated.length) throw new Error(`RePoE has no modifiers for a ${name} any more.`);
    all.push(...normal, ...desecrated, ...essence);
    return { id: name, name, bases: [name], category: 'Jewels', class: 'Jewels', limits: LIMITS, pools: { normal: sides(normal), desecrated: sides(desecrated), essence: sides(essence) }, weightsAssumed: true };
  });
  const tiered = all.find((m) => m.source === 'normal' && all.some((x) => x !== m && x.source === 'normal' && x.id.split('/')[0] === m.id.split('/')[0] && x.text === m.text && x.type === m.type));
  if (tiered) throw new Error(`"${tiered.text}" is on a jewel twice, so jewel modifiers have tiers now. build/jewels.mjs takes each to have one.`);
  return { mods: all, items: bases };
}
