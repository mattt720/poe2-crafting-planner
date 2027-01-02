// Rebuilds engine/ from POE2HTC at one commit plus our patches. Nothing in engine/ is edited by hand.
//   node build/build-engine.mjs <commit>   take that version from GitHub
//   node build/build-engine.mjs            rebuild from our own copy, engine/source.tar.gz
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { bloodmarks } from './bloodmarks.mjs';
import { corrected } from './corrections.mjs';
import { jewels } from './jewels.mjs';

const ROOT = join(import.meta.dirname, '..');
const OUT = join(ROOT, 'engine');
const KEPT = ['LICENSE', 'package.json', 'tsconfig.json', 'packages', 'src/lib', 'data/shipped-patch.json', 'data/former-base-names.json', 'data/patches/1.0.0', 'data/found', 'data/trade', 'tools/refresh'];
const PATCHES = ['floors', 'plays', 'rules', 'omens', 'bloodvial', 'jewels', 'flux', 'ferocity', 'contempt', 'breach', 'crafted', 'hybrids', 'marks', 'wait', 'settled', 'second', 'stack', 'bone', 'rivals', 'own', 'abyss', 'rune', 'open']; // in this order: each is made on top of the one before
// Windows' own tar: Git Bash's reads "C:" as a remote host.
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28 });

// Git for Windows turns LF into CRLF by default, and then the patch doesn't apply.
const git = (args, cwd) => run('git', ['-c', 'core.autocrlf=false', ...args], cwd);

/** The RePoE export: `{ client, items, mods }`, its game version first. */
async function readRePoE() {
  const at = 'https://raw.githubusercontent.com/repoe-fork/poe2/HEAD/';
  const get = async (p) => {
    const r = await fetch(at + p);
    if (!r.ok) throw new Error(`RePoE ${p}: HTTP ${r.status}`);
    return r.text();
  };
  const [version, items, mods] = await Promise.all([get('version.txt'), get('data/base_items.json').then(JSON.parse), get('data/mods.json').then(JSON.parse)]);
  return { client: version.trim(), items, mods, stamp: { source: `${at}data/mods.json`, client: version.trim(), read: new Date().toISOString().slice(0, 10) } };
}

/** The Essences and Alloys by the name the game gives them, where POE2HTC spells one its own way ("Perfect Essence of Horror", "The Runebinders Alloy"). */
function inGameNames(mods, items) {
  const bare = (name) => name.toLowerCase().replace(/[^a-z]/g, '');
  const real = new Map(Object.entries(items).filter(([id, v]) => id.includes('/Currency/') && v.name).map(([, v]) => [bare(v.name), v.name]));
  const named = (tier) => ({ ...tier, name: real.get(bare(tier.name)) ?? real.get(bare(tier.name).replace(/^perfect/, '')) ?? tier.name });
  return mods.map((m) => (['essence', 'perfect_essence'].includes(m.source) ? { ...m, tiers: m.tiers.map(named) } : m));
}

/**
 * Two Alloys land a modifier that's in more than one family, and POE2HTC keeps only the first. In the game's data a Swift Alloy's Cast Speed on
 * gloves can't join a rolled Attack Speed, nor a Transcendent Alloy's Attributes a Dexterity or Intelligence one. Each by its id in RePoE.
 */
const IN_MORE_FAMILIES = [
  ['AlloyCastSpeedGloves1', /^Gloves_.*\/PerfectEssence_IncreasedCastSpeed$/], ['AlloyAttackSpeedRing1', /^Rings\/PerfectEssence_IncreasedCastSpeed$/],
  ['AlloyAttributeIncreasedLocalPhysicalDamageHybrid1', /\/PerfectEssence_Strength$/],
];
function inAllFamilies(mods, theirs) {
  const inAll = ([id, ours]) => {
    const { groups } = theirs[id] ?? {};
    const found = mods.filter((m) => ours.test(m.id));
    if (!groups || !found.length || found.some((m) => m.family !== groups[0])) throw new Error(`${id} isn't what it was in RePoE or in POE2HTC. Look at IN_MORE_FAMILIES in build/build-engine.mjs.`);
    return found.map((m) => [m.id, groups]);
  };
  const families = new Map(IN_MORE_FAMILIES.flatMap(inAll));
  return mods.map((m) => (families.has(m.id) ? { ...m, families: families.get(m.id) } : m));
}

/** Each rolled or desecrated modifier's id in the game, with the family and name our tiers know it by. Path of Building's text has only the id. */
function affixIds(theirs, ours) {
  const key = (type, family, name) => [type, family, name].join('|');
  const known = new Set(ours.flatMap((m) => m.tiers.map((t) => key(m.type, m.family, t.name))));
  return Object.fromEntries(Object.entries(theirs).filter(([, m]) => known.has(key(m.generation_type, m.groups[0], m.name))).map(([id, m]) => [id, [m.groups[0], m.name]]));
}

/** From RePoE: currency names with the ids GGG's exchange feed uses, the Bloodforged modifiers, and the ids of the others. */
function writeLists(folder, { items, mods, stamp }, bases, ours) {
  const ids = {};
  for (const [id, v] of Object.entries(items)) if (/\/(Currency|SoulCores)\//.test(id) && v.name) ids[v.name] ??= id;
  writeFileSync(join(folder, 'currency.json'), JSON.stringify(ids));
  writeFileSync(join(folder, 'bloodmarks.json'), JSON.stringify({ ...stamp, ...bloodmarks(mods, items, bases) }));
  writeFileSync(join(folder, 'affix-ids.json'), JSON.stringify(affixIds(mods, ours)));
}

const tmp = mkdtempSync(join(tmpdir(), 'htc-'));
const src = join(tmp, 'src');
const made = join(tmp, 'engine');
try {
  mkdirSync(src);
  mkdirSync(made);
  let commit = process.argv[2];
  let source;
  if (commit) {
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('Give the full 40-character commit.');
    const repo = join(tmp, 'git');
    git(['init', '-q', repo]);
    git(['fetch', '-q', '--depth', '1', 'https://github.com/Dboire9/POE2_HTC', commit], repo);
    source = gzipSync(git(['archive', '--format=tar', 'FETCH_HEAD', ...KEPT], repo), { level: 9 });
  } else {
    commit = JSON.parse(readFileSync(join(OUT, 'version.json'), 'utf8')).commit;
    source = readFileSync(join(OUT, 'source.tar.gz'));
  }
  // Both ways build from the archive, so a file missing from it shows up now and not the day we need it.
  writeFileSync(join(tmp, 'source.tar.gz'), source);
  run(TAR, ['-xzf', join(tmp, 'source.tar.gz'), '-C', src]);
  git(['init', '-q'], src);
  const patch = JSON.parse(readFileSync(join(src, 'data/shipped-patch.json'), 'utf8')).patch;
  if (!KEPT.includes(`data/patches/${patch}`)) throw new Error(`POE2HTC now ships patch ${patch}. Update KEPT.`);
  // Stops here if a patch no longer fits. engine/ is only replaced once everything has worked.
  for (const name of PATCHES) git(['apply', '--whitespace=nowarn', join(ROOT, `build/${name}.patch`)], src);
  cpSync(join(ROOT, 'build/entry.ts'), join(src, 'entry.ts'));
  // The jewels go into POE2HTC's own data files, so that its script finds the trade site's names for their modifiers with the rest.
  const dataFile = (f) => join(src, `data/patches/${patch}/${f}.json`);
  const [modsFile, basesFile] = ['mods', 'base_items'].map((f) => JSON.parse(readFileSync(dataFile(f), 'utf8')));
  const repoe = await readRePoE();
  const emotions = JSON.parse(readFileSync(join(ROOT, 'build/emotions.json'), 'utf8'));
  const added = jewels(repoe.mods, repoe.items, emotions);
  const { changes, checked } = JSON.parse(readFileSync(join(ROOT, 'build/weight-corrections.json'), 'utf8'));
  const weighed = corrected([...modsFile.mods, ...added.mods], changes);
  writeFileSync(dataFile('mods'), JSON.stringify({ ...modsFile, mods: inAllFamilies(inGameNames(weighed.mods, repoe.items), repoe.mods) }));
  writeFileSync(dataFile('base_items'), JSON.stringify({ ...basesFile, items: [...basesFile.items, ...added.items] }));
  run(process.execPath, [join(src, 'tools/refresh/gear_trade_stats.mjs')], src);
  // Two helper files we load also hold a hook for the website. We never call it, so React stays out.
  writeFileSync(join(src, 'no-react.ts'), "export const useSyncExternalStore = () => { throw new Error('website only'); };\n");
  await build({
    absWorkingDir: src,
    entryPoints: [join(src, 'entry.ts')], outfile: join(made, 'engine.mjs'), bundle: true, platform: 'node', format: 'esm',
    alias: { '@': join(src, 'src'), react: join(src, 'no-react.ts') }, define: { 'import.meta.env': '{}' }, logLevel: 'warning', legalComments: 'inline',
    banner: { js: '// Generated by build/build-engine.mjs from POE2HTC (AGPL-3.0, see LICENSE). Do not edit.' },
  });
  const { shipModsFile } = await import(`${pathToFileURL(join(made, 'engine.mjs'))}?${Date.now()}`);
  writeFileSync(join(made, 'mods.json'), JSON.stringify(shipModsFile(JSON.parse(readFileSync(dataFile('mods'), 'utf8')))));
  cpSync(dataFile('base_items'), join(made, 'base_items.json'));
  writeLists(made, repoe, basesFile.items, weighed.mods);
  // The patch folder's name lags behind: the modifiers say themselves which game version they were read from.
  const { source: from, generated: dataDate } = modsFile;
  const client = /client ([\d.]+)/.exec(from)?.[1];
  if (!client) throw new Error('POE2HTC no longer says which game version its modifiers are from.');
  cpSync(join(src, 'LICENSE'), join(made, 'LICENSE'));
  writeFileSync(join(made, 'source.tar.gz'), source);
  writeFileSync(join(made, 'version.json'), `${JSON.stringify({ engine: 'https://github.com/Dboire9/POE2_HTC', commit, patch, client, dataDate, repoe: repoe.client, jewels: { modifiers: repoe.stamp, emotions: emotions.source }, corrections: { checked, made: changes.length - weighed.left.length, left: weighed.left } }, null, 1)}\n`);
  rmSync(OUT, { recursive: true, force: true });
  cpSync(made, OUT, { recursive: true });
  console.log(`Built engine/ from POE2HTC ${commit.slice(0, 8)}, modifiers from game version ${client}, currency list, jewels and Bloodforged modifiers from ${repoe.client}. ${changes.length - weighed.left.length} of ${changes.length} corrected weights are in.`);
  for (const why of weighed.left) console.log(`  Not made: ${why}. If it's settled, take it out of build/weight-corrections.json.`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
