// Path of Building's text for an item, put the way the game copies one, so that read.mjs has one format to read. Written from its public
// source: BuildRaw in src/Classes/Item.lua (PathOfBuildingCommunity/PathOfBuilding-PoE2, December 2026).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LINE = '--------';
const KINDS = ['implicit', 'rune', 'enchant'];
const SAID = ['fractured', 'desecrated', 'crafted']; // what it marks a modifier as that the game does too
const STATES = /^(Mirrored|Sanctified|Twice Corrupted|Corrupted)$/;
const MIDDLE = 0.5; // the roll it takes when it names none
const title = (word) => word[0].toUpperCase() + word.slice(1);

/** Whether a paste is Path of Building's: it counts its implicits, and draws no lines. */
export const isPob = (text) => /^Rarity: /m.test(text) && /^Implicits: \d+\s*$/m.test(text) && !/^-{4,}\s*$/m.test(text);

/** The number `roll` of the way from `low` to `high`, with as many decimals as they have. */
function between(low, high, roll) {
  const decimals = Math.max(...[low, high].map((n) => (String(n).split('.')[1] ?? '').length));
  return (Number(low) + (high - low) * roll).toFixed(decimals);
}

/** One of its modifier lines: "{fractured}{range:0.5}(10-20)% increased Attack Speed" as what's marked and what it says. */
function lineOf(raw) {
  const tags = [...raw.matchAll(/\{([^{}]*)\}/g)].map(([, tag]) => tag);
  const roll = Number(tags.find((t) => t.startsWith('range:'))?.slice(6) ?? MIDDLE);
  const text = raw.replace(/\{[^{}]*\}/g, '').replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, low, high) => between(low, high, roll)).trim();
  return { text, tags };
}

/** An affix it knows by the game's own id, "{range:0.5}IncreasedLife8", the way Ctrl+Alt+C writes one. Undefined if this base has none like it. */
function affixOf(side, spec, { ids, pool }) {
  const { text: id, tags } = lineOf(spec);
  const [family, name] = ids[id] ?? [];
  const found = pool.filter((m) => m.type === side && m.family === family).flatMap((m) => m.tiers.filter((t) => t.name === name).map((tier) => ({ m, tier })));
  if (found.length !== 1) return undefined;
  const [{ m, tier }] = found;
  const rolls = (tags.find((t) => t.startsWith('range:'))?.slice(6) ?? String(MIDDLE)).split(',').map(Number);
  let at = 0;
  const lines = m.text.replace(/#/g, () => { const i = at++; const [low, high] = tier.ranges[i]; return between(low, high, rolls[i] ?? rolls[0]); });
  const words = [...new Set([...tags.filter((t) => SAID.includes(t)), ...(m.source === 'desecrated' ? ['desecrated'] : [])])].map(title);
  return `{ ${[...words, title(side)].join(' ')} Modifier "${name}" }\n${lines}`;
}

/** Its base, from the name line: a magic item's has the affixes' names around it. */
function baseOf(name, data) {
  const named = [...data.bases.values()].filter((b) => (b.bases ?? []).some((n) => ` ${name} `.includes(` ${n} `)));
  return named.length === 1 ? named[0] : undefined;
}

/**
 * The item as the game would copy it. An item made in Path of Building names its affixes by id, so each comes with its header and nothing is left to
 * guess. One that was imported has only its lines, like a plain Ctrl+C. `level` is its item level, for when the text has none.
 */
export function fromPob(text, data, { level, ids = JSON.parse(readFileSync(join(import.meta.dirname, 'engine/affix-ids.json'), 'utf8')) } = {}) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const from = lines.findIndex((l) => /^Rarity: /.test(l));
  const at = lines.findIndex((l) => /^Implicits: \d+$/.test(l));
  const count = Number(lines[at].slice('Implicits: '.length));
  const names = lines.slice(from + 1, at).filter((l, i, all) => all.slice(0, i + 1).every((x) => !/^[A-Z][\w ]*: /.test(x))).slice(0, 2);
  const body = lines.slice(at + 1);
  const kindOf = ({ tags }) => KINDS.slice(1).find((k) => tags.includes(k)) ?? 'implicit';
  const above = body.slice(0, count).map(lineOf).map((l) => `${l.text} (${kindOf(l)})`);
  const explicit = body.slice(count).filter((l) => !STATES.test(l)).map(lineOf);
  const base = baseOf(names.at(-1) ?? '', data);
  const pool = base ? [base.pools.normal, base.pools.desecrated].flatMap((p) => (p ? [...p.prefixes, ...p.suffixes] : [])).map((id) => data.mods.get(id)) : [];
  const specs = lines.slice(from, at).flatMap((l) => { const [, side, spec] = /^(Prefix|Suffix): (.+)$/.exec(l) ?? []; return side && spec !== 'None' ? [affixOf(side.toLowerCase(), spec, { ids, pool })] : []; });
  const said = (l) => SAID.filter((s) => l.tags.includes(s));
  // Its own lines add up what two affixes give, so the affixes go in their place, and only what was typed in by hand is left of the lines.
  const known = specs.length > 0 && specs.every(Boolean);
  const mods = known ? [...specs, ...explicit.filter((l) => l.tags.includes('custom')).map((l) => `{ ${[...said(l).map(title), 'Explicit'].join(' ')} Modifier }\n${l.text}`)]
    : explicit.map((l) => [l.text, ...said(l).map((s) => `(${s})`)].join(' '));
  const itemLevel = lines.find((l) => /^Item Level: \d+$/.test(l)) ?? (level ? `Item Level: ${level}` : undefined);
  const states = body.slice(count).filter((l) => STATES.test(l));
  return [[lines[from], ...names], itemLevel ? [itemLevel] : [], above, mods, ...states.map((s) => [s])].filter((s) => s.length).map((s) => s.join('\n')).join(`\n${LINE}\n`);
}
