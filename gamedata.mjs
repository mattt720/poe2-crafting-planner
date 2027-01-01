// The game's own text, from RePoE's export of each game version. Read by name: "base_items/Scarlet Hide" is what the item says,
// "keywords/Forgemark" the pop-up for that word, "mods/Conquerors*Boots*" every modifier whose id fits.
import { get } from './prices.mjs';

const RAW = 'https://raw.githubusercontent.com/repoe-fork/poe2/';
const COMMITS = 'https://github.com/repoe-fork/poe2/commits.atom'; // not GitHub's API, which allows 60 requests an hour for the whole house

/** An export's game version. The same version can be exported twice, so it's the commit that says which export it is. */
export async function exportAt(commit) {
  const version = await get(`${RAW}${commit}/version.txt`, { as: 'text' });
  if (!version) throw new Error(`has no version.txt at ${commit.slice(0, 8)}`);
  return { version: version.trim(), commit };
}
export async function newestExport() {
  const [, commit, at] = /Commit\/([0-9a-f]{40}).*?<updated>([^<]+)</s.exec(await get(COMMITS, { as: 'text' }) ?? '') ?? []; // newest first
  if (!commit) throw new Error("isn't in the shape I know");
  return { ...await exportAt(commit), at };
}

/** Text to put inside a RegExp and match as it stands. */
export const escaped = (text) => text.replace(/[^\w\s]/g, '\\$&');
const words = (text) => (text ?? '').replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').replace(/\s+/g, ' ').trim(); // "[Fracture|Fractured]" reads "Fractured"
const NEEDS = { base_items: ['base_items', 'augments'], keywords: ['keywords'], mods: ['mods'] }; // a rune's text is with the augments
const modText = (id, m) => `${id}: ${words(m.text)} (level ${m.required_level}, ${m.generation_type}, ${JSON.stringify(m.stats.map((s) => [s.min, s.max]))}, ${JSON.stringify(m.groups)}, ${JSON.stringify(m.spawn_weights.map((w) => [w.tag, w.weight]))})`;

function textOf(entry, files) {
  const [kind, name] = [entry.slice(0, entry.indexOf('/')), entry.slice(entry.indexOf('/') + 1)];
  if (kind === 'keywords') return words(files.keywords[name]?.definition);
  if (kind === 'mods') {
    const fits = new RegExp(`^${name.split('*').map(escaped).join('.*')}$`);
    return Object.entries(files.mods).filter(([id]) => fits.test(id)).map(([id, m]) => modText(id, m)).sort().join('\n');
  }
  const same = Object.entries(files.base_items).filter(([, v]) => v.name === name);
  const rune = (id) => Object.entries(files.augments[id]?.categories ?? {}).map(([on, c]) => `${on}: ${(c.stat_text ?? []).join(' / ')}`);
  return [...new Set(same.flatMap(([id, v]) => [v.properties?.description, v.properties?.directions, ...rune(id)]).map(words).filter(Boolean))].join(' | ');
}

/** What each entry says in one export: entry -> text, or '' where the game has none. Only downloads the files those entries need. */
async function readExport(commit, entries) {
  const kinds = [...new Set(entries.map((e) => e.split('/')[0]))];
  const unknown = kinds.find((k) => !(k in NEEDS));
  if (unknown) throw new Error(`can't look up "${unknown}/": it takes ${Object.keys(NEEDS).join(', ')}`);
  const wanted = [...new Set(kinds.flatMap((k) => NEEDS[k]))];
  const files = Object.fromEntries(await Promise.all(wanted.map(async (f) => {
    const file = await get(`${RAW}${commit}/data/${f}.json`, { signal: AbortSignal.timeout(60_000) });
    if (!file) throw new Error(`has no ${f}.json`);
    return [f, file];
  })));
  return new Map(entries.map((e) => [e, textOf(e, files)]));
}

/** The entries whose text isn't the same in two exports: [entry, before, after]. */
export async function movedText(before, after, entries) {
  if (before === after || !entries.length) return [];
  const [then, now] = await Promise.all([readExport(before, entries), readExport(after, entries)]);
  return entries.filter((e) => then.get(e) !== now.get(e)).map((e) => [e, then.get(e), now.get(e)]);
}

/** Everything whose text matters: what the rules watch, and every currency in mechanics.txt. */
export const watchList = (mechanics, rules) => [...new Set([...rules.flatMap((r) => (r.watch ?? '').split(',').map((w) => w.trim()).filter(Boolean)), ...mechanics.flatMap((m) => m.items.map((i) => `base_items/${i}`))])];

/** The mechanics and rules that moved text belongs to. A pop-up text belongs to every mechanic of the rules that watch it. */
export function textOwners(entries, mechanics, rules) {
  const moved = new Set(entries);
  const watching = rules.filter((r) => (r.watch ?? '').split(',').some((w) => moved.has(w.trim())));
  const direct = mechanics.filter((m) => m.items.some((i) => moved.has(`base_items/${i}`))).map((m) => m.id);
  return {
    mechanics: [...new Set([...direct, ...watching.flatMap((r) => r.mechanics)])],
    rules: rules.filter((r) => watching.includes(r) || r.mechanics.some((id) => direct.includes(id))).map((r) => r.id),
  };
}

/** Looks up a currency by its id: its name, its text, and whether it could change an item's modifiers. */
export async function readNames(commit) {
  const [items, augments] = await Promise.all(['base_items', 'augments'].map((f) => get(`${RAW}${commit}/data/${f}.json`, { signal: AbortSignal.timeout(60_000) })));
  if (!items || !augments) throw new Error(`has no item names at ${commit.slice(0, 8)}`);
  return (id) => {
    const name = items[id]?.name ?? id;
    const text = textOf(`base_items/${name}`, { base_items: { [id]: items[id] ?? {} }, augments });
    // Every kind of currency counts, but a rune only when it's about modifiers: most just give the item a stat.
    return { name, text, crafts: id.includes('/Items/Currency/') || (id in augments && /modifier/i.test(text)) };
  };
}
