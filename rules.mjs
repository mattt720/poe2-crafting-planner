// Reads the two ledgers: rules.txt (small interactions, and the switches their `engine:` lines set) and mechanics.txt (which
// currencies are in the game, and which of them the planner covers).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Every switch the engine has for a rule. abyssLoop is ours: it offers the Essence of the Abyss move at all. */
const SWITCHES = ['abyssLoop', 'abyssRepeats', 'markFloor', 'markFloorMost', 'vialOnMagic', 'breachOnFractured', 'rareMark', 'rareChill', 'voidOnHybrids', 'marksKeepSide', 'marksWait', 'marksFree', 'exaltOmensStack', 'catalystsBesideOmens', 'catalystsBoostBoth', 'boneOnFullSide'];
/** The numbers for a last step on a finished item: sanctify.mjs and vaal.mjs. The engine never sees them. */
const FINISHING = ['sanctifyFrom', 'sanctifyTo', 'sanctifyRoundsUp', 'qualityUsual', 'qualityCap', 'breachQuality', 'infuserPast', 'infuserCorrupts', 'infuserTwos', 'vaalNothing', 'vaalEnchants', 'vaalRerolls', 'vaalPast', 'vaalMostRerolls'];
const STATUSES = ['league', 'core', 'changed', 'removed', 'unknown'];
/** What "matters" can say, besides a level range. The first two stand for several of the engine's kinds of item. */
const KINDS = {
  armour: ['Body_Armours', 'Boots', 'Gloves', 'Helmets', 'Targes', 'Crest_Shields', 'Tower_Shields', 'Bucklers', 'Foci'],
  weapons: ['Bows', 'Crossbows', 'Daggers', 'OneHand_Maces', 'TwoHand_Maces', 'OneHand_Swords', 'TwoHand_Swords', 'Quarterstaves', 'Sceptres', 'Spears', 'Staves', 'Talismans', 'Wands'],
  Quivers: ['Quivers'], Rings: ['Rings'], Amulets: ['Amulets'], Belts: ['Belts'], jewels: ['Jewels'], any: [], nothing: [], 'a wanted resistance': [], 'three on one side': [], levels: [],
};
/** The wearer's own resistances, maximum ones and hybrids included: what a Flux can hit. It leaves out "all Elemental Resistances", minions' and penetration. */
const RESISTANCE = /\/(\w+_)?((Crafted)?Jewel)?(Maximum)?(Fire|Cold|Lightning|Chaos|Elemental)?(AndChaosDamage)?Resist(ances?)?$/;
const LEVELS = /^level (\d+)-(\d+)$/;

const ledger = (file) => readFileSync(join(import.meta.dirname, file), 'utf8');
const valueOf = (text) => (text === 'on' ? true : text === 'off' ? false : /^\d+$/.test(text) ? Number(text) : undefined);
const parts = (text = '') => text.split(',').map((x) => x.trim()).filter(Boolean);

/** A ledger's records. Both files have the same format: "name: value" lines, and a blank line between records. */
function readRecords(file, text, needed) {
  const blocks = text.replace(/\r/g, '').split('\n').filter((l) => !l.startsWith('#')).join('\n').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const records = blocks.map((block) => {
    const record = Object.fromEntries(block.split('\n').map((line) => {
      const at = line.indexOf(': ');
      if (at < 1) throw new Error(`${file}: "${line}" isn't "name: value".`);
      return [line.slice(0, at), line.slice(at + 2).trim()];
    }));
    for (const k of needed) if (!record[k]) throw new Error(`${file}: ${record.id ?? block.slice(0, 40)} has no "${k}".`);
    return record;
  });
  const twice = records.find((r, i) => records.findIndex((x) => x.id === r.id) !== i);
  if (twice) throw new Error(`${file}: there are two records called ${twice.id}.`);
  return records;
}

// ---- mechanics.txt
/** The mechanics, with `items`, `words`, `bases` and `matters` as lists. A currency the game doesn't have, or one in two records, stops everything. */
export function readMechanics(text = ledger('mechanics.txt')) {
  const real = JSON.parse(ledger('engine/currency.json'));
  const owner = new Map();
  return readRecords('mechanics.txt', text, ['id', 'name', 'league', 'status', 'items', 'covered', 'gaps', 'source', 'last_checked']).map((r) => {
    const stop = (why) => { throw new Error(`mechanics.txt: ${r.id} ${why}`); };
    if (!STATUSES.includes(r.status)) stop(`has the status "${r.status}". It takes: ${STATUSES.join(', ')}.`);
    if (!['yes', 'part', 'no'].includes(r.covered)) stop('needs "covered" to be yes, part or no.');
    const items = r.items === 'none' ? [] : parts(r.items);
    for (const name of items) {
      if (!(name in real)) stop(`names "${name}", which isn't in engine/currency.json. If it's new, rebuild that list: node build/build-engine.mjs.`);
      if (owner.has(name)) stop(`names "${name}", which ${owner.get(name)} already has.`);
      owner.set(name, r.id);
    }
    const matters = parts(r.matters ?? (r.covered === 'yes' ? 'any' : stop('needs "matters", because it isn\'t fully covered.')));
    const odd = matters.find((m) => !(m in KINDS) && !LEVELS.test(m));
    if (odd) stop(`says it matters for "${odd}". It takes: ${Object.keys(KINDS).join(', ')}, or level 1-100.`);
    return { ...r, items, words: parts(r.words), bases: parts(r.bases), matters };
  });
}

/** Whether a mechanic is never used in this league: gone, not known to be in the game, or from a league that's over and not seen in this one yet. */
export const isOff = (m, league) => m.status === 'removed' || m.status === 'unknown' || (m.status === 'league' && m.league !== league);

/** Whether a mechanic could change the answer for this item: `category` and `wanted` as the engine names them, `three` for a jewel that wants three on one side, `levels` for "+# to Level of all ... Skills". */
function couldMatter(m, { category, level, wanted, three, levels }) {
  const [low, high] = m.matters.map((x) => LEVELS.exec(x)).find(Boolean)?.slice(1).map(Number) ?? [1, 100];
  const fits = (x) => x === 'any' || KINDS[x]?.includes(category) || (x === 'a wanted resistance' && wanted.some((id) => RESISTANCE.test(id))) || (x === 'three on one side' && three) || (x === 'levels' && levels);
  return level >= low && level <= high && m.matters.some(fits);
}

/** What an answer in this league has to own up to for this item: `unpriced` for what the engine can't do, `off` for what it could but isn't let, `changed` for what moved and hasn't been rechecked. */
export function gapsFor(mechanics, item, league) {
  const here = mechanics.filter((m) => couldMatter(m, item));
  return {
    unpriced: here.filter((m) => !isOff(m, league) && m.covered !== 'yes').map((m) => (m.covered === 'no' ? m.name : m.gaps)),
    off: here.filter((m) => isOff(m, league) && m.covered !== 'no').map((m) => m.name),
    changed: here.filter((m) => m.status === 'changed'),
  };
}

/** The rules that hold for this kind of item. One with no "matters" holds for them all. */
export const rulesFor = (rules, item) => rules.filter((r) => couldMatter(r, item));

/**
 * Unproven rules about using two things together. The way round one is to keep those apart, not to leave either out: `off` is the switch for that,
 * `without` how an answer says it, `call` what `--without` takes and `field` what a craft file says "no" to.
 */
export const APART = {
  'catalysts-beside-another-omen': { off: 'catalystsBesideOmens', without: 'catalysts beside another omen', call: 'stacked catalysts', field: 'stackedCatalysts' },
  'necromancy-on-a-full-side': { off: 'boneOnFullSide', without: 'Necromancy omens on a full side', call: 'full-side necromancy', field: 'fullSideNecromancy' },
};

/** Whether the rule that sets this switch is still waiting on a test. */
export const isUnsure = (rules, name) => rules.some((r) => r.status.startsWith('recheck') && r.engine.includes(name));

// ---- rules.txt
/**
 * `{ rules, switches, finishing }`: what the engine goes by, and what sanctify.mjs and vaal.mjs do. A switch nobody knows, or one that isn't set, stops everything: a silent default would be a wrong rule.
 * Each rule also gets `mechanics`, the ids of what it depends on, and `trigger`, the currencies that set it off: its first entry, which can be "this or that", or "this with that", and then one move has to have both (`together`, the currencies of each side).
 */
export function readRules(mechanics = readMechanics()) {
  const rules = readRecords('rules.txt', ledger('rules.txt'), ['id', 'rule', 'depends_on', 'source', 'last_checked', 'status', 'engine']).map((r) => {
    const [first, ...rest] = parts(r.depends_on);
    const sides = first.split(' with ').map((side) => side.split(' or ').map((x) => x.trim()));
    const meant = (name) => {
      const mechanic = mechanics.find((m) => m.items.includes(name) || m.name === name);
      if (!mechanic) throw new Error(`rules.txt: ${r.id} depends on "${name}", which is neither a currency nor a name in mechanics.txt.`);
      return { mechanic, items: mechanic.items.includes(name) ? [name] : mechanic.items };
    };
    const on = [...sides.flat(), ...rest].map(meant);
    const together = sides.map((side) => side.flatMap((name) => meant(name).items));
    const matters = parts(r.matters ?? 'any');
    const odd = matters.find((m) => !(m in KINDS));
    if (odd) throw new Error(`rules.txt: ${r.id} says it matters for "${odd}". It takes: ${Object.keys(KINDS).join(', ')}.`);
    return { ...r, matters, mechanics: [...new Set(on.map((d) => d.mechanic.id))], trigger: together.flat(), ...(sides.length > 1 && { together }) };
  });
  const pairs = rules.filter((r) => !r.engine.startsWith('none')).flatMap((r) => r.engine.split(',').map((p) => [r.id, ...p.split('=').map((x) => x.trim())]));
  for (const [id, name, value] of pairs) {
    if (![...SWITCHES, ...FINISHING].includes(name) || valueOf(value ?? '') === undefined) throw new Error(`rules.txt: ${id} sets "${name} = ${value}", which the engine doesn't have.`);
  }
  const share = pairs.find(([, name, value]) => ['rareMark', 'rareChill'].includes(name) && !(valueOf(value) >= 1 && valueOf(value) <= 100));
  if (share) throw new Error(`rules.txt: ${share[0]} sets "${share[1]} = ${share[2]}". It's a percentage of an equal share, so 1 to 100.`);
  const twice = pairs.find(([, name], i) => pairs.findIndex(([, n]) => n === name) < i);
  if (twice) throw new Error(`rules.txt: ${twice[0]} sets "${twice[1]}", and so does another rule. Only one can.`);
  const set = Object.fromEntries(pairs.map(([, name, value]) => [name, valueOf(value)]));
  const unset = [...SWITCHES, ...FINISHING].filter((s) => !(s in set));
  if (unset.length) throw new Error(`rules.txt: no rule sets ${unset.join(', ')}.`);
  const [switches, finishing] = [SWITCHES, FINISHING].map((names) => Object.fromEntries(names.map((s) => [s, set[s]])));
  return { rules, switches, finishing };
}
