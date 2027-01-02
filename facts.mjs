// What a solved craft comes to: costs, how sure they are, what it uses and leans on. answer.mjs words it, and the windows draw it, so
// the two can't drift apart. No sentences here, and no odds worked out.
import { nextTo, takesIn } from './pace.mjs';
import { BASE, namedIn, takerFor } from './plays.mjs';
import { isBigGap, priceAt } from './prices.mjs';
import { LEANS, leansOn, waysOf } from './routes.mjs';
import { foldMarks, isMarkMove } from './rows.mjs';

const APART = 0.03; // how far the plan's average may be from the crafts played out before the answer says so
const ROWS = 12;
const OPENING = 5; // of them kept for how the craft starts, however cheap
const TURNING = 3; // and for the move it turns on, if it has one
const OFTEN = 0.25; // that one gets a row if it comes up this often in a craft. Less, and an item that needs it can be pasted
const DAY = 86_400_000;

/** An action without its small print, for where it is only mentioned. */
export const short = (action) => action.split(' · ')[0];

/** What a plan uses, counted from the currencies its steps name. For a held item: the engine counts from a white base only. */
function usesIn(rows, names, sheet) {
  const takes = takerFor(names, sheet);
  const counts = new Map();
  for (const r of rows) for (const [listing, count] of takes(r.action, r.cost / r.uses)) tally(counts, listing, count * r.uses);
  return [...counts].map(([listing, count]) => ({ listing, count, price: priceAt(sheet, listing) }));
}
const tally = (into, key, amount) => into.set(key, (into.get(key) ?? 0) + amount);

/** The rows worth reading, in the order the craft goes, and how much of the cost the rest is. How it opens is always there, however cheap, and so is `key`, a move the whole craft turns on. */
function pickRows(all, total, elsewhere, holding, key) {
  const { plain: rows, marked, needed } = foldMarks(all);
  const often = rows.filter((r) => r.uses >= 0.5 || r.cost >= total * LEANS / 2).sort((a, b) => b.cost - a.cost);
  const opening = holding ? [] : often.filter((r) => r.have.length === 0 && r.rarity !== 'rare' && r.uses >= 0.5).slice(0, OPENING);
  const turning = key ? rows.filter((r) => key(r.action) && r.uses >= OFTEN).sort((a, b) => b.uses - a.uses).slice(0, TURNING) : [];
  const first = [...new Set([...opening, ...turning])];
  const matters = [...first, ...often.filter((r) => !first.includes(r))].slice(0, ROWS);
  const waiting = matters.some((r) => isMarkMove(r.action)) ? needed : []; // the table says to leave a mark closed, so it has to say what comes next. These come on top of the others
  const rank = (r) => r.have.length * 10 + ['normal', 'magic', 'rare'].indexOf(r.rarity);
  const shown = [...matters.sort((a, b) => rank(a) - rank(b) || b.uses - a.uses), ...waiting.sort((a, b) => a.closed.join().localeCompare(b.closed.join()) || (a.anyOther ? 1 : 0) - (b.anyOther ? 1 : 0) || b.uses - a.uses)];
  return { shown, hidden: rows.length + marked.length - shown.length, share: 1 - (elsewhere + shown.reduce((sum, r) => sum + r.cost, 0)) / total };
}

/** The dearest few currencies of the plan, as its name. */
function routeOf({ rows, cost: total }) {
  const byOrb = new Map();
  for (const r of rows) { const orb = short(r.action).replace(/^Socket /, '').split(/ with |, /)[0]; byOrb.set(orb, (byOrb.get(orb) ?? 0) + r.cost); }
  return [...byOrb].sort((a, b) => b[1] - a[1]).filter(([, c], i) => i === 0 || c > total * 0.1).slice(0, 3).map(([orb]) => orb);
}

/** What another solve of this craft comes to: `cost` in exalts with its `bound`, or `why` there is none. */
export function costOf({ first, last, goesFor }, r) {
  if (r.failed) return { why: r.noRoute ? 'no-route' : r.noRoom ? 'no-room' : r.tooBig ? 'too-big' : r.ranOut && !r.broke ? 'too-slow' : 'failed' };
  return { cost: r.cost + first, bound: last?.strict || goesFor.length || r.omenUntried || r.astrids?.untried ? 'upper' : r.bound };
}

/**
 * What Astrid's Creativity does for this plan, if it uses one: on what `share` of finished items it is, so that socket is gone, and what going without comes to (`free`),
 * in exalts like the total. That's not there where he holds an item, or nothing else makes it, and it's `rough` where time counts: solved by itself an hour is worth something else to it. Nothing at all once it's in the one he holds. `both` are the two affixes that can't be had without, and `anyway` that he wanted the socket kept.
 */
function socketOf({ bothCrafted: both, craft, solved: { plan } }, first) {
  if (!plan.astrids?.used) return undefined;
  return { share: plan.socketed, rough: plan.weight !== undefined, free: plan.astrids.other === undefined ? undefined : plan.astrids.other + first, ...(both && { both, anyway: craft.astrids?.anyway }) };
}

/** The averages and the 80% costs, everything in exalts and with what a base costs in them. */
function costsOf({ holding, solved: { plan }, startCost, lastCost }) {
  const first = (holding ? 0 : startCost) + lastCost; // what the plan leaves out. A held item's base is already paid for
  const total = plan.cost + first;
  const noise = 3 * (plan.unsure ?? 0) / total; // a dear craft can run out of time before it's been played out often enough to trust a small gap
  const apart = plan.played === undefined ? 0 : (plan.played + first) / total - 1;
  const gap = Math.abs(apart) > Math.max(APART, noise) ? apart : 0;
  return { first, total, eighty: plan.eighty + first, noise, gap, played: gap ? { cost: plan.played + first, eighty: plan.playedEighty + first } : undefined };
}

/** A guess the plan leans on, solved again another way or two: how far that moves the total, and whether it `decides` it. */
const guess = (plan, id, tries, decides = false) => tries.every(Boolean) && { id, tries, size: decides ? Infinity : moves(plan, tries) };
const moves = (plan, tries) => Math.max(...tries.map((r) => (r.failed ? (r.noRoute ? Infinity : 0) : Math.abs(r.cost - plan.cost))));

/** What could be wrong with the total, biggest first. Each has an `id` that says what it's about, and its `size` in exalts. A quick plan is made without guessing, so it has no `range`. */
function doubtsOf({ solved, unpublished, mine }, { first, uses, vialDecides, untried }) {
  const { plan, rarer, commoner, stronger, runesRarer, runesCommoner, markRarer, pickRarer, pickCommoner, voidKept } = solved;
  const guesses = [
    guess(plan, 'catalysts', [stronger]), guess(plan, 'runes', [runesRarer, runesCommoner]), guess(plan, 'vial', [markRarer], vialDecides),
    guess(plan, 'pick', [pickRarer, pickCommoner]), guess(plan, 'void', [voidKept]),
  ].filter((g) => g && g.size > plan.cost * 0.005); // one that moves nothing isn't worth a word
  const gaps = uses.filter((u) => u.share >= LEANS && isBigGap(u) && !(u.name in mine)).map((use) => ({ id: 'price-gap', use, size: Math.abs(use.count * (use.other - use.price)) }));
  const weights = rarer && { id: 'weights', size: moves(plan, [rarer, commoner]) };
  // The weights move nothing when every wanted modifier comes from a bone, which the engine deals out equally, or from an essence.
  const flat = weights && [rarer, commoner].every((r) => !r.failed) && weights.size < plan.cost * 0.01;
  const odds = flat ? unpublished && { id: 'unpublished', size: Infinity } : weights;
  const [weakest = { id: 'price', use: uses[0], sure: !untried.length }, ...others] = [...guesses, odds, ...gaps].filter(Boolean).sort((a, b) => b.size - a.size);
  const tried = [plan, rarer, commoner, ...guesses.flatMap((g) => g.tries)].filter(Boolean);
  const costs = tried.filter((r) => !r.failed).map((r) => r.cost + first);
  return { weakest, others, range: tried.length > 1 ? { low: Math.min(...costs), high: Math.max(...costs), all: costs.length === tried.length, wide: guesses.length > 0 } : undefined };
}

/** What an Essence of the Breach working on something fractured would change, which only a test can tell. Nothing if it changes nothing. */
const breachOf = (works, plan) => (!works || works.noRoute || works.cost > plan.cost * 0.99 ? undefined : works);

/**
 * The ways on from an item he holds: the plan's `own` first, unless the game would refuse it, and the others (`othersOf` in solve.mjs), with their costs the way the plan's are shown: where playing it out says the shortcut is off, theirs are off as much.
 * `unproven` are the rules only they stand on.
 */
export function waysFrom({ solved: { plan }, rules }, { first, total, eighty, played }) {
  const isUnproven = (r) => r.status.startsWith('recheck') && !r.engine.includes('marksFree = off');
  const off = (o, of) => (played && !o.fresh ? of : 1); // a new base never was the item that was played out
  const others = (plan.others ?? []).map(({ rows, ...o }) => ({
    ...o, total: (o.cost + first) * off(o, played?.cost / total), eighty: (o.eighty + first) * off(o, played?.eighty / eighty),
    unproven: rules.filter((r) => isUnproven(r) && leansOn(r, { rows, cost: o.cost }) && !leansOn(r, plan)),
  }));
  return plan.refused ? others : [{ own: true, total: played?.cost ?? total }, ...others];
}

/**
 * Everything one finished item takes, `{ name, count, price }` with whether it `matters` enough to name: the `base`, what the plan uses, and the rune at the
 * end. `count` is the average, `often` the share of crafts that need any, `middle` how many are enough for half of them and `enough` for 4 in 5. A plan kept by an earlier planner has only the first.
 */
function materialsOf({ last, lastCost, startCost, holding }, { overs, used = [] }, uses) {
  const first = holding ? 0 : 1;
  const played = new Map(used.map(({ name, often, middle, enough }) => [name, { often, middle, enough }]));
  const { often = 0, middle = 0, enough = 0 } = played.get(BASE) ?? {};
  const bases = overs.times + first;
  return [
    { base: true, count: bases, price: startCost, matters: bases >= 0.5, ...(used.length && { often: first || often, middle: first + middle, enough: first + enough }) },
    ...uses.map((u) => ({ ...u, ...played.get(u.name), matters: u.count >= 0.5 || u.share >= LEANS })), ...(last ? [{ name: last.name, count: 1, often: 1, middle: 1, enough: 1, price: lastCost, matters: true }] : []),
  ];
}

/**
 * The facts of an answer: what craft.mjs gives it, and everything worked out from that. Costs are in exalts, but `before`, what the plan came to at other
 * hours, is in divines. `takes` is how many seconds it is on average, and `beside` what it is next to the cheapest, with a time setting. An item that's finished already has none of the costs.
 */
export function factsOf(given) {
  const { craft, solved, rules, market, sheet, names, startCost, mine, asOf, holding, trade, version, jewel, patch, moved, costsBefore, missing, cheapest, now = Date.now() } = given;
  const { plan, markRarer, fracturedFirst } = solved;
  const { client, read } = version.jewels.modifiers;
  const about = { ...given, cheapest: undefined, last: craft.last, lastCost: craft.last ? priceAt(sheet, craft.last.listing) : 0, warnings: [patch.warning, market.stale, ...moved].filter(Boolean), modifiers: jewel ? { client, dataDate: read } : version, chaos: sheet.prices.chaos, div: sheet.prices.divine };
  if (plan.finished) return about;
  const costs = costsOf(about);
  const { first, total, played } = costs;
  const uses = (holding ? usesIn(plan.rows, names, sheet) : plan.uses).map((u) => ({ ...u, ...market.sources.get(u.listing), name: names.get(u.listing) ?? u.listing, share: u.count * u.price / plan.cost })).sort((a, b) => b.share - a.share);
  const vialDecides = Boolean(markRarer && (markRarer.failed || markRarer.cost + first > 2 * total)); // so it's the weakest number, even where there was no time to work it out
  const untried = Object.values(solved).filter((s) => s !== plan && s?.failed && s.ranOut);
  const breach = breachOf(fracturedFirst, plan);
  const worth = played ? played.cost : total;
  const swapped = worth - (trade.swap ? priceAt(sheet, trade.swap.listing) : 0);
  const starts = plan.overs.cost + (holding ? 0 : startCost);
  const his = Object.keys(mine).filter((k) => mine[k]);
  const ways = waysOf(solved, first);
  const isDear = (rule) => ways.dear.some((w) => w.rule && w.id === rule.id);
  return {
    ...about, ...costs, uses, socket: socketOf(about, first), waysOn: waysFrom(about, costs), route: routeOf(plan), bound: costOf({ ...about, first }, plan).bound, takes: takesIn(plan, holding), beside: cheapest && nextTo(plan, cheapest),
    before: costsBefore?.(uses, plan.overs.times + (holding ? 0 : 1)), vialSwings: vialDecides && !(markRarer.failed && markRarer.ranOut), breach, untried, worth, materials: materialsOf(about, plan, uses),
    swap: trade.swap && plan.assumes.flux && swapped > worth / 2 ? { ...trade.swap, under: swapped } : undefined, // not when a Flux is all that's left to do
    ways, ...pickRows(plan.rows, plan.cost, plan.overs.cost, holding && plan.now, craft.contempt ? (action) => action === craft.picks : isMarkMove),
    lockers: uses.filter((u) => u.listing.startsWith('mark:') || u.listing === 'fracture').map((u) => u.name),
    ...doubtsOf(given, { first, uses, vialDecides, untried }),
    unproven: rules.filter((r) => r.status.startsWith('recheck') && (!r.engine.includes('marksFree = off') && (fracturedFirst && r.engine.includes('breachOnFractured') ? breach : leansOn(r, plan)))).sort((a, b) => isDear(b) - isDear(a)), // the one there's no cheap way round goes first
    shaky: missing.changed.filter((m) => leansOn({ trigger: m.items }, plan)).map((m) => m.name),
    dearest: plan.rows.toSorted((a, b) => b.cost - a.cost).find((r, _, all) => !r.action.startsWith('Socket ') || all.length === 1),
    biggest: starts > uses[0].share * plan.cost ? { start: true, cost: starts } : { name: uses[0].name, cost: uses[0].share * plan.cost },
    yours: his.length ? { names: his, days: Math.floor((now - Date.parse(asOf)) / DAY) } : undefined,
  };
}
