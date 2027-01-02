// Other routes beside the cheapest: without junk fractured onto the item, and without a guess nobody has confirmed. Which ones a plan
// has a reason for, whether one costs nothing and can be the plan, and what the answer says about the rest. craft.mjs solves them.
import { weightOf } from './pace.mjs';
import { ASTRIDS, socketsOn, stepsOf } from './read.mjs';
import { APART } from './rules.mjs';

export const LEANS = 0.05; // a currency or step matters from 5% of the cost
const OFTEN = 0.25; // fractured junk on fewer finished items than this isn't worth a line
const FREE = 1.01; // a route that costs no more than this many times the cheapest is as cheap
const TOO_DEAR = 3; // one that costs more than this many times the cheapest isn't a choice
const SHOWN = 2; // more only if that many rest on a rule nobody has confirmed: those always get their line
const CATALYSTS = 'Catalysts';

/** Rules about only some of the steps that use their currency: which. */
const ABOUT = { 'void-flux-tiers': (row) => !row.onHybrid, 'necromancy-on-a-full-side': (row) => / replaces a /.test(row.action) };

// ---- Which
/** Whether a plan stands on a rule: one of the rule's currencies, or one from each side if it's about using them together, does a real part of the work. */
export function leansOn({ trigger, id, together = [trigger] }, plan) { // a step can be nearly free and still be what the plan stands on
  const about = ABOUT[id] ?? (() => true);
  const on = plan.rows.filter((row) => together.every((side) => side.some((name) => row.action.includes(name))) && about(row));
  return on.reduce((sum, row) => sum + row.cost, 0) >= plan.cost * LEANS || on.reduce((sum, row) => sum + row.uses, 0) >= 0.5;
}

/**
 * The other routes this plan gives a reason for: `{ id, without, call, craft }`, with `rule` for an unproven one, and in `craft` what it changes about
 * the craft. `locked` is whether the item he holds has something fractured already, which only counts if the plan keeps it. A rule that can only turn out better than we take it (`if_wrong: cheaper`) is no reason.
 */
export function waysRound(plan, { rules, mechanics, base, names, locked }) {
  const steps = stepsOf(base, names);
  const way = (id, items, more) => { const here = items.filter((name) => steps(name).length); return here.length ? [{ id, craft: ({ excluded }) => ({ excluded: [...excluded, ...here.flatMap(steps)] }), call: here.join(','), ...more }] : []; };
  const itemsOf = (name) => mechanics.find((m) => m.name === name).items;
  const unproven = rules.filter((r) => r.status.startsWith('recheck') && !r.if_wrong?.startsWith('cheaper') && leansOn(r, plan));
  return [
    ...(plan.locked >= OFTEN && !(locked && !plan.drop) && !plan.stuck ? [{ id: 'junk', craft: () => ({ noFracturedJunk: true }), without: 'fractured junk', call: 'junk' }] : []),
    ...(plan.assumes.catalysts ? way('catalysts', itemsOf(CATALYSTS), { without: 'catalysts', call: 'catalysts' }) : []),
    ...unproven.flatMap((rule) => (rule.id in APART ? [{ id: rule.id, craft: ({ apart = [] }) => ({ apart: [...apart, APART[rule.id].off] }), without: APART[rule.id].without, call: APART[rule.id].call, rule }] : way(rule.id, rule.trigger, { without: calledShort(rule, plan), rule }))),
  ];
}

/** A rule's currencies by name: all of them, or where it's a long list, the ones the plan uses. */
function calledShort({ trigger }, plan) {
  const used = trigger.filter((name) => plan.rows.some((row) => row.action.includes(name)));
  return trigger.length <= 3 ? trigger.join(' or ') : `${used.join(', ')} or anything like ${used.length > 1 ? 'them' : 'it'}`;
}

/**
 * Whether a route is as good as free next to the plan, on average and if what's wanted is rarer than we think, and does what it's for. `first` is
 * what a base costs, which every total has in it. Both with their time in them where that counts.
 */
export function isFree(way, plan, rarer, first) {
  if (![way.plan, way.rarer, rarer].every((s) => s && !s.failed) || !clears(way)) return false;
  return [[way.plan, plan], [way.rarer, rarer]].every(([its, ours]) => weightOf(its) + first <= (weightOf(ours) + first) * FREE);
}
const clears = (way) => way.id !== 'junk' || way.plan.locked < OFTEN / 5;

/**
 * What there is to say about the other routes: `leftOut`, what the plan goes without because that's free, `near`, the ones worth offering, `dear`, the ones that
 * aren't, so the plan stands on what they leave out, and `late`, the ones not worked out. `ways` and `leftOut` are what craft.mjs solved, `waysUntried` the
 * ones it didn't because the plan alone took too long. `first` is what every total has in it. `noJunk`: why the plan's fractured junk stays, "none" or "dear".
 */
export function waysOf({ plan, ways = [], leftOut = [], waysUntried = [] }, first) {
  const times = (w) => (w.plan.cost + first) / (plan.cost + first);
  const dearest = (a, b) => times(b) - times(a);
  const [onRules, others] = [true, false].map((has) => ways.filter((w) => !w.plan.failed && clears(w) && times(w) <= TOO_DEAR && Boolean(w.rule) === has).sort(dearest));
  const near = [...onRules, ...others.slice(0, Math.max(0, SHOWN - onRules.length))].sort(dearest);
  const noJunk = ways.find((w) => w.id === 'junk')?.plan;
  return {
    leftOut, near, dear: ways.filter((w) => w.id !== 'junk' && (w.plan.noRoute || (!w.plan.failed && times(w) > TOO_DEAR))),
    late: [...waysUntried, ...ways.filter((w) => w.plan.failed && !w.plan.noRoute)], untried: waysUntried.length > 0,
    noJunk: noJunk && (noJunk.noRoute ? 'none' : !noJunk.failed && times({ plan: noJunk }) > TOO_DEAR ? 'dear' : undefined),
  };
}

// ---- What the answer says
const COUNTS_ON = 'counts on a full 20% of catalysts making their modifiers 4 times as likely, which is one player\'s count';

/**
 * Lines for the top of the answer, and `tests`, what to add to "Test first" for a rule. `say` puts a solve in words, `share` a part of all items, and
 * `odds` how much rarer "rarer" is.
 */
export function wayLines(solved, { say, first, share, odds, ways = waysOf(solved, first) }) {
  const { plan, rarer } = solved;
  const { leftOut, near, dear, late, untried, noJunk } = ways;
  const both = (p, r, when) => `${say(p)}${r && !r.failed ? `, or ${say(r)} ${when}` : ''}`;
  const call = (w) => { const all = [...leftOut, w].map((x) => x.call).join(','); return `\`--without ${/ /.test(all) ? `"${all}"` : all}\``; }; // with what the plan leaves out already, or that could come back
  const why = (w) => (w.id === 'junk' ? `leaves a fractured modifier you didn't want on ${share(plan.locked)} finished items, for good` : w.rule ? `rests on a rule nobody has confirmed (${w.id})` : COUNTS_ON);
  const lines = [
    ...leftOut.map((w) => (w.id === 'junk' ? `**This never leaves a fractured modifier you didn't want, because that costs next to nothing.** Otherwise the average is ${say(w.instead)}, and ${share(w.instead.locked)} finished items have one.`
      : `**This leaves out ${w.without}, because going without costs next to nothing.** With ${w.without} the average is ${say(w.instead)}.`)),
    ...near.map((w) => `**With no ${w.without}: ${both(w.plan, w.rarer, odds)}.** The route below is ${both(plan, rarer, 'then')}, and ${why(w)}. For the other one's steps, now and later with --holding, add ${call(w)}.`),
  ];
  const without = (w) => (w.plan.noRoute ? `With no ${w.without} there's no way to make it at all` : `With no ${w.without} it's ${say(w.plan)}`);
  lines.push(...dear.filter((w) => !w.rule).map((w) => `**This price rests on a guess: it ${COUNTS_ON}.** ${without(w)}.`));
  if (late.length) lines.push(`I haven't worked out what it costs with no ${late.map((w) => w.without).join(', or with no ')}: ${untried ? 'the plan alone took over a minute' : 'it took too long'}. To see that, add ${late.map(call).join(' or ')}.`);
  return { lines, tests: Object.fromEntries(dear.filter((w) => w.rule).map((w) => [w.id, `${without(w)}, so test it before you spend much.`])), said: near.some((w) => w.id === 'junk'), noJunk: { none: "There's no way to make it without that.", dear: 'Going without costs over 3 times as much.' }[noJunk] };
}

// ---- --without
/** What he can call things by, besides a name or a word in mechanics.txt and any part of a currency's own name. */
const CALLED = { bone: ['Desecration', 'Preserved Cranium'], desecration: ['Preserved Cranium'] };
const SHORTEST = 3; // letters in part of a name: "e" is in 72 of them
/** What isn't a currency, what a craft file says for it, and what an answer calls it. */
const SOCKET = ['astrid', 'astrids', "astrid's", ASTRIDS.toLowerCase()];
const NOT_ITEMS = [[['junk', 'fractured junk'], { fracturedJunk: 'no' }, "fractured modifiers you didn't want"], [SOCKET, { astrid: 'no' }, ASTRIDS], ...Object.values(APART).map(({ call, field, without }) => [[call], { [field]: 'no' }, without])];
const GRADE = /^(Lesser|Greater|Perfect|Gnawed|Preserved|Ancient) /;
const bare = (name) => name.toLowerCase().replace(/s$/, '');

/** Currencies this base takes, by name: "Chaos Orb (3 grades)" where all of its grades are there, and each by its full name where some aren't. */
export function byGrade(some, { base, names }) {
  const steps = stepsOf(base, names);
  const grades = Map.groupBy(new Set([...names.values()].filter((name) => steps(name).length)), (name) => name.replace(GRADE, ''));
  return [...Map.groupBy(some, (name) => name.replace(GRADE, ''))].flatMap(([bare, here]) => (here.length > 1 && here.length === grades.get(bare)?.length ? [`${bare} (${here.length} grades)`] : here));
}

/** Everything he said to leave out, by name. */
export const leftOutBy = (given, { base, names }) => [...byGrade(given.avoid ?? [], { base, names }), ...NOT_ITEMS.filter(([, said]) => Object.entries(said).every(([field, no]) => given[field] === no)).map(([, , name]) => name)];

/**
 * The craft with these left out as well: each a currency, a kind of them ("hides") or part of a name ("whittling"), and then it's everything either
 * finds. "junk" is an item with a fractured modifier nobody asked for, and what an answer that leans on one of `APART` suggests. A craft file can say no to all of them as well.
 */
export function leaveOut(given, words, { base, names, mechanics }) {
  const steps = stepsOf(base, names);
  const known = [...new Set([...names].filter(([l]) => !l.startsWith('rune:')).map(([, name]) => name))];
  const said = (word) => NOT_ITEMS.find(([called]) => called.includes(word.toLowerCase()))?.[1];
  const socket = words.find((w) => SOCKET.includes(w.toLowerCase()));
  if (socket && !socketsOn(base)) throw new Error(`--without "${socket}": ${base.id} have no rune socket, so there's nothing to leave out.`);
  const avoid = words.filter((w) => !said(w)).flatMap((word) => {
    const kinds = mechanics.filter((m) => (CALLED[bare(word)] ?? []).includes(m.name) || [m.name, ...m.words].some((w) => bare(w) === bare(word)));
    const exact = known.filter((name) => name.toLowerCase() === word.toLowerCase());
    const items = exact.length ? exact : [...kinds.flatMap((m) => m.items), ...(word.length < SHORTEST ? [] : known.filter((name) => bare(name).includes(bare(word))))];
    if (!items.length) throw new Error(`--without "${word}": I don't know that one. Use a currency's full name, a kind of them like "hides", "alloys" or "catalysts", or "junk" for no fractured modifier you didn't want on the finished item.`); // those in APART are only for answers to suggest
    const used = items.filter((name) => steps(name).length);
    if (!used.length) throw new Error(`--without "${word}": that isn't used on ${base.id}, so there's nothing to leave out.`);
    return used;
  });
  return { ...given, ...Object.assign({}, ...words.map(said)), avoid: [...new Set([...(given.avoid ?? []), ...avoid])] };
}
