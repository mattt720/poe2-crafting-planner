// One solve of one craft by POE2HTC's engine, how often its plan comes to each state, and what it uses. Runs in a thread of
// its own (solveApart), so the plain answer and the what-ifs take as long as one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as E from './engine/engine.mjs';

import { fluxTable, fluxesFor, rollsAs } from './fluxes.mjs';
import { handOf, isAt, isOneMove } from './moves.mjs';
import { itemsLike, looksIn, seenIn } from './lines.mjs';
import { linesFor } from './recipe.mjs';
import { isTimed, paced, weightOf, wholeOf, withTime } from './pace.mjs';
import { itemsWith, planned, stagesOf } from './stages.mjs';
import { packPlan, unpackPlan } from './packed.mjs';
import { namedIn, playedEightyOf, playedThrough, takesOn } from './plays.mjs';
import { nameListings, priceAt } from './prices.mjs';
import { inRuns, pacedFor, percents, together } from './progress.mjs';
import { atTheEnd, getsNowhere, hasLockedJunk, isOver, mapOf, rowsOf, weightLeft } from './rows.mjs';
import { inTurn } from './turns.mjs';

const UNSET = { ...E.RULES };
const SURE = 0.01; // a craft is played out until its average is this sure, so that a fast and a slow computer do as many
const LONGEST = 15_000; // but no longer than this. Most take under 4 seconds, and a staff or wand with two good modifiers 5 to 12
const LIMITS = { maxMillis: 60_000, withBonesMillis: 240_000 }; // ms of its own work the engine gets, about three times what the biggest craft that settles needs on the owner's PC, so that a slow or busy one settles it too
export const NO_CLOCK = { maxMillis: Infinity, withBonesMillis: Infinity };
const [ONE_OF_SOME, NEARLY_ALL, ANOTHER_TRY] = [0.3, 0.9, 0.4]; // of what's left of a solve, for the bar: the white base's plan where an item needs its own after it, where it mostly doesn't, and each try at its own
const TIMES = 2; // as much work for each affix more, about: 3 s for two, 6 for four and 40 to 200 for six
const GUESSES = 20; // at what starting over is worth. Seven is the most I've counted
const OVER = 'Start over';
const OR = ' or '; // how the engine writes a modifier that can be either of two
const SETTLED = 0.003; // of the item's cost: as close as a guess has to be
const HAIR = 1e-7; // of a weight: enough to tell two apart, and too little to move a cost
const SOCKET_WORTH = 0.1; // of a craft's whole cost, its first base included: Astrid's Creativity has to save this much before it gets the rune socket. A guess at what the socket is worth to him
const ASTRIDS_LISTING = `rune:${E.ASTRIDS}`;
/** Whether an item has that rune in. It may hold a second crafted modifier then, for good. */
export const isSocketed = (held) => Boolean(held?.runes?.includes(E.ASTRIDS));
const abyssListing = (baseId) => `essence:perfect:${rollsAs(baseId)}/PerfectEssence_EssenceAbyss`;
/** What the sheet charges for an essence it doesn't list, by its level. An essence or emotion with no price of its own would take that, which is some other one's. */
const ANY_ESSENCE = /^(perfect_essence|essence(_lesser|_greater)?)$/;
/** The Mark that essence puts on. The game's data has it as a prefix, and it goes on either side. */
export const isLordsMark = (modId) => /\/PerfectEssence_EssenceAbyss$/.test(modId);
const json = (file) => JSON.parse(readFileSync(join(import.meta.dirname, 'engine', file), 'utf8'));
const CURRENCY = json('currency.json');

/**
 * The game data, with the Bloodforged modifiers in. `wanted` are the modifiers the craft is after, and the rest is what we doubt:
 * `weight` multiplies their weights, `runeWeight` those of everything a rune adds, and `bloodmark` is how likely a wanted
 * Bloodmark is, next to an equal share of its vial. `choices` are the ones of which any will do: the engine takes two with the same
 * weights for one another, and then uses no Hides or Fracturing Orbs, so each gets a hair more than the one before.
 */
export function gameData(wanted = [], { weight = 1, runeWeight = 1, bloodmark = 1 } = {}, choices = []) {
  const file = json('mods.json');
  const items = json('base_items.json');
  const marks = json('bloodmarks.json');
  const hair = (id) => 1 + HAIR * (choices.indexOf(id) + 1);
  const times = (m) => (m.id.includes('/Rune_') ? runeWeight : 1) * (wanted.includes(m.id) ? weight : 1) * hair(m.id);
  const scaled = (m) => { const x = times(m); return x === 1 ? m : { ...m, tiers: m.tiers.map((t) => ({ ...t, weight: t.weight * x })) }; };
  // Nobody publishes these weights, so each is 1. Among n, a chance of x/n takes a weight of x(n-1)/(n-x).
  const share = (id, n) => (bloodmark === 1 || n < 2 || !wanted.includes(id) ? 1 : (bloodmark * (n - 1)) / (n - bloodmark));
  const blood = Object.entries(marks.bases).flatMap(([base, vials]) => [...new Set(Object.values(vials).flat())].map((id) => {
    const { text, ranges, families, level } = marks.mods[id];
    const n = Math.max(...Object.values(vials).filter((ids) => ids.includes(id)).map((ids) => ids.length));
    return { id: `${base}/${id}`, source: 'bloodforged', type: 'suffix', family: families[0], families, tags: [], fractures: true, text, tiers: [{ name: 'Bloodforged', ilvl: level, weight: share(`${base}/${id}`, n) * hair(`${base}/${id}`), ranges }] };
  }));
  const withVials = (b) => (marks.bases[b.id] ? { ...b, pools: { ...b.pools, bloodforged: Object.fromEntries(Object.entries(marks.bases[b.id]).map(([vial, ids]) => [vial, ids.map((id) => `${b.id}/${id}`)])) } } : b);
  return E.indexPatch({ ...file, mods: [...file.mods.map(scaled), ...blood] }, { ...items, items: items.items.map(withVials) });
}

export const isJewel = (base) => base.category === 'Jewels';
/** How many of each a base holds, by rarity: `{ magic: { prefix, suffix }, rare }`. */
export const roomsOf = (base) => Object.fromEntries(['magic', 'rare'].map((rarity) => [rarity, Object.fromEntries(['prefix', 'suffix'].map((side) => [side, E.sideLimit(rarity, side, E.limitsOf(base))]))]));
/** What to call a base whose weights nobody has measured: swords and daggers came after the test that measured the rest. */
export const unmeasured = (base) => (/_Swords$/.test(base.category) ? 'sword' : base.category === 'Daggers' ? 'dagger' : undefined);

/** These wanted modifiers, one for each place they take: choices of which any one will do share theirs. */
export const placesOf = (targets) => targets.filter((t, i) => t.slot === undefined || targets.findIndex((x) => x.slot === t.slot) === i);

/** Whether the Bloodmark a craft wants is Immune to Chill, the one the owner has a feel for (`rules.txt`, bloodmark-odds). */
export const wantsChill = (craft) => craft.targets.some((t) => t.modId.endsWith('/ConquerorsBootsImmuneToChill1'));

/** The Bloodvials that bring this modifier to this base, as `[vial, its whole list]`. None for any other modifier. */
export const vialsFor = (data, baseId, modId) => Object.entries(data.bases.get(baseId).pools.bloodforged ?? {}).filter(([, ids]) => ids.includes(modId));

/** "+28 to Strength (T2+)": the modifier's text at the lowest roll that counts, or with every roll that does (`ranged`). */
export function modLabel(mod, tierDisplay, ranged) {
  const tier = mod.tiers[mod.tiers.length - tierDisplay];
  const rolls = (tier?.ranges ?? []).map(([low, high]) => (ranged && high !== low ? `${low}-${high}` : low));
  let i = 0;
  const text = mod.text.replace(/\n/g, ' / ').replace(/#/g, () => rolls[i++] ?? '#');
  return mod.tiers.length === 1 ? text : `${text} (T${tierDisplay}${tierDisplay > 1 ? '+' : ''})`;
}

/** An essence's modifier that the engine lets stand in for a wanted one, like Enhancement's for %Armour. */
function standIn(data, baseId, text) {
  const from = [...data.mods.values()].find((m) => m.source === 'essence' && m.text === text && m.id.startsWith(`${rollsAs(baseId)}/`));
  return from ? `the ${from.tiers[0].name.replace(/^(Lesser|Greater) /, '')} modifier` : text.replace(/\n/g, ' / ');
}

// ---- The plan as a graph: each state of the item is a node with one best move, each outcome an edge.

/** How often each state comes up from `root` until the item is finished or started over, and the chance it is started over. */
function visitsOnce(graph, root, white) {
  const at = new Map(graph.nodes.map((n, i) => [n.key, i]));
  const [first, count] = [at.get(root), graph.nodes.length];
  const [stays, overs, v] = [new Float64Array(count), new Float64Array(count), new Float64Array(count)];
  const into = graph.nodes.map(() => []);
  for (const e of graph.edges) {
    const [i, j] = [at.get(e.from), at.get(e.to)];
    if (i === j) stays[i] += e.prob;
    else if (e.to === white) overs[i] += e.prob;
    else into[j].push([i, e.prob]);
  }
  // All of them in a row, as plain numbers: a long craft takes over 10,000 sweeps through some 200,000 edges, about 3 s like this and 26 s as lists.
  const from = Uint32Array.from(into.flatMap((all) => all.map(([i]) => i)));
  const share = Float64Array.from(into.flatMap((all) => all.map(([, p]) => p)));
  v[first] = 1;
  for (let sweep = 0, moved = 1; moved > 1e-9 && sweep < 50_000; sweep++) {
    moved = 0;
    for (let j = 0, k = 0; j < count; j++) {
      let sum = j === first ? 1 : 0;
      for (const end = k + into[j].length; k < end; k++) sum += v[from[k]] * share[k];
      const next = sum / (1 - stays[j]);
      moved = Math.max(moved, Math.abs(next - v[j]));
      v[j] = next;
    }
  }
  return { v: Array.from(v), over: v.reduce((sum, x, i) => sum + x * overs[i], 0) };
}

/** How often each state comes up in a whole craft, every start over included. The engine's own visitRate leaves failed tries out. */
function visitsOf(graph, root, white) {
  const first = visitsOnce(graph, root, white);
  if (first.over === 0) return first.v;
  const again = root === white ? first : visitsOnce(graph, white, white);
  const tries = first.over / (1 - again.over);
  return first.v.map((x, i) => x + tries * again.v[i]);
}

/** The graph from a held item, joined to the one from a white base it falls back on. */
function joined(route, whole) {
  const known = new Set(whole.nodes.map((n) => n.key));
  const extra = new Set(route.nodes.filter((n) => !known.has(n.key)).map((n) => n.key));
  return { nodes: [...whole.nodes, ...route.nodes.filter((n) => extra.has(n.key))], edges: [...whole.edges, ...route.edges.filter((e) => extra.has(e.from))] };
}

export const NOT_WORTH_IT = 'This one costs more to save than to replace.';
/** What a solve comes back as when the engine's clock ran out before it had any plan. */
const RAN_OUT = { failed: 'The engine ran out of time on this one.', ranOut: true };
/** When it never got a turn, for want of memory. */
const NO_ROOM = { failed: 'This computer had no room for this one.', ranOut: true, noRoom: true };
/** And when it did, and took more than it's allowed. */
const TOO_BIG = { failed: 'It takes more memory than one solve can have.', ranOut: true, tooBig: true };
/** Whether nothing cheaper can have been missed. A plan can be exact for the craft without an essence or emotion that was too much to work out. */
const isSure = (plan) => plan.bound === 'exact' && !plan.twinsUntried;

/** The white base's plan never meets one of these, so it's planned by itself. */
const isFractured = (held) => [...held.prefixes, ...held.suffixes].some((m) => m.fractured);

/** What a held item's plan needs to be played out: where it starts over, that craft goes on to cost what one from a white base did when it was. */
function playingOn(playing, white, startCost) {
  if (!playing.playOut || !white) return {};
  const size = white.meanCost / (white.costPercentiles.reduce((sum, c) => sum + c, 0) / white.costPercentiles.length); // so that they average what it did
  return { ...playing, playOver: white.costPercentiles.map((c) => startCost + c * size) };
}

/**
 * The plan for a held item the white base's plan never meets, like one with a fractured modifier. The engine can only start
 * such an item over on another one just like it, so that is priced at whatever makes it cost the same as a white base and
 * the whole craft again (`over`). Each solve says how often it starts over, which gives the next guess: the first is `from`. `drop` says why the
 * item isn't worth finishing, if it isn't: no way to, or dearer than `over` even with free copies of it to fall back on. Only a solve
 * the clock didn't cut short can say that. The Omen of Whittling is left out of the first guess, which is only there to find the next, and
 * once it turns out to be too much to work out. `white` is how the white base's plan played out. It gives up, with nothing, on a plan that isn't `worthIt`.
 */
function settled(engine, asked, held, { over, from = over, playOn, white, far, worthIt = () => true }) {
  let [another, sure, omenUntried] = [from, true, false];
  const fits = (cost) => Math.abs(another + cost - over) <= cost * SETTLED;
  const { OmenofWhittling: _, ...omens } = engine.prices.omens;
  const plainer = { ...engine, prices: { ...engine.prices, omens } };
  for (let i = 0; i < GUESSES; i++) {
    const plan = E.runSolve(i === 0 || omenUntried ? plainer : engine, { ...asked, ...playOn, playWhen: fits, kind: 'item', item: held, another }, far(ANOTHER_TRY)).markov;
    if (plan.stoppedEarly) return RAN_OUT;
    if (!plan.applicable) return { failed: plan.reason };
    sure &&= isSure(plan);
    if (!plan.feasible || !plan.nodes?.length) return { drop: `The engine sees no way to finish this one${plan.reason ? `: ${plan.reason}` : ''}.`.replace(...FRACTURED).replace(...TOO_MANY) };
    if (!worthIt(plan)) return {};
    omenUntried ||= Boolean(plan.omenUntried);
    if (fits(plan.expectedCost)) return { another, plan: { ...plan, omenUntried }, replay: plan.replay && { ...plan.replay, stdErr: Math.hypot(plan.replay.stdErr, (plan.replay.movesPerCraft.restart ?? 0) * white.stdErr) } };
    const off = another + plan.expectedCost - over;
    if (another === 0 && off > 0) return isSure(plan) ? { drop: NOT_WORTH_IT } : RAN_OUT;
    another = Math.max(0, another - off / (1 + plan.restarts));
  }
  return sure ? { failed: "I couldn't settle what starting over is worth for that item." } : RAN_OUT;
}

/**
 * That plan, with Astrid's Creativity where it pays. What starting over is worth is settled without it first and then with it, because the two differ, and only then are
 * they next to each other. It starts from what it was worth without, where what's left to pay with the rune can only be too low. So as soon as that isn't low enough, it never is.
 * With the rune in already there's nothing to pay for it, nor on the copies.
 */
function planFor(engine, ask, held, { over, isUsed }, playing, white, startCost, far) {
  const { lateRune, ...without } = ask;
  const about = { over, playOn: playingOn(playing, white, startCost), white, far };
  if (isSocketed(held)) return settled(engine, { ...without, runes: [...without.runes, E.ASTRIDS] }, held, about);
  const plain = settled(engine, without, held, about);
  if (!lateRune || plain.failed) return plain;
  const most = plain.drop ? Infinity : (1 - lateRune.worth) * plain.plan.expectedCost;
  const socketed = withSocket(engine, ask, held, { ...about, from: plain.another }, most);
  if (plain.drop && socketed.plan && !isUsed && socketed.plan.expectedCost > (1 - lateRune.worth) * over) return plain; // a new base comes to that, and keeps the socket
  if (socketed.plan || (plain.drop && socketed.failed)) return socketed;
  return socketed.failed ? { ...plain, plan: { ...plain.plan, lateRune: { used: false, untried: true } } } : plain;
}
/** That plan with the rune, where no more than `most` is left to pay. */
const withSocket = (engine, { lateRune, ...ask }, held, about, most) => settled(engine, { ...ask, lateRune: { ...lateRune, only: true } }, held, { ...about, worthIt: (plan) => plan.lateRune.used && plan.expectedCost <= most });

/**
 * The same for an item the white base's plan knows and goes without the rune for, at this `cost`: a tenth of the whole craft is another tenth than one of what's left. It's only
 * played out once it pays, because that takes the white base's plan played out again (`playedWhite`).
 */
function socketedFrom(engine, ask, held, { cost, over, playing, playedWhite, startCost, far }) {
  const most = (1 - ask.lateRune.worth) * cost;
  if (ask.lateRune.price >= most) return {};
  const found = withSocket(engine, ask, held, { over, from: Math.max(0, over - cost), far }, most);
  if (!found.plan || !playing.playOut) return found;
  const white = playedWhite();
  return withSocket(engine, ask, held, { over, from: found.another, playOn: playingOn(playing, white, startCost), white, far }, most);
}

/** What the engine says about a held item whose fractured modifiers are in the way, in plainer words. */
const FRACTURED = [/^.*: “(.+?)” is fractured, so .* leave a (prefix|suffix) free.*$/, "Its fractured \"$1\" can't be changed and you didn't ask for it. So it keeps a $2 slot for good, and what you want doesn't fit beside it."];
const TOO_MANY = [/^.*: target needs (\d) (prefix|suffix)es, and an item holds (\d).*$/, 'Its fractured modifiers leave $3 $2 slots for what you want, and you want $1.'];

const isBreach = ({ fractures, source }) => fractures && source === 'perfect_essence'; // a Bloodvial's modifiers land fractured too, but its own text settles those
/** Whether a craft wants what an Essence of the Breach gives, be it as one of several choices. */
export const wantsBreach = (craft, data) => craft.targets.some((t) => isBreach(data.mods.get(t.modId)));
/** Whether it can't be done without, for an item with these modifiers `on` it. */
const needsBreach = (craft, data, on) => placesOf(craft.targets).some((place) => {
  const choices = place.either ? craft.targets.filter((t) => t.slot === place.slot) : [place];
  return choices.every((t) => isBreach(data.mods.get(t.modId))) && !choices.some((t) => on.some((m) => m.modId === t.modId));
});

/** The fractured modifiers among these that the craft doesn't want, or not at that tier. */
const fracturedJunk = (craft, on) => on.filter((m) => m.fractured && !craft.targets.some((t) => t.modId === m.modId && t.tierDisplay >= m.tierDisplay));
/** Whether something fractured on a held item keeps a slot this craft needs, or is a wanted modifier at too low a tier. The engine says so itself. */
const isCrowded = (craft, data, held) => ['prefix', 'suffix'].some((side) => {
  const wanted = craft.targets.filter((t) => data.mods.get(t.modId).type === side);
  const unwanted = fracturedJunk(craft, held[`${side}es`]);
  return unwanted.length > Math.min(craft.spare?.[`${side}es`] ?? Infinity, E.limitsOf(data.bases.get(craft.baseId))[`${side}es`] - placesOf(wanted).length) || unwanted.some((m) => wanted.some((t) => t.modId === m.modId));
});

/** Why a held item can't become this one, where a modifier that lands fractured decides it. */
function ruledOut(craft, held, data, { breachOnFractured }, breachUnsure) {
  const { room, prefixes, suffixes } = held;
  const on = [...prefixes, ...suffixes];
  const locked = on.some((m) => m.fractured);
  const spoils = fracturedJunk(craft, on).filter((m) => !(craft.contempt?.needed && data.mods.get(m.modId).room)); // that one makes the craft possible
  if (craft.noFracturedJunk && spoils.length) return "It has a fractured modifier you don't want, nothing takes one off, and you said no to those.";
  if (locked && !breachOnFractured && needsBreach(craft, data, on) && !isCrowded(craft, data, held)) return breachUnsure ? 'I count an Essence of the Breach as refused on an item that already has a fractured modifier.' : 'The game refuses an Essence of the Breach on an item that already has a fractured modifier.';
  if (!room) return craft.contempt?.needed && locked ? `Only a Potent Liquid Contempt makes room for a third ${craft.contempt.side}, and the game refuses one on a jewel that already has a fractured modifier.` : undefined;
  const wanted = placesOf(craft.targets).map((t) => data.mods.get(t.modId));
  const few = wanted.filter((m) => m.type !== room).length;
  if (few > 1) return `Its Potent Liquid Contempt made room for a third ${room}. It sits in a slot on the other side itself, so only one ${room === 'prefix' ? 'suffix' : 'prefix'} fits, and you want ${few}. Nothing takes it off.`;
  return wanted.some((m) => m.source === 'perfect_essence') ? 'Its Potent Liquid Contempt is the one crafted modifier a jewel can hold, so the emotion you want can\'t go on. Nothing takes it off.' : undefined;
}

/** The free slots on a held item. A Contempt's own modifier is always there, and on a jewel where anything goes so is whatever it makes room for. */
function spareOn(craft, { room }) {
  if (!room) return craft.spare;
  return craft.others === 'nothing' ? { prefixes: room === 'suffix' ? 1 : 0, suffixes: room === 'prefix' ? 1 : 0 } : { prefixes: Infinity, suffixes: Infinity };
}

/** What is fractured on a held item: `mods` it wanted, by text, and how many it didn't, a Contempt's own one included. The engine doesn't mark either, nor that Astrid's Creativity was in it from the start. */
function lockedOn(held, start, data) {
  const side = (type, mods) => mods.filter((m) => m.fractured).map((m) => data.mods.get(m.modId).text).map((text) => { const mine = start.present.find((p) => p.type === type && p.text.split(OR).includes(text)); return { text: mine?.text ?? text, wanted: Boolean(mine) }; });
  const [prefixes, suffixes] = [side('prefix', held.prefixes), side('suffix', held.suffixes)];
  const junk = (xs) => xs.filter((x) => !x.wanted).length;
  return { mods: [...prefixes, ...suffixes].filter((x) => x.wanted).map((x) => x.text), junkPrefixes: junk(prefixes), junkSuffixes: junk(suffixes), room: held.room, isSocketed: isSocketed(held) };
}

/** That plan's states under names of their own, with its start over leading to the real white base and what is `locked` on the item marked, and the rune in it. */
function ownStates(plan, white, startCost, locked) {
  const own = (key) => `held ${key}`;
  const overs = new Set(plan.nodes.filter(isOver).map((n) => n.key));
  const marked = (f) => ({ ...f, room: f?.room ?? locked.room, mods: [...(f?.mods ?? []), ...locked.mods], junkPrefixes: (f?.junkPrefixes ?? 0) + locked.junkPrefixes, junkSuffixes: (f?.junkSuffixes ?? 0) + locked.junkSuffixes });
  return {
    nodes: plan.nodes.map((n) => ({ ...n, key: own(n.key), fractured: marked(n.fractured), ...(locked.isSocketed && { runeIn: true }), ...(overs.has(n.key) ? { actionCost: startCost } : {}) })),
    edges: plan.edges.map((e) => ({ ...e, from: own(e.from), to: overs.has(e.from) ? white : own(e.to) })),
  };
}

/** Where the white base's plan has this item, and how that goes on from it. */
function knownPlace(engine, plan, key) {
  const route = E.routeFor(engine, plan, key);
  const cost = route.nodes.find((n) => n.isStart || n.key === key).expectedCost;
  return { graph: joined(route, plan), key, cost, bound: plan.bound, replay: plan.replay, rests: [{ ...route, omenUntried: plan.omenUntried, withoutBones: plan.withoutBones, twinsUntried: plan.twinsUntried, fluxes: plan.fluxes, lateRune: plan.lateRune }] };
}

/**
 * Where a held item stands: `{ graph, key, cost, bound, rests }`, the graph reaching on into the white base's plan. `rests` are
 * the plans it can play, for what they assume, and `replay` is that item played out. `drop` says why, if the thing to do is start over.
 */
function placeOf(engine, ask, plan, white, { craft, held, startCost, switches, breachUnsure }, playing, playedWhite, far) {
  const over = startCost + plan.expectedCost;
  const place = isFractured(held) ? { ok: false } : E.locateItem(engine, plan, held);
  const known = place.ok && knownPlace(engine, plan, place.key);
  const ours = !known ? undefined : ask.lateRune && plan.lateRune.other !== undefined && !plan.lateRune.used ? socketedFrom(engine, ask, held, { cost: known.cost, over, playing, playedWhite, startCost, far }) : {};
  if (known && !ours.plan) return ours.failed ? { ...known, rests: known.rests.map((r) => ({ ...r, lateRune: { used: false, untried: true } })) } : known;
  const never = !ours && ruledOut(craft, held, engine.data, switches, breachUnsure);
  const own = ours ?? (never ? { drop: never } : planFor(engine, { ...ask, spare: spareOn(craft, held) }, held, { over, isUsed: plan.lateRune?.used }, playing, playedWhite(), startCost, far));
  if (own.failed) return own;
  if (own.drop) {
    const node = { key: 'held', present: [], blocked: [], action: 'Start over', actionCost: startCost, expectedCost: over };
    return { graph: { nodes: [...plan.nodes, node], edges: [...plan.edges, { from: 'held', to: white, prob: 1 }] }, key: 'held', cost: over, bound: plan.bound, rests: [plan], drop: own.drop };
  }
  const start = own.plan.nodes.find((n) => n.isStart);
  const locked = lockedOn(held, start, engine.data);
  const route = ownStates(own.plan, white, startCost, locked);
  return {
    graph: { nodes: [...plan.nodes, ...route.nodes], edges: [...plan.edges, ...route.edges] }, ownPlan: own.plan, locked, key: `held ${start.key}`, stuck: locked.junkPrefixes + locked.junkSuffixes > (held.room ? 1 : 0),
    cost: own.plan.expectedCost, replay: own.replay, bound: own.plan.bound === 'exact' ? plan.bound : own.plan.bound, rests: own.plan.restarts > 0 ? [own.plan, plan] : [own.plan],
  };
}

const OTHERS = 2; // other ways on from his item, beside the cheapest
const OTHER_DEAR = 3; // one that costs more than this many times the cheapest isn't a choice
export const isTooDear = (start, ours) => weightLeft(start) > weightLeft(ours) * OTHER_DEAR;

/**
 * The best move of each other kind than the plan's on the item he holds, the cheapest first, as the `route` that starts with it, its own `start`, its `move`
 * in words and what it costs `more`, which is less than nothing for one that's only slower, and how many more `seconds` it takes. Not one the game would refuse, nor one that gets him nowhere, like a Flux that makes one resistance he wants of another.
 */
function* rivalsOf({ graph, key }, routeOf, { say, insteadOf }) {
  const ours = graph.nodes.find((n) => n.key === key);
  for (let i = 0; ; i++) {
    const route = routeOf(i);
    const start = route?.nodes.find((n) => n.key === key);
    if (!start) return;
    const { act, out } = mapOf(route, say);
    const move = act(start);
    if (!insteadOf(move) && (isOver(start) || !getsNowhere(start, out.get(key), weightLeft(ours), say))) yield { route, start, move, more: start.expectedCost - ours.expectedCost, seconds: start.secondsToGo - ours.secondsToGo, bases: start.basesToGo - ours.basesToGo };
  }
}

/**
 * The other ways on from the item he holds: the best that start with another kind of move and go on as the plan does, and a new white base. Where the game
 * would refuse the plan's own move on this item, and no like one does its job, they're all there is (`refused`). Each is
 * `{ at, cost, seconds, bases, eighty, rows }`, `at` being its own first state in the `graph` that comes back with them, so that he can take it. That state's `was` is what's left to pay without it. `rivals` are the engine's own, one after another.
 */
function othersOf({ graph, key }, rivals, { white, fresh, say, insteadOf }) {
  const known = new Set(graph.nodes.map((n) => n.key));
  const ours = graph.nodes.find((n) => n.key === key);
  const swap = insteadOf(mapOf(graph, say).act(ours));
  const most = swap && !swap.clears ? OTHERS + 1 : OTHERS;
  const found = [];
  let whole = graph;
  for (const { route, start, move } of rivals) {
    if (found.length === most || isTooDear(start, ours)) break;
    const at = `other ${move}`; // by its move, so that at other prices it's still the one he took
    if (isOver(start) || (swap?.clears && move.startsWith(swap.use)) || known.has(at)) continue; // that's the new base, or the cheapest again
    known.add(at);
    const extra = route.nodes.filter((n) => n !== start && !known.has(n.key));
    for (const n of extra) known.add(n.key);
    const from = new Set(extra.map((n) => n.key));
    whole = {
      nodes: [...whole.nodes, ...extra, { ...start, key: at, isStart: false, was: ours.expectedCost }],
      edges: [...whole.edges, ...route.edges.flatMap((e) => (e.from === key ? [{ ...e, from: at }] : from.has(e.from) ? [e] : []))],
    };
    found.push({ at, cost: start.expectedCost, seconds: start.secondsToGo, bases: start.basesToGo });
  }
  const others = found.map((o) => ({ ...o, eighty: playedThrough(whole, o.at).eighty, rows: rowsOf(whole, visitsOf(whole, o.at, white), white, say) }));
  const clean = { at: 'white', fresh: true, ...wholeOf(graph.nodes.find((n) => n.key === white), fresh), eighty: fresh + playedThrough(graph, white).eighty, rows: [] };
  return { graph: whole, others: isOver(ours) ? others : [...others, clean], refused: most > OTHERS && others.length > 0 };
}

/** The same graph, with a Contempt's own modifier and the Mark of the Abyssal Lord no longer counted among those nobody asked for. */
const namedApart = (graph) => ({ ...graph, nodes: graph.nodes.map((n) => {
  const its = (side) => (side === 'prefix' ? 'junkPrefixes' : 'junkSuffixes');
  const room = n.fractured?.room && its(n.fractured.room === 'prefix' ? 'suffix' : 'prefix');
  const mark = n.abyssalMark && its(n.abyssalMark);
  return room || mark ? { ...n, ...(room && { fractured: { ...n.fractured, [room]: n.fractured[room] - 1 } }), ...(mark && { [mark]: n[mark] - 1 }) } : n;
}) });

const oneOf = (words) => [words.slice(0, -1).join(', '), words.at(-1)].join(OR);
/** "+5 to Cold" and "+5 to Fire" as "+5 to Cold or Fire", if one word is all that differs. */
function eitherOf(labels) {
  const [first, ...rest] = labels.map((l) => l.split(' '));
  const differs = first.map((_, i) => rest.some((words) => words[i] !== first[i]));
  if (rest.some((words) => words.length !== first.length) || differs.filter(Boolean).length !== 1) return labels.join(OR);
  return first.map((word, i) => (differs[i] ? oneOf([word, ...rest.map((words) => words[i])]) : word)).join(' ');
}

/** Wanted modifiers of which any one will do, as one: "either +288 to Armour (T1) or 92% increased Armour (T1)". */
export const choiceOf = (labels) => { const text = eitherOf(labels); return labels.length > 1 && text === labels.join(OR) ? `either ${text}` : text; };

/** Whether a desecrated modifier is one of the "Fire and Chaos" kinds. */
const isHybrid = (text) => / and Chaos Resistances/.test(text ?? '');

/** Resistances of which any one will do, the elements at one tier together: "+36% to Fire or Cold Resistance (T2+)". */
const anyOf = (labels) => [...Map.groupBy([...new Set(labels)], (l) => l.replace(/Fire|Cold|Lightning/, '')).values()].map((same) => (same.length > 1 ? eitherOf(same) : same[0])).join(OR);

/**
 * How to write modifiers and moves. Two wanted modifiers can share a text, and then the side tells them apart. `standIns` are the
 * resistances one of these `fluxes` can turn into a wanted one, with the lowest tier that's good enough.
 */
function wordsFor(craft, data, fluxes, standIns = []) {
  const wanted = craft.targets.map((t) => ({ mod: data.mods.get(t.modId), label: modLabel(data.mods.get(t.modId), t.tierDisplay, isJewel(data.bases.get(craft.baseId))) }));
  const bone = E.listingOf('desecrate', data.bases.get(craft.baseId).category).replace(/^bone:(.)/, (_, c) => c.toUpperCase()); // "Rib"
  const mod = ({ text, type }) => {
    const either = text.split(OR).map((t) => wanted.find((w) => w.mod.text === t)?.label);
    if (either.length > 1 && either.every(Boolean)) return choiceOf(either);
    const same = wanted.filter((w) => w.mod.text === text);
    const mine = same.find((w) => w.mod.type === type) ?? same[0];
    return mine ? `${mine.label}${same.length > 1 && type ? ` (${type})` : ''}` : standIn(data, craft.baseId, text);
  };
  /** The engine only says "Perfect Essence". The modifier it lands says which one, if the craft wants several, and what was `charged` where any of them would do. */
  const essence = (lands, charged) => {
    const all = craft.essences;
    const mine = all.filter((e) => lands.some((m) => m.text === data.mods.get(e.modId).text));
    const any = [...new Set((mine.length ? mine : all).map((e) => e.name))];
    return any.includes(charged) ? charged : any.join(OR);
  };
  const action = (label, lands, charged) => E.orbText(label).replaceAll('’', "'").replace(/(Preserved|Ancient) bone/, `$1 ${bone}`).replace(/^Perfect Essence(?= |$)/, (as) => essence(lands, charged) || as);
  const named = (id, tier) => ({ text: data.mods.get(id).text, label: modLabel(data.mods.get(id), tier) });
  const [plain, both] = [false, true].map((is) => standIns.filter((s) => Boolean(s.hybrid) === is).map((s) => named(s.modId, s.tierDisplay)));
  const hybrid = both.length > 0 && { text: both.map((s) => s.text).join(OR), label: anyOf(both.map((s) => s.label.replace(/(\w+) and Chaos/, '"$1_and_Chaos"'))).replaceAll('_', ' '), makes: data.mods.get(`${rollsAs(craft.baseId)}/ChaosResistance`).text }; // the engine gives them one place
  const made = new Set(standIns.length ? fluxes.map((f) => f.makes) : []);
  const choices = [...Map.groupBy(craft.targets.filter((t) => t.either), (t) => t.slot).values()].map((all) => all.map(({ modId }) => { const { type, text } = data.mods.get(modId); return `${type}|${text}`; }));
  return { mod, action, anyOf, choices, clearer: (id) => data.mods.get(id).tiers[0].name, room: craft.contempt?.side, standIns: plain, ...(hybrid && { hybrid }), madeByFlux: craft.targets.filter((t) => made.has(t.modId)).map((t) => named(t.modId, t.tierDisplay)) };
}

/**
 * How the engine may use a Potent Liquid Contempt here. `pick` is how often it makes room on the side that's wanted.
 */
function contemptRule({ contempt, others, noFracturedJunk }, { contemptPick: pick = 0.5 }) {
  if (noFracturedJunk && !contempt?.needed) return undefined; // its own modifier is fractured, and nobody asked for it
  return contempt && { gives: contempt.gives, prefixRoom: contempt.side === 'prefix' ? pick : 1 - pick, anyOthers: others !== 'nothing' };
}

/** The Fluxes this craft could use: they make something it wants, have a price and aren't to be avoided. */
export const fluxesOf = ({ craft, sheet, doubt }) => fluxesFor(craft, doubt?.voidKeeps).filter(({ listing }) => sheet.prices[listing] !== undefined && !craft.excluded.includes(listing));

/**
 * Solves one craft with every Flux it could use. `job`: the craft in the engine's own terms, `startCost` for another base (exalts), the price `sheet`,
 * the rule `switches`, `doubt` as gameData takes it, `held` for an item already begun, `detail` for the plan itself, `playOut: false` to
 * leave out playing it out, which takes most of the time, and `breachUnsure` for whether an Essence of the Breach still needs its test. `steady` is for
 * the check: no clocks, and crafts played out until their average is that sure, so that a slow or busy machine gives the same result.
 * Costs come back in exalts, without the first base. `ranOut` means it stopped early, mostly on a clock, so there may be a cheaper way. `said` hears how far it is, 0 to 1.
 */
export const solve = (job, said) => solveWith(job, fluxesOf(job), said);

/** The lines of Whole plan for a craft `solve` was asked to `keep`, out of the table it left (recipe.mjs). None for an item with something fractured on it that took a solve of its own. */
export const linesOf = (job, kept, seconds) => (kept.own ? { stages: {} } : linesFor(leftBy(job, kept), seconds));
/** What a solve left behind, as table.mjs takes it. */
export const leftBy = (job, kept) => ({ plan: kept.plan, open: openPlan(job, kept), data: dataFor(job, fluxesOf(job)), apart: namedApart });

const dataFor = ({ craft, doubt }, fluxes) => gameData([...craft.targets.map((t) => t.modId), ...fluxes.flatMap((f) => f.takes)], doubt, craft.targets.filter((t) => t.either).map((t) => t.modId));

/** The lowest level a bone on the Mark offers, in hundredths of the item's: that share of it, but never above `markFloorMost`. Half a level under that one, so rounding doesn't leave it out. */
export const markShare = ({ markFloor, markFloorMost }, level) => Math.min(markFloor, (100 * (markFloorMost - 0.5)) / level);

/** The engine's rules for this craft, all of them, so that nothing stays set from the solve before. */
function setRules({ craft, switches, doubt }, fluxes, data) {
  const { abyssLoop, contemptPick, rareMark, rareChill, voidOnHybrids, markFloorMost, ...rules } = switches; // how rare a Bloodmark might be is for craft.mjs
  rules.markFloor = markShare(switches, craft.level);
  Object.assign(E.RULES, UNSET, rules, { contempt: contemptRule(craft, switches), noFracturedJunk: Boolean(craft.noFracturedJunk), ownJunk: false, ...Object.fromEntries((craft.apart ?? []).map((name) => [name, false])) }, fluxes.length > 0 && { fluxes: fluxTable(data, craft.baseId, doubt?.voidKeeps, voidOnHybrids) });
}

/**
 * A plan `solve` was asked to `keep`, opened to walk through: the `map` that moves.mjs works on, where it starts (`at`), and `find`, which looks an item he
 * holds up in it and gives `{ map, at, instead }`, and whether the plan `grew` to have it in. It finds nothing for one the plan never meets, mostly because something else is fractured on it: that takes a solve
 * of its own. `reach` does the same for states by their `keys`, as an earlier plan for the same craft had them, and gives the `map` they're all on. `job` is what it was solved with. Only one can be open at a time where nothing else is solved, because the engine keeps its rules in one place.
 */
export function openPlan(job, { graph, at, white, standIns, clearing, plan, own }) {
  const { craft } = job;
  const fluxes = fluxesOf(job);
  const data = dataFor(job, fluxes);
  const say = wordsFor(craft, data, fluxes, standIns);
  const timed = timedBy(job, { white, say, data });
  const walk = (some, key) => ({ map: mapOf(some, say), at: key });
  const has = new Set(graph.nodes.map((n) => n.key));
  let whole = graph;
  /** Has that state of the table on the graph, with the way on from it where the plan never meets it by itself. Nothing if the table doesn't know it. */
  const added = (theirs, place, locked) => {
    const key = locked ? `held ${place}` : place;
    if (has.has(key)) return { key, grew: false };
    const route = E.routeFor({ data }, theirs, place);
    if (!route) return undefined;
    const mine = timed(namedApart(locked ? ownStates(route, white, withTime(job).startCost, locked) : route), { known: new Map(whole.nodes.map((n) => [n.key, n])) });
    whole = joined({ ...mine, nodes: mine.nodes.map((n) => ({ ...n, isStart: n.key === key })) }, whole);
    for (const n of mine.nodes) has.add(n.key);
    return { key, grew: true };
  };
  const reach = (keys) => {
    setRules(job, fluxes, data);
    const all = keys.map((key) => (has.has(key) ? { key } : key.startsWith('held ') ? own && added(own.plan, key.slice('held '.length), own.locked) : added(plan, key)));
    return all.every(Boolean) ? mapOf(whole, say) : undefined;
  };
  const find = (held) => {
    setRules(job, fluxes, data);
    for (const [theirs, locked] of [...(own ? [[own.plan, own.locked]] : []), ...(isFractured(held) ? [] : [[plan]])]) {
      const place = E.locateItem({ data }, theirs, held);
      if (!place.ok) continue;
      const { key, grew } = added(theirs, place.key, locked);
      const found = walk(whole, key);
      return { ...found, grew, instead: instead({ action: found.map.act(found.map.nodes.get(key)) }, held, clearing, data) };
    }
    return undefined;
  };
  return { ...walk(graph, at), white, limits: roomsOf(E.withRunes(data.bases.get(craft.baseId), craft.runes)), find, reach };
}

/** The same graph, with which essence or Alloy each state's move was `charged` for, by its price on the `sheet` the engine had. Where either of two modifiers will do it takes the cheaper one's, and only says "Perfect Essence". */
function chargedFor(graph, { craft, sheet }, names) {
  const all = craft.essences.map(({ modId, name }) => ({ name, price: priceAt(sheet, `essence:perfect:${modId}`) })).filter((e) => e.price !== undefined);
  if (new Set(all.map((e) => e.name)).size < 2) return graph;
  const priceOf = new Map([...names].map(([listing, name]) => [name, priceAt(sheet, listing)]));
  const costing = (price) => all.find((e) => Math.abs(e.price - price) <= 1e-6 * price)?.name;
  return { ...graph, nodes: graph.nodes.map((n) => (/^Perfect Essence(?= |$)/.test(n.action ?? '') ? { ...n, charged: costing(n.actionCost - namedIn(E.orbText(n.action), names).reduce((sum, omen) => sum + priceOf.get(omen), 0)) } : n)) };
}
/** What puts the time in a plan's graph, and takes it out of its costs (pace.mjs). */
function timedBy(job, { white, say, data }) {
  const { names } = nameListings(job.sheet, data, CURRENCY);
  const asked = withTime(job);
  return (graph, more) => { const told = chargedFor(graph, asked, names); return paced(told, { job, white, act: mapOf(told, say).act, names, ...more }); };
}

/** A plan, and the one `without` Astrid's Creativity that came with it, which is too big to keep. */
function apart({ lateRune: { without, ...lateRune } = {}, ...plan }) {
  return { plan: { ...plan, ...(lateRune.used !== undefined && { lateRune }) }, without };
}

/** `asked` is the craft at real prices, and everything up to the finished graph is worked out on its `job` with time in them, if time counts. */
function solveWith(asked, fluxes, said) {
  const job = withTime(asked);
  const { craft, startCost, sheet, switches, doubt, held, detail = false, playOut = detail, steady, keep } = job;
  const data = dataFor(job, fluxes);
  const { abyssLoop } = switches;
  setRules(job, fluxes, data);
  const listed = E.indexPrices({ ...sheet, prices: Object.fromEntries(Object.entries(sheet.prices).filter(([listing]) => !ANY_ESSENCE.test(listing))) });
  const engine = { data, prices: listed };
  const excluded = abyssLoop ? craft.excluded : [...craft.excluded, abyssListing(craft.baseId)];
  const ask = { targets: craft.targets, runes: craft.runes, ...(craft.astrids && sheet.prices[ASTRIDS_LISTING] !== undefined && { lateRune: { price: sheet.prices[ASTRIDS_LISTING], worth: SOCKET_WORTH, ...(detail && isTimed(asked) && { both: true }) } }), spare: craft.spare, magicCounts: true, excluded, uses: true, effort: { ...E.limitsFor('standard'), ...(steady ? NO_CLOCK : LIMITS) } };
  const playing = { playOut: playOut && (steady ?? SURE), ...(!steady && { playOutMillis: LONGEST }) };
  const far = inRuns(said, pacedFor({ isJewel: isJewel(data.bases.get(craft.baseId)), isPlayed: Boolean(playing.playOut) }));
  const fromWhite = (share, more) => E.runSolve(engine, { ...ask, kind: 'lab', from: { baseId: craft.baseId, level: craft.level }, baseCost: startCost, ...playing, ...more }, far(share)).markov;
  const { plan, without } = apart(fromWhite(!held ? 1 : isFractured(held) ? ONE_OF_SOME : NEARLY_ALL, held && !isFractured(held) && { playFrom: held }));
  if (plan.stoppedEarly) return RAN_OUT;
  if (!plan.applicable || !plan.feasible || !Number.isFinite(plan.expectedCost) || !plan.nodes?.length) return { failed: plan.reason ?? 'The engine found no way to make this.', noRoute: plan.applicable && !plan.feasible };
  // Where no Flux can be used, only what's wanted is in doubt, not what one could start from.
  if (doubt && typeof plan.fluxes === 'string') return { ...solveWith(asked, [], said), fluxes: plan.fluxes };

  const white = plan.nodes.find((n) => n.isStart).key;
  const at = held ? placeOf(engine, ask, plan, white, job, playing, () => (isFractured(held) || !playing.playOut ? plan : fromWhite(ANOTHER_TRY)).replay, far) : { graph: plan, key: white, cost: plan.expectedCost, bound: plan.bound, rests: [plan], replay: plan.replay };
  if (at.failed) return at;
  const standIns = at.rests.map((p) => p.fluxes?.standIns).find(Boolean);
  const say = wordsFor(craft, data, fluxes, standIns);
  const isCounted = isTimed(asked);
  const timed = (detail || isCounted) && timedBy(asked, { white, say, data });
  const graph = timed ? timed(namedApart(at.graph)) : at.graph;
  const [root, start] = [at.key, white].map((key) => graph.nodes.find((n) => n.key === key));
  const cost = at.cost - (isCounted && !root.isGoal ? root.weight - root.expectedCost : 0);
  const any = (test) => at.rests.some(test);
  const plays = (move) => any((p) => p.nodes.some((n) => move.test(n.action)));
  const assumes = { bones: any((p) => ['desecration', 'both'].includes(p.assumedFrom)), runes: any((p) => ['rune-pool', 'both'].includes(p.assumedFrom)), catalysts: any((p) => p.catalysed), vial: plays(/^Bloodvial/), flux: plays(/ Flux$/), hybrids: any((p) => p.nodes.some((n) => n.action === 'Void Flux' && isHybrid(n.desecratedObstacle))) };
  const free = without ? timed(namedApart(without)).nodes.find((n) => n.key === white).expectedCost : plan.lateRune?.other; // what going without comes to, in currency like the rest
  const astrids = plan.lateRune && { used: !isSocketed(held) && any((p) => p.lateRune?.used) && plays(/^Socket /), ...(!held && { other: free }), untried: any((p) => p.lateRune?.untried) };
  const cut = at.bound !== 'exact' || any((p) => p.twinsUntried);
  const result = { cost, ...(isCounted && { weight: at.cost }), ...(detail && { seconds: root.isGoal ? 0 : root.secondsToGo, whole: wholeOf(start, asked.startCost) }), bound: cut && at.bound === 'exact' ? 'upper' : at.bound, ranOut: cut, omenUntried: any((p) => p.omenUntried), withoutBones: any((p) => p.withoutBones), astrids, assumes, drop: at.drop, stuck: at.stuck, fluxes: ['unsafe', 'no-room'].find((why) => any((p) => p.fluxes === why)) ?? (new Set(fluxes.map((f) => f.start)).size > 1 ? 'strict' : undefined) };
  if (!detail) return result;
  if (root.isGoal) return { ...result, finished: true };

  const visits = visitsOf(graph, at.key, white);
  const total = graph.nodes.reduce((sum, n, i) => sum + visits[i] * (n.actionCost ?? 0), 0);
  // The rows have to add up to the engine's own answer, or the table would be telling a different story from the total. A plan cut short mostly doesn't.
  const adds = Math.abs(total / result.cost - 1) <= 0.01;
  if (!adds && result.ranOut) return RAN_OUT;
  if (!adds) throw new Error(`The steps add up to ${total.toFixed(0)} ex, but the engine says ${result.cost.toFixed(0)} ex. Nothing printed.`);
  const category = data.bases.get(craft.baseId).category;
  const overs = graph.nodes.reduce(([n, c], x, i) => (isOver(x) ? [n + visits[i], c + visits[i] * x.actionCost] : [n, c]), [0, 0]);
  const rows = rowsOf(graph, visits, white, say);
  const now = held && rowsOf(graph, graph.nodes.map((n) => (n.key === at.key ? 1 : 0)), white, say)[0];
  const clearing = at.rests.map((p) => p.clearing).find(Boolean) ?? plan.clearing;
  const theirs = at.ownPlan ?? plan;
  const known = new Map(graph.nodes.map((n) => [n.key, n]));
  const routeOf = (i) => {
    const route = E.routeFor(engine, theirs, at.ownPlan ? at.key.slice('held '.length) : at.key, i);
    return route && timed(namedApart(at.ownPlan ? ownStates(route, white, startCost, at.locked) : route), { known, anew: at.key });
  };
  const about = { white, fresh: asked.startCost, say, insteadOf: (action) => instead({ action }, held, clearing, data) };
  const [second] = held ? rivalsOf({ graph, key: at.key }, routeOf, about) : [];
  const beside = keep && held && !at.drop ? othersOf({ graph, key: at.key }, rivalsOf({ graph, key: at.key }, routeOf, about), about) : { graph };
  return {
    ...result, others: beside.others, refused: beside.refused, ...(keep && { kept: { graph: beside.graph, at: at.key, white, standIns, clearing, plan, own: at.ownPlan?.routes && { plan: at.ownPlan, locked: at.locked } } }), rows, now: now && { ...now, instead: instead(now, held, clearing, data), second: second && { action: second.move, more: second.more, seconds: second.seconds, bases: second.bases } },
    overs: { times: overs[0], cost: overs[1] }, locked: atTheEnd(graph, visits, hasLockedJunk), roomy: atTheEnd(graph, visits, (n) => Boolean(n.fractured?.room)), socketed: atTheEnd(graph, visits, (n) => Boolean(n.runeIn)),
    ...playedThrough(graph, at.key, takesOn(mapOf(graph, say), asked.sheet, data, CURRENCY)), ...playedOf(at.replay, { cost, weight: at.cost, firsts: held ? [0, 0] : [asked.startCost, startCost] }),
    blockers: blockersOf(graph.nodes.flatMap((n) => n.fractured?.ruledOut ?? []), data, craft), keptOff: keptOff(rows, clearing, data, craft),
    uses: held ? [] : plan.uses.map((u) => ({ listing: E.listingOf(u.key, category), count: u.count, price: isCounted ? priceAt(asked.sheet, E.listingOf(u.key, category)) : u.price })),
  };
}

/** What the engine's own playing out came to. It played for time as well where that counts, and then it's scaled by what the plan costs over what it `weight`s. `firsts` is the first base, in currency and as it was weighed. */
function playedOf(replay, { cost, weight, firsts: [first, weighed] }) {
  if (!replay) return {};
  const size = (cost + first) / (weight + weighed);
  const real = (x) => (weight === cost || x === undefined ? x : (x + weighed) * size - first);
  return { played: real(replay.meanCost), playedEighty: real(playedEightyOf(replay.costPercentiles)), plays: replay.runs, unsure: replay.stdErr * size };
}

/** What has to be on the item to rule out each of these Alloys and Essences: `[{ name, by }]`, `by` as the game's texts. */
function blockersOf(ids, data, { baseId, runes }) {
  const { pools } = data.bases.get(baseId);
  const rolls = [pools.normal, ...runes.map((r) => pools.rune?.[r])].flatMap((p) => [...(p?.prefixes ?? []), ...(p?.suffixes ?? [])]).map((id) => data.mods.get(id));
  return [...new Set(ids)].map((id) => data.mods.get(id)).map((own) => ({ name: own.tiers[0].name, by: [...new Set(rolls.filter((m) => sameKind(m, own)).map((m) => m.text))] })); // a Swift Alloy's Attack Speed on a ring is of the rolled Cast Speed's
}
const kindsOf = (m) => m.families ?? [m.family];
/** Whether an item can only have one of these two. */
export const sameKind = (a, b) => kindsOf(a).some((k) => kindsOf(b).includes(k));

const CLEARS = /removes the desecrated mod$/;
const STRENGTH = { greater: 'Greater ', perfect: 'Perfect ' };
/** What the engine takes something loose off with, by its name in the game. */
const loosener = (it) => it && (it.currency === 'annul' ? 'Orb of Annulment' : `${STRENGTH[it.strength] ?? ''}Chaos Orb`);
/**
 * The Alloys and Essences these rows clear a desecrated modifier with that something loose on the item can keep off, because an item holds one of a kind.
 * The plan doesn't know which junk is there, so the rows can't say. `next` are the others for that side, cheapest first, and `loosen` what to use when none goes on.
 */
function keptOff(rows, { prefix = [], suffix = [], loosen } = {}, data, craft) {
  const name = (id) => data.mods.get(id).tiers[0].name;
  const used = [prefix, suffix].flatMap((side) => side.filter((id) => rows.some((r) => CLEARS.test(r.action) && r.action.startsWith(name(id)))).map((id) => [id, side.filter((x) => x !== id).map(name)]));
  return used.flatMap(([id, next]) => blockersOf([id], data, craft).filter((b) => b.by.length).map((b) => ({ ...b, next, loosen: loosener(loosen) })));
}

/** The same for the item he holds, whose junk is known: `by` is what's on it that keeps the Alloy off, and `use` what to use instead, if anything will do. */
function instead({ action = '' } = {}, held, { prefix = [], suffix = [], loosen } = {}, data) {
  if (!CLEARS.test(action)) return undefined; 
  const on = [...held.prefixes, ...held.suffixes].filter((m) => !m.desecrated);
  const inTheWay = (id) => on.find((m) => sameKind(data.mods.get(m.modId), data.mods.get(id)));
  const side = [prefix, suffix].find((ids) => ids.some((id) => action.startsWith(data.mods.get(id).tiers[0].name))) ?? [];
  const by = inTheWay(side.find((id) => action.startsWith(data.mods.get(id).tiers[0].name)));
  const other = by && side.find((id) => !inTheWay(id));
  return by && { by: data.mods.get(by.modId).text, fractured: Boolean(by.fractured), use: other ? data.mods.get(other).tiers[0].name : by.fractured ? undefined : loosener(loosen), clears: Boolean(other) };
}

/** What one solve may take, in MB: half of what's free, between the 4 GB Node gives a thread by itself, which six affixes just about fill, and 8. */
const mostFor = () => Math.min(8192, Math.max(4096, Math.round(process.availableMemory() / 2 ** 21)));

const inThread = (job, signal, { kept, far, ...turn } = {}) => new Promise((resolve, reject) => {
  const start = (free) => {
    let worker;
    try { worker = new Worker(new URL(import.meta.url), { workerData: { job: kept ? { ...job, keep: true } : job, says: Boolean(far) }, resourceLimits: { maxOldGenerationSizeMb: mostFor() } }); } catch (e) { free(); reject(e); return; }
    const stop = () => worker.terminate();
    const listed = Promise.withResolvers();
    listed.promise.catch(() => {}); // nobody hears that one where it's the solve itself that failed
    let left = false;
    const leave = () => { if (!left) free(); left = true; listed.resolve(undefined); };
    worker.on('message', ({ percent, plan, lists, ...result }) => {
      if (percent !== undefined) { far(percent / 100); return; }
      if (lists) { listed.resolve(lists); return; }
      if (!plan) { resolve(result); return; }
      signal?.removeEventListener('abort', stop); // it goes on for the lines, for as long as the plan is there
      const walk = walkIn(new Worker(new URL(import.meta.url), { workerData: { opens: { job, plan } } }), { listed: listed.promise, stop });
      kept(walk);
      resolve({ ...result, walk });
    });
    worker.once('error', (e) => { if (e.code === 'ERR_WORKER_OUT_OF_MEMORY') resolve(TOO_BIG); else { reject(e); listed.reject(e); } });
    worker.once('exit', leave);
    signal?.addEventListener('abort', stop);
  };
  inTurn({ ...turn, start, leftOut: () => resolve(NO_ROOM), signal });
});

/**
 * A plan that was kept, in a thread of its own: `card` for the item at `at` (moves.mjs), the `stages` from there on with his own item as their lines see it, the items `having` one affix more or less (stages.mjs)
 * and those that look `like` a line (lines.mjs), whether it `fits` one that another plan had there, with one move for everything it could be, `find` for an item he pastes (openPlan), `pack` for one
 * to keep with a saved craft (packed.mjs), and `close`, once that's done. It isn't the one
 * that solved it, because that one never gives its memory back: 3.5 GB for six affixes, where the plan itself takes some 30 MB.
 * That one is still looking for the `lists` of Whole plan (recipe.mjs) when this is there: `listed` is there until it's done, and `stop` ends it. A plan from disk has the ones it was kept with, and `relist` solves it
 * again for them where it has none.
 */
function walkIn(worker, { lists, listed, stop = () => {} } = {}) {
  const found = { lists };
  const closing = new AbortController();
  closing.signal.addEventListener('abort', stop);
  /** Has the lines that are coming, once they're there. Whoever waits for that hears what went wrong. */
  const look = (coming) => { const done = coming.then((all) => { found.lists = all; }).finally(() => { found.listed = undefined; }); done.catch(() => {}); found.listed = done; return done; };
  if (listed) look(listed);
  const waiting = new Map();
  const gone = () => new Error('That plan is gone. Paste your item to go on.');
  let [asked, ended] = [0, false];
  worker.on('message', ({ id, answer, error }) => { const { resolve, reject } = waiting.get(id); waiting.delete(id); if (error) reject(new Error(error)); else resolve(answer); });
  worker.once('error', () => {}); // it ends then, and that's what says so
  worker.once('exit', () => { ended = true; for (const { reject } of waiting.values()) reject(gone()); });
  const ask = (what, value) => new Promise((resolve, reject) => { if (ended) { reject(gone()); return; } asked += 1; waiting.set(asked, { resolve, reject }); worker.postMessage({ id: asked, what, value }); });
  let packing = Promise.resolve();
  const pack = () => { const packed = ask('pack'); packing = Promise.allSettled([packing, packed]); return packed; };
  return {
    get lists() { return found.lists; }, get listed() { return found.listed; }, relist: () => found.listed ?? look(ask('job').then((job) => listedAgain(job, closing.signal))),
    card: (at) => ask('card', at), stages: (at) => ask('stages', at), having: (at, key, on) => ask('having', { at, key, on }), like: (stage, list, line) => ask('like', { stage, list, line }), fits: (at, item) => ask('fits', { at, item }),
    find: (held) => ask('find', held), pack, close: () => { closing.abort(); return packing.then(() => worker.terminate()); },
  };
}
/** The lines of a craft that was solved before, `job` being exactly what it was solved with. */
async function listedAgain(job, signal) {
  const { walk, failed } = await inThread(job, signal, { first: 1, kept: () => {} });
  if (failed) throw new Error(failed);
  try { await walk.listed; return walk.lists; } finally { walk.close(); }
}
/** A plan that was packed, the same way, with the `lists` it was kept with. */
export const walkAgain = (packed, lists) => walkIn(new Worker(new URL(import.meta.url), { workerData: { packed } }), { lists });

/**
 * Solves one craft in a thread of its own. While an emotion can land a wanted modifier, the engine never spends one just to take a
 * bad desecrated modifier off, so a dear emotion can hide a cheaper plan. Then it's solved without those too, and the cheaper one kept.
 * Once `signal` aborts, it stops and never answers. `turn` says how it waits for memory (inTurn). With `turn.kept`, the plan is kept to walk
 * through: that's `walk` on the result, and `kept` is handed every one of them, because the ones he doesn't walk through have to be closed. `turn.follow` is called
 * once, with how big a solve it is next to others, and gives what hears how far it is, 0 to 1 (progress.mjs).
 */
export async function solveApart(job, signal, { follow, ...turn } = {}) {
  const { craft } = job;
  const spare = craft.emotions.length > 0 && craft.targets.some((t) => t.modId.includes('/Desecrated_'));
  const ways = [job, ...(spare ? [{ ...job, craft: { ...craft, excluded: [...craft.excluded, ...craft.emotions] } }] : [])];
  const far = follow?.(TIMES ** craft.targets.length);
  if (far) signal?.addEventListener('abort', () => far(1)); // nobody waits for it any more
  const each = far && together(far);
  const solved = await Promise.all(ways.map((way) => inThread(way, signal, { ...turn, far: each?.() }))).finally(() => far?.(1));
  return cheaperOf(...solved);
}
/** The cheaper of one craft's two solves, the first unless the other is `clearly` so, and with time in it where that counts. If either was cut short, so is this, because that one could have been cheaper still. */
export function cheaperOf(plan, other, clearly = 1) {
  const best = other && !other.failed && (plan.failed || weightOf(other) < weightOf(plan) * clearly) ? other : plan;
  if (!other?.ranOut && !plan.ranOut) return best;
  return { ...best, ranOut: true, ...(best.bound === 'exact' && { bound: 'upper' }) };
}

if (!isMainThread && workerData?.job) {
  // The engine stops when its time is up. In here that's this thread's own time on the processor, so a solve that has to share it gets as far as one that hasn't.
  const began = Date.now();
  Date.now = () => { const { user, system } = process.threadCpuUsage(); return began + (user + system) / 1000; };
  const { kept, ...result } = solve(workerData.job, workerData.says ? percents((percent) => parentPort.postMessage({ percent })) : undefined);
  parentPort.postMessage({ ...result, plan: kept });
  const lists = kept && linesOf(workerData.job, kept);
  if (lists) parentPort.postMessage({ lists });
}
if (!isMainThread && workerData?.opens) answerFrom(workerData.opens);
if (!isMainThread && workerData?.packed) answerFrom(unpackPlan(workerData.packed));

/** Answers what `walkIn` asks, from in here. */
function answerFrom({ job, plan }) {
  const open = openPlan(job, plan);
  let { map } = open;
  const told = new WeakMap(); // each map ready to be told in rows, once he looks
  const ready = () => { if (!told.has(map)) { const held = planned(map, { root: open.at, white: open.white, limits: open.limits }); told.set(map, { held, look: seenIn(held) }); } return told.get(map); };
  const placesAt = (at = [[open.at, 1]]) => at.map(([key, share]) => [key === 'white' ? open.white : key, share]);
  const knows = (places) => { const keys = places.map(([key]) => key); map = keys.every((key) => map.nodes.has(key)) ? map : open.reach(keys) ?? map; return keys.every((key) => map.nodes.has(key)); };
  const does = {
    card: (at) => { const places = placesAt(at); return knows(places) ? handOf(map, places, open.limits) : undefined; },
    fits: ({ at, item }) => { const places = placesAt(at); return knows(places) && isAt(map, places, item) && (!isOneMove(map, places) || new Set(places.map(([key]) => map.nodes.get(key)).map((n) => (isOver(n) ? OVER : map.act(n)))).size === 1); },
    having: ({ at, key, on }) => { const places = placesAt(at); return knows(places) ? itemsWith(ready().held, places, key, on) : undefined; },
    stages: (at) => { const places = placesAt(at); if (!knows(places)) return undefined; const { held, look } = ready(); const stages = stagesOf(held, places); return { stages, mine: places.map(([key, share]) => ({ key, share, seen: look(map.nodes.get(key)) })), looks: stages.length ? looksIn(ready(), stages[0].stage) : [] }; },
    like: ({ stage, list, line }) => itemsLike(ready(), stage, list, line),
    find: (held) => { const found = open.find(held); if (!found) return undefined; map = found.map; return { at: [[found.at, 1]], instead: found.instead, grew: found.grew }; },
    job: () => job,
    pack: () => packPlan({ job, plan, map, at: open.at }),
  };
  parentPort.on('message', ({ id, what, value }) => {
    try { parentPort.postMessage({ id, answer: does[what](value) }); } catch (e) { parentPort.postMessage({ id, error: e.message }); }
  });
}
