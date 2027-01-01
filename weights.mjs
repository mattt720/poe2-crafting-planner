// How our modifier weights differ from Craft of Exile's beta, the first place new ones are likely to turn up, and what POE2HTC has changed
// about its own, which ours come from. "node patch.mjs" prints both, and no craft answer ever asks. It changes nothing: a better weight
// goes into build/weight-corrections.json by hand.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { get } from './prices.mjs';

const SITE = 'https://beta.craftofexile.com/';
const HTC = 'https://raw.githubusercontent.com/Dboire9/POE2_HTC/';
const HTC_COMMITS = 'https://github.com/Dboire9/POE2_HTC/commits/main/';
const REPOE = 'https://raw.githubusercontent.com/repoe-fork/poe2/';
const BLANK = 1; // what POE2HTC and the beta both write when they have no figure
const read = (file) => JSON.parse(readFileSync(join(import.meta.dirname, file), 'utf8'));
const slow = () => ({ signal: AbortSignal.timeout(60_000) });

/** The beta's file: a script that sets one variable. Only the JSON in it is read, and nothing in it is run. */
export function readBeta(text) {
  const inside = /^\s*coedata\s*=\s*(\{.*\})\s*;?\s*$/s.exec(text ?? '')?.[1];
  const beta = inside && JSON.parse(inside);
  if (!beta?.classmods || !beta.mods?.entries || !beta.items?.entries) throw new Error("isn't in the shape I know");
  return beta;
}

/** Which of the beta's kinds of item each of our bases is: the one most of its base items are in. */
function kindsOf(bases, beta, items) {
  const ids = Map.groupBy(Object.entries(items), ([, v]) => v.name);
  const kind = new Map(beta.items.entries.map((i) => [i.key, i.class]));
  return bases.map((base) => {
    const votes = Map.groupBy(base.bases.flatMap((name) => ids.get(name) ?? []).map(([id]) => kind.get(id)).filter(Boolean), (k) => k);
    return [base, [...votes].sort((a, b) => b[1].length - a[1].length)[0]?.[0]];
  });
}

const sameTier = (type, name, level) => `${type}|${name}|${level}`;
const flat = (weights) => new Set(weights).size === 1;

/**
 * Where the two disagree: `{ differ: [{ mod, tiers: [[item level, ours, theirs]] }], uneven, lost: [[base, how many]], blank }`. `uneven` are the bases where
 * all ours are equal and theirs aren't, which is how real jewel weights would show. `lost` counts tiers the beta doesn't seem to have,
 * and `blank` those it has no figure for. `mods` and `bases` are the engine's, `raw` and `items` RePoE's, which has the ids the beta uses.
 */
export function compareWeights({ beta, bases, mods, raw, items }) {
  const entry = (id) => beta.mods.entries[beta.mods.index[id]];
  const known = new Map(mods.map((m) => [m.id, m]));
  const found = { differ: new Map(), uneven: [], lost: [], blank: 0 };
  for (const [base, kind] of kindsOf(bases, beta, items)) {
    const theirs = new Map();
    for (const [id, weight] of Object.entries(beta.classmods[kind] ?? {})) {
      const m = raw[entry(id)?.key];
      for (const type of m ? [m.type, entry(id).key] : []) { // a jewel's modifiers go by their own id
        const tier = sameTier(type, m.name, m.required_level);
        if (weight !== BLANK || !theirs.has(tier)) theirs.set(tier, weight); // some are there twice, once without a figure
      }
    }
    const pairs = Object.values(base.pools.normal ?? {}).flat().map((id) => known.get(id)).flatMap((m) => m.tiers.map((t) => ({ mod: m.id, level: t.ilvl, ours: t.weight, theirs: theirs.get(sameTier(m.id.split('/')[1], t.name, t.ilvl)) })));
    const both = pairs.filter((p) => p.theirs !== undefined);
    if (pairs.length > both.length) found.lost.push([base.id, pairs.length - both.length]);
    if (flat(both.map((p) => p.ours))) {
      if (!flat(both.map((p) => p.theirs))) found.uneven.push(base.id);
      continue;
    }
    const filled = both.filter((p) => p.theirs !== BLANK);
    found.blank += both.length - filled.length;
    for (const p of filled) if (p.ours !== p.theirs) found.differ.set(p.mod, new Map(found.differ.get(p.mod)).set(p.level, [p.ours, p.theirs]));
  }
  return { ...found, differ: [...found.differ].map(([mod, tiers]) => ({ mod, tiers: [...tiers].map(([level, both]) => [level, ...both]) })) };
}

/** "item level 8 to 54: 900, theirs 800", with levels that say the same put together. */
function tierText(tiers) {
  const runs = [];
  for (const [level, ours, theirs] of tiers) {
    const last = runs.at(-1);
    if (last?.ours === ours && last.theirs === theirs) runs[runs.length - 1] = { ...last, to: level };
    else runs.push({ from: level, to: level, ours, theirs });
  }
  return runs.map((r) => `${r.from}${r.to > r.from ? `-${r.to}` : ''}: ${r.ours}, theirs ${r.theirs}`).join(' · ');
}

const gameVersion = (version) => version.split('.').slice(0, 4).join('.');

/** What to print about it, given RePoE's newest export. */
export async function weightReport(latest) {
  const page = await get(`${SITE}?game=poe2`, { as: 'text' });
  const version = /json\/poe2\/([\d.]+)\/data\.json/.exec(page ?? '')?.[1];
  if (!version) throw new Error("doesn't say which version its data is for");
  const [text, raw, items] = await Promise.all([get(`${SITE}json/poe2/${version}/data.json`, { ...slow(), as: 'text' }), ...['mods', 'base_items'].map((f) => get(`${REPOE}${latest.commit}/data/${f}.json`, slow()))]);
  const { differ, uneven, lost, blank } = compareWeights({ beta: readBeta(text), bases: read('engine/base_items.json').items, mods: read('engine/mods.json').mods, raw, items });
  const { changes, notChanged, checked } = read('build/weight-corrections.json');
  const ours = new Set(changes.map((c) => c.mod));
  const game = gameVersion(latest.version);
  const behind = version.localeCompare(game, 'en', { numeric: true }) < 0;
  return [
    `Weights: Craft of Exile's beta has ${version}${behind ? `, and nothing for ${game} yet` : ''}. Ours differ from it on ${differ.length} modifiers.`,
    ...differ.map(({ mod, tiers }) => `  ${mod}${ours.has(mod) ? ' (one of our corrections)' : ''}: item level ${tierText(tiers)}`),
    ...uneven.map((base) => `  ${base}: ITS MODIFIERS NOW HAVE DIFFERENT WEIGHTS THERE. Ours are all equal, because nobody had published any.`),
    ...(lost.length ? [`  Tiers of ours I couldn't find there: ${lost.map(([base, n]) => `${n} on ${base}`).join(', ')}.`] : []),
    ...(blank ? [`  It has no figure for ${blank} more.`] : []),
    `  Left as they are when last looked at, ${checked}: ${notChanged.join(' ')}`,
    '  Better evidence for one goes into build/weight-corrections.json. Then rebuild the engine and run the check.',
  ];
}

// ---- POE2HTC
const modsFile = (patch) => `data/patches/${patch}/mods.json`; // it has a folder for each version of the game it ships
/** Which modifier data POE2HTC has now: its folder (`patch`), and the last `commit` that changed the file. */
export async function htcNewest() {
  const { patch } = await get(`${HTC}main/data/shipped-patch.json`) ?? {};
  if (!/^[\d.]+$/.test(patch)) throw new Error("isn't laid out the way I know");
  const commit = /Commit\/([0-9a-f]{40})/.exec(await get(`${HTC_COMMITS}${modsFile(patch)}.atom`, { as: 'text' }) ?? '')?.[1]; // newest first
  if (!commit) throw new Error(`has no ${modsFile(patch)}`);
  return { patch, commit };
}

/** What changed between two of those, a line for each tier with another weight. New and lost tiers are only counted. */
export async function htcChanges(before, after) {
  const tiersAt = async ({ patch, commit }) => {
    const file = await get(`${HTC}${commit}/${modsFile(patch)}`, slow());
    if (!Array.isArray(file?.mods)) throw new Error("isn't in the shape I know");
    return new Map(file.mods.flatMap((m) => m.tiers.map((t) => [`${m.id}, item level ${t.ilvl}`, t.weight])));
  };
  const [was, is] = await Promise.all([tiersAt(before), tiersAt(after)]);
  const [added, lost] = [[...is.keys()].filter((k) => !was.has(k)).length, [...was.keys()].filter((k) => !is.has(k)).length];
  const moved = [...is].filter(([k, w]) => was.has(k) && was.get(k) !== w);
  return [...moved.map(([k, w]) => `${k}: ${was.get(k)} to ${w}`), ...(added || lost ? [`${added} tiers new, ${lost} gone`] : [])];
}
