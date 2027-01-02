// What each move does to the item, in one plain phrase: "Adds a suffix", "Takes the green affix off". Green is how the game writes a desecrated affix.
// By the move's own words, so there are no odds in here. A currency, omen or bone without a phrase gets none, and the check fails on it.

const SIDE = { Sinistral: 'prefix', Dextral: 'suffix' };
/** What the catalysts make likelier. */
const KINDS = { Flesh: 'Life', Neural: 'Mana', Carapace: 'defence', "Uul-Netol's": 'Physical', "Xoph's": 'Fire', "Tul's": 'Cold', "Esh's": 'Lightning', "Chayula's": 'Chaos', Reaver: 'attack', Sibilant: 'caster', Skittering: 'speed', Adaptive: 'attribute', Necrotic: 'minion' };
const LICHES = { Blackblooded: 'Kurgal', Liege: 'Amanamu', Sovereign: 'Ulaman' };
const FLUXES = { Blazing: 'Fire', Chilling: 'Cold', Crackling: 'Lightning', Void: 'Chaos' };
const ALDUR = { Passion: 'Cold and Lightning affix into Fire', Ire: 'Fire and Cold affix into Lightning', Breath: 'Fire and Lightning affix into Cold', Betrayal: 'Fire, Cold and Lightning affix into Chaos' };
const POOLS = ["Uhtred's Sidereus", "Kolr's Hunt", "Vorana's Carnage", "Thrud's Might", "Medved's Tending", "Katla's Gloom"]; // each brings affixes of its own
const FITS = [[/Exaltation$/, /Exalted/], [/Annulment$|of Light$/, /Annulment/], [/Erasure$|Whittling$/, /Chaos/], [/Crystallisation$/, /Essence|Alloy/], [/Necromancy$|Echoes$|of the (Blackblooded|Liege|Sovereign)$/, /bone$|Jawbone$|Rib$|Collarbone$|Cranium$/]];

const a = (what) => `${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what}`;
/** "Omen of Dextral Exaltation and 20% quality from Tul's Catalysts", one by one. */
const partsOf = (rest) => rest.split(/, | and (?=Omen|\d+% quality)/).filter(Boolean);
/** Which side a move works on: the one its omen names, or the only one with room. */
const sideOf = (omens, open) => Object.entries(SIDE).find(([name]) => omens.some((o) => o.includes(name)))?.[1] ?? (open && open.prefix !== open.suffix ? (open.prefix ? 'prefix' : 'suffix') : undefined);

function exalted({ omens, more, side }) {
  const isTwo = omens.includes('Omen of Greater Exaltation');
  const adds = isTwo ? `Adds 2 ${side ? `${side}es` : 'affixes'}` : `Adds ${a(side ?? 'affix')}`;
  const kind = KINDS[/from (?:Refined )?(.+) Catalysts?$/.exec(more.find((m) => m.includes('quality')) ?? '')?.[1]];
  return kind ? `${adds}, ${isTwo ? 'the first' : ''} more likely ${a(kind)} one`.replace('  ', ' ') : adds;
}
function chaos({ omens }) {
  const named = sideOf(omens);
  const lowest = omens.includes('Omen of Whittling');
  return lowest || named ? `Swaps ${lowest ? 'the lowest-level' : 'a random'} ${named ?? 'affix'} for a new affix` : 'Swaps one random affix for another';
}
/** An Alloy, a Perfect Essence or an emotion: something goes, and its own affix comes on. */
const swapped = (own) => ({ omens, note }) => `Swaps ${note.startsWith('removes the desecrated') ? 'the green affix' : `a random ${sideOf(omens) ?? 'affix'}`} for ${own}`;
function abyss({ omens, then }) {
  const what = sideOf(omens) ?? 'affix';
  return then ? `Swaps a random ${what} for one you pick out of 3` : `Swaps a random ${what} for the Mark. Then use a bone on it`;
}
function bone({ omens, note, side, isMarked }) {
  const lich = Object.entries(LICHES).find(([name]) => omens.some((o) => o.endsWith(name)))?.[1];
  const goes = /replaces a (prefix|suffix|mod)/.exec(note)?.[1].replace('mod', 'affix');
  const picks = `you pick out of 3${lich ? `, one of them ${lich}'s` : ''}${omens.includes('Omen of Abyssal Echoes') ? '. You can reroll the 3 once' : ''}`;
  return isMarked ? `Turns the Mark into an affix ${picks}` : goes ? `Swaps a random ${goes} for a green one ${picks}` : `Adds a green ${side ?? 'affix'} ${picks}`;
}
/** What a Hide, a Bloodstone or a vial is put on: "the desecrated mod + any unwanted prefix" as "the green affix and a prefix you don't want". */
function marked(note) {
  const all = note.replace(/^mark /, '').replace(/, (use a .*, )?(reveal|leave it closed)$/, '').split(' + ').map((what) => what
    .replace(/^any unwanted (\w+)$/, "a $1 you don't want").replace(/^(\d+) unwanted (\w+)$/, "$1 $2 you don't want").replace(/^the desecrated (mod|suffix)$/, (_, kind) => `the green ${kind === 'mod' ? 'affix' : kind}`)
    .replace(/^the blocking (\w+)$/, (_, kind) => `the ${kind === 'mod' ? 'affix' : kind} that's in the way`).replace(/^(\d+) blocking mods$/, "the $1 affixes that are in the way"));
  return { what: all.join(' and '), isOne: all.length === 1 && !/^(the )?\d/.test(all[0]) };
}
function hide({ note }) {
  const { what, isOne } = marked(note || 'mark any unwanted mod');
  if (/leave it closed$/.test(note)) return `Closes ${what}. It's a new one once you reforge`;
  return `Swaps ${what} for ${isOne ? 'a new fractured one' : 'new fractured ones'}${/use a Fracturing Orb/.test(note) ? '. The orb fractures another before that' : ''}`;
}

/** What each does, by its name. `side` is the one it has to land on, if there's only one. */
const DOES = [
  [/^(Greater |Perfect )?Orb of Transmutation$/, () => 'Makes it magic, with 1 affix'],
  [/^(Greater |Perfect )?Orb of Augmentation$/, ({ side }) => `Adds ${a(side ?? 'affix')}`],
  [/^(Greater |Perfect )?Regal Orb$/, () => 'Makes it rare, and adds an affix'],
  [/^Orb of Alchemy$/, () => 'Makes it rare, with 4 affixes'],
  [/^(Greater |Perfect )?Exalted Orb$/, exalted],
  [/^Orb of Annulment$/, ({ omens }) => (omens.includes('Omen of Light') ? 'Takes the green affix off' : `Takes a random ${sideOf(omens) ?? 'affix'} off`)],
  [/^(Greater |Perfect )?Chaos Orb$/, chaos],
  [/^Fracturing Orb$/, ({ note }) => `Fractures one random affix, so it stays for good${note ? '. Then every closed mark becomes a new one' : ''}`],
  [/^Essence of the Abyss$/, abyss],
  [/^Essence of the Breach$/, swapped('a fractured +20% to maximum quality')],
  [/^(Perfect Essence\b.*|Essence of (Delirium|Horror|Hysteria|Insanity|the Sanguar)|Bloodbound Essence|.* Alloy)$/, swapped('its own')],
  [/^(Lesser |Greater )?Essence\b.*$/, ({ note }) => `Makes it rare, and ${note ? note.replace('free', 'empty') : 'adds its own affix'}`],
  [/^(Gnawed|Preserved|Ancient) (bone|Jawbone|Rib|Collarbone|Cranium)$/, bone],
  [/ (Hide|Iron|Gold)$|^Raw Bloodstone$/, hide],
  [/^Bloodvial of /, ({ note }) => `Swaps ${marked(note || 'mark any unwanted suffix').what} for a fractured one of the vial's own`],
  [/^Reforge the closed marks$/, () => 'Turns every closed mark into a new fractured affix'],
  [/ Flux$/, ({ name }) => FLUXES[name.split(' ')[0]] && `Turns a resistance into ${FLUXES[name.split(' ')[0]]} Resistance`],
  [/Potent Liquid Contempt$/, () => 'Swaps a random affix for a fractured one that makes room for a third prefix or suffix'],
  [/Potent Liquid Ferocity$/, () => 'Swaps a random affix for one that makes your prefixes or your suffixes stronger'],
  [/ Liquid |^Liquid /, swapped('its own')],
  [/ of Aldur$/, ({ name }) => ALDUR[name.split(' ')[0]] && `Turns every ${ALDUR[name.split(' ')[0]]}`],
  [/^Serle's Triumph$/, () => 'Lets it hold one more suffix'],
  [/^Astrid's Creativity$/, () => 'Lets it hold two crafted affixes'],
  [/./, ({ name }) => POOLS.includes(name) && 'Lets it roll the rune\'s own affixes too'],
];

/**
 * What a move does, by the words the engine and solve.mjs have for it: "Greater Exalted Orb with Omen of Dextral Exaltation". Nothing for one it doesn't
 * know. `open` says which sides of the item have room, if that's known, and `isMarked` whether an Essence of the Abyss has been on it.
 */
export function doesOf(action, { open, isMarked } = {}) {
  if (/^Start over/.test(action)) return 'Starts again on a clean white one'; // "with a new base" is no omen
  const [what, ...notes] = action.replace(/^socket /i, '').split(' · ');
  const [first, then] = what.split(', then a ');
  const [name, ...rest] = first.replace(/ or .*$/, '').split(' with '); // one of two essences
  const more = partsOf(rest.join(' with '));
  const omens = more.filter((m) => m.startsWith('Omen of '));
  const isKnown = more.every((m) => (m.startsWith('Omen of ') ? FITS.some(([omen, orb]) => omen.test(m) && orb.test(name)) : /^\d+% quality from /.test(m)));
  const phrase = isKnown && DOES.find(([is]) => is.test(name))?.[1]({ name, omens, more, then, note: notes.find((n) => !n.startsWith('Echoes')) ?? '', side: sideOf(omens, open), isMarked });
  return phrase || undefined;
}
