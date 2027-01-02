// Turns a solved craft into the answer to read, in the project's format. No odds are worked out here.
import { costOf, short } from './facts.mjs';
import { ASTRIDS } from './read.mjs';
import { LEANS, wayLines } from './routes.mjs';
import { NOT_WORTH_IT, wantsChill } from './solve.mjs';

const ROUGH = 0.05; // when the crafts played out can't show a gap smaller than this, the answer says that

/** Why a craft that wants a resistance gets no Flux, by what the engine calls it. */
const NO_FLUX = {
  unsafe: 'because there can be a resistance here that I can\'t follow one on: a Maximum Resistance, a "Fire and Chaos" kind of modifier, or a crafted or fractured one.',
  'no-room': 'because this craft wants too many modifiers for the engine to keep track of spare resistances as well.',
  failed: "because the engine couldn't finish in time with them in.",
};
export const digits = (x) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1).replace(/\.0$/, '') : x.toFixed(x < 0.1 ? 2 : 1).replace(/\.0+$/, ''));
export const percent = (p) => (p >= 0.995 ? (p > 0.99999 ? 'always' : 'over 99%') : p >= 0.1 ? `${Math.round(p * 100)}%` : p >= 0.001 ? `${(p * 100).toFixed(1)}%` : 'under 0.1%');
/** "25% increased Cast Speed" as "increased Cast Speed", for any roll of it. */
const wordsOnly = (text) => `"${text.replace(/^[^a-z]*/i, '').replace(/#/g, '…')}"`;
/** A share of what's finished, since "about over 99%" is no way to say it. */
const shareOf = (p) => (p >= 0.995 ? 'nearly all' : `about ${percent(p)} of`);
export const howOften = (p) => (p > 0.99999 ? 'every time' : `${percent(p)} of the time`);
const partOf = (p) => (p >= 0.995 ? 'nearly all' : percent(p)); // of a cost, where "always" isn't the word
const title = (word) => word[0].toUpperCase() + word.slice(1);
export const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** The time settings by name (pace.mjs). */
export const TIME_NAMES = { cheapest: 'Cheapest', quicker: 'Quicker', few: 'Few bases' };
/** How long something takes: "40 s", "39 min" or "2.5 h". */
export const howLong = (seconds) => (seconds < 59.5 ? `${Math.max(1, Math.round(seconds))} s` : seconds < 7200 ? `${Math.round(seconds / 60)} min` : `${digits(seconds / 3600)} h`);
/** What that counts, and what it doesn't. */
export const TIMED = '15 s for a base and a second or more for every click';
export const UNTIMED = 'thinking, trading for orbs or looking at the planner';

/** A price in exalts, as he reads it. */
export const moneyAt = ({ prices: { divine, chaos } }) => (ex) => `${digits(ex / divine)} div (${digits(ex / chaos)}c)`;

/** The item a row is about: "Rare with +28 to Strength (T2+), junk 0-1P/2S". */
function having(row) {
  if (row.rarity === 'normal') return 'White base';
  const [other, low] = [true, false].map((way) => row.blocked.filter((b) => b.endsWith(' in the way') === way));
  const blocked = row.blocked.length ? `${low.length ? `, ${list(low)} blocked` : ''}${other.map((b) => `, ${b}`).join('')}` : row.unblocked ? ', nothing blocked' : '';
  return `${row.rarity === 'magic' ? 'Magic' : 'Rare'}${row.have.length ? ` with ${list(row.have)}` : ', nothing wanted'}, ${row.junk}${row.clearing ? `, ${row.clearing}` : ''}${blocked}`;
}

const firsts = (pairs, n) => pairs.slice(0, n).map(([what, p]) => `${short(what)}${pairs.length > 1 ? ` (${percent(p)})` : ''}`);
/** Outcomes that read the same once shortened are one outcome. Likeliest first. */
const merged = (pairs) => [...Map.groupBy(pairs, ([what]) => short(what))].map(([what, same]) => [what, same.reduce((sum, [, p]) => sum + p, 0)]).sort((a, b) => b[1] - a[1]);

/** What ends a row's step: everything wanted it can land, or that there is nothing to land. */
function stopWhen(row) {
  const hit = row.lands.reduce((sum, [, p]) => sum + p, 0);
  const rest = row.lands.slice(3).reduce((sum, [, p]) => sum + p, 0);
  const again = row.next.find(([what]) => what === 'same again')?.[1] ?? 0;
  const goals = [...firsts(row.lands, 3), ...(rest > 0 ? [`any other one you want (${percent(rest)})`] : [])];
  if (again > 0.005 && hit < 0.02) goals.push('the item fits another row');
  return { hit, text: goals.length ? goals.join(', or ') : row.action.startsWith('Essence of the Abyss') ? 'once, it puts the Mark on' : 'once, it only clears the way' };
}

function tableRow(row, i, money, toGo) {
  const { hit, text } = stopWhen(row);
  const misses = firsts(merged(row.next).filter(([, p]) => p > 0.02), 3);
  const lose = row.lose > 0.005 ? `. Loses a wanted modifier ${howOften(row.lose)}` : '';
  const offer = row.echoes === undefined ? '' : row.echoes === Infinity ? ' · Echoes: reroll unless one of the three is wanted' : ` · Echoes: reroll if even the best of the three leaves over ${toGo(row.echoes)} to go`;
  return `| ${i + 1} | *${having(row)}:* ${row.action}${offer} | ${text} | ${hit > 0 ? percent(hit) : '-'} | ${money(row.cost)} (${digits(row.uses)} ${digits(row.uses) === '1' ? 'use' : 'uses'}) | ${misses.join(', or ') || '-'}${lose} |`;
}

/** One row's outcomes in a sentence, for the move to make now. */
function outcome(row) {
  const all = merged([...row.lands, ...row.next]).filter(([, p]) => p > 0.02).slice(0, 5);
  const rest = 1 - all.reduce((sum, [, p]) => sum + p, 0);
  const lose = row.lose > 0.005 ? ` It takes off ${row.gone.filter(([, p]) => p > 0.005).slice(0, 4).map(([what, p]) => `${short(what)} (${percent(p)})`).join(', or ')}.` : '';
  return `Then: ${all.map(([what, p]) => `${what} (${percent(p)})`).join(', ')}${rest > 0.005 ? `, something else (${percent(rest)})` : ''}.${lose}`;
}

/** What another move costs next to the plan's. Where time counts, one can be cheaper and slower, or only go through more bases. */
export function moreFor({ more, seconds, bases }, say) {
  const isNothing = /^0(?!\.)/.test(say(Math.abs(more)));
  return more < 0 && !isNothing ? `costs about ${say(-more)} less but takes ${seconds >= 1 ? `${howLong(seconds)} longer` : `${digits(bases)} more bases`}` : `costs ${isNothing ? 'as good as nothing' : `about ${say(more)}`} more`;
}
/** The move to make now, with what comes of it. Where the Alloy the plan names can't go on this very item, it's another, or whatever frees the way for one. */
function nextMove(row, say) {
  if (!row.instead) return `${row.action}.** ${outcome(row)}${row.second ? ` Next best: ${row.second.action.replace(/^Start over with/, 'start over on')}, which ${moreFor(row.second, say)} if you do it this once.` : ''}`;
  const { by, use, clears, fractured } = row.instead;
  const why = `Your item has ${wordsOnly(by)} on it, so the game refuses ${short(row.action)}: an item holds one modifier of a kind.`;
  return clears ? `${use}.** ${why} ${use} clears the same slot. ${outcome(row)}` : `${use ?? 'start over on a new base'}.** ${why} ${use ? 'Nothing else clears that slot now, so take something off first, then paste the item again' : fractured ? 'Nothing else clears that slot, and that one is fractured' : 'Nothing this craft may use clears that slot or takes that one off'}.`;
}

/** What "ruled out" and "usable" mean in these rows: which fractured modifier rules each of their essences out. */
function clearingLines({ blockers }, shown) {
  const said = blockers.filter((b) => shown.some((r) => r.clearing?.includes(b.name)));
  if (!said.length) return [];
  const levels = (texts) => texts.filter((t) => /^\+# to Level of all .*Skills$/.test(t));
  const words = (texts) => [...(levels(texts).length > 1 ? ['a "+# to Level of all … Skills" modifier'] : levels(texts).map(wordsOnly)), ...texts.filter((t) => !levels(texts).includes(t)).map(wordsOnly)];
  return ['', `**Look at what's fractured on the item before you use an Alloy or Essence.** ${said.map(({ name, by }) => `${name} is ruled out while ${words(by).join(' or ')} is fractured`).join(', and ')}. If one of these is ruled out on your item and the row doesn't say so, or no row fits, paste the item and run this again with --holding.`];
}

/** Which Alloys and Essences in these rows a rolled modifier can keep off, and what to use then. The rows can't say, because the plan doesn't know which junk is on the item. */
function keptOffLines({ keptOff = [] }, shown) {
  const said = keptOff.filter((k) => shown.some((r) => r.action.startsWith(k.name)));
  const then = ({ next, loosen }) => [...next.slice(0, 2), ...(loosen ? [`a ${loosen}`] : [])].join(', or else ') || 'a new base';
  return said.length ? ['', ...said.map((k) => `**The game refuses ${k.name} while ${k.by.map(wordsOnly).join(' or ')} is on the item,** because an item holds one modifier of a kind. Use ${then(k)} there instead.`)] : [];
}

/** How a young league's prices have moved: the plan's cost over the last day and before that, all in divines. On its first day there's a warning already. */
function settling(league, today, { firstDay, lastDay, before }) {
  if (firstDay && !lastDay.length) return [];
  const [low, high] = [Math.min, Math.max].map((most) => digits(most(today, ...lastDay)));
  const range = lastDay.length ? `Over the last day this same plan came to ${low === high ? `about ${low}` : `between ${low} and ${high}`} div${before ? `, and ${before.back / 24} days ago to ${digits(before.cost)}` : ''}.` : "I have no earlier hour to compare this with yet.";
  return [`**${league}'s prices are still settling.** ${range} They can still move well past that.`];
}

/** How a Potent Liquid Contempt makes room on a jewel, and what its wrong pick means. */
function contemptLines({ side, needed }, { roomy }) {
  const [other, many, few] = side === 'prefix' ? ['suffix', 'prefixes', 'suffixes'] : ['prefix', 'suffixes', 'prefixes'];
  const kept = roomy > 0.99 ? 'The finished jewel keeps' : `About ${percent(roomy)} of finished jewels keep`;
  return [
    `**The Potent Liquid Contempt is a coin flip.** Half the time it makes room for a third ${side}. It sits in a ${other} slot itself, so one ${other} is left. The other half it makes room for a third ${other} instead: start over, because nothing takes it off. That jewel can still hold three ${few} and a ${side}, so keep it for that or sell it. The cost counts it as worth nothing.`,
    `After it I count on Chaos, Exalted and Annulment Orbs, Preserved Craniums and catalysts still working, because they add nothing fractured. Nobody has confirmed that. No emotion, Raw Bloodstone or Fracturing Orb works.${needed ? '' : ` ${kept} it for good, so if you'd mind that, put it in "avoid".`}`,
    needed && `Two of the three with "increased Effect of ${title(many)}", from a Potent Liquid Ferocity, are about as strong, and usually cost about half as much or less. To price that, ask for "Emotion_CraftedJewel${title(side)}Effect" in place of the third.`,
  ].filter(Boolean);
}

/** What the craft costs if an Essence of the Breach `works` on something fractured, which only a test can tell. `price` puts a solve in words. */
function breachLine(works, price, { holding, locked, crafted }) {
  const IF = 'if an Essence of the Breach works on an item that already has a fractured modifier';
  const spoilt = works.locked > 0.01 && !works.stuck ? ` But then ${shareOf(works.locked)} finished ones have a fractured modifier you didn't want.` : '';
  const cost = works.failed ? `**I couldn't work out what ${holding ? 'finishing yours' : 'this'} costs ${IF}.** It could be a lot less.`
    : `**${holding ? 'Finishing yours is' : "It's"} ${price(works)} ${IF}${locked ? '.**' : ',** because something can be fractured first.'}${spoilt}`;
  const when = holding ? `, so do it before your next move.${locked && !crafted ? " If you'd start over anyway, yours will do for it." : ''}` : '.';
  return `${cost} I count on it being refused, because the game refuses a Potent Liquid Contempt that way and words the two the same. The test is below${when}`;
}

/** What to do when the engine runs out of time. */
export const BIG = "A big craft does that. A quieter computer hardly helps, because the limit is on the engine's own work and not on the clock.";
const LOOSE = ' (a loose search, so read the listing)';

/** Buying one that's a Flux away from finished. `under`: what it can cost at most. */
function buySwap({ link, loose, makes, takes, start }, flux, under, hybridToo) {
  const element = (id) => id.split('/')[1].replace('Resistance', '');
  const elements = takes.map(element).join(' or ').replace(/ or (?=.* or )/, ', ');
  return `Or buy one with ${start === 1 ? 'T1' : `T${start} or better`} ${elements} Resistance instead of ${element(makes)}, and use a ${flux} on it, if it's under ${under}: [trade search](${link})${loose ? LOOSE : ''}. Take one with no other ${elements} Resistance${hybridToo ? '' : ', no "Fire and Chaos" kind'} and no Maximum Resistance, or the Flux could pick that.`;
}

const NO_COST = { 'no-route': 'no route', 'no-room': 'not tried', 'too-big': 'too big to work out', 'too-slow': 'too much to work out in time', failed: 'more than I could work out' };

/** How these facts put costs: `money` in div and chaos, `inDiv`, `inChaos`, `some` in whichever fits, and `off` for another solve of the same craft. */
function voiceOf(facts) {
  const inDiv = (ex) => `${digits(ex / facts.div)} div`;
  const off = (r) => { const { why, cost, bound } = costOf(facts, r); return why ? NO_COST[why] : `${{ exact: '', upper: 'at most ', lower: 'at least ' }[bound]}${inDiv(cost)}`; };
  const inChaos = (ex) => `${digits(ex / facts.chaos)}c`;
  return { money: moneyAt(facts.sheet), inDiv, inChaos, some: (ex) => (ex < facts.div ? inChaos(ex) : inDiv(ex)), off };
}
/** What a new start takes: "the base (1 div) and Astrid's Creativity (30c)". */
const startsWith = ({ base, craft, names, sheet }, { inChaos }) => list([`the base (${base})`, ...craft.runes.map((r) => `${names.get(`rune:${r}`)} (${inChaos(sheet.prices[`rune:${r}`])})`)]);
const eats = (last) => list(last.eats.map(title));

/** The answer in words, from what facts.mjs worked out. */
export function answer(facts) {
  const { market, modifiers, patch, last } = facts;
  const voice = voiceOf(facts);
  const stamp = `[${market.league}, softcore trade · modifiers from game version ${modifiers.client} (${modifiers.dataDate}), ${patch.label} · ${market.label}]`;
  const warnings = facts.warnings.map((l) => `**${l}**`);
  if (facts.solved.plan.finished) return [...warnings, last ? `**Next move: socket ${last.name} (${voice.inChaos(facts.lastCost)}), and it's finished.** It takes a rune socket, and turns every ${eats(last)} modifier on the item into ${title(last.element)}. ${stamp}` : `That item already has everything you asked for. ${stamp}`].join('\n');

  const ways = waysIn(facts, voice);
  return [
    ...warnings, ...costLines(facts, voice, stamp), ...timeLines(facts, voice), ...itemLines(facts, voice), ...aboutLines(facts, voice), ...heldLines(facts, voice), ...buyLines(facts, voice), ...ways.lines, '',
    ...tableLines(facts, voice), ...afterTable(facts, voice, ways), ...doubtLines(facts, voice, ways),
    '', ...[...market.notes, ...facts.unsure, ...priceNotes(facts, voice), ...oddsNotes(facts), ...leftOutNotes(facts), ...engineNotes(facts)].map((n) => `- ${n}`), '', `Worked out in ${facts.seconds.toFixed(1)} s.`,
  ].join('\n');
}
const waysIn = (facts, { off }) => wayLines(facts.solved, { say: off, ways: facts.ways, share: shareOf, odds: facts.jewel || facts.guessed ? 'if what you want is half as likely' : `if what you want is ${rarerBy(facts)}% rarer` });

/** What the answer puts in bold that the windows have a place of its own for: the figures, the move and what rules one out. */
const HAS_A_PLACE = /^(Cheapest|Quicker|Few bases|Expect |Next move|Uses a rune socket|You'll use|The game refuses |Look at what's fractured|When something you don't want gets fractured)/;
const NOT_TRIED = "I haven't worked out what it costs with no "; // a route that ran out of time, which isn't in bold
/** Everything else it puts in bold, a line each and without what's only for typing: the windows show these by the cost, so that nothing said here is hidden there. */
export function warned(facts) {
  const voice = voiceOf(facts);
  const ways = waysIn(facts, voice);
  const lines = [...costLines(facts, voice, ''), ...itemLines(facts, voice), ...aboutLines(facts, voice), ...heldLines(facts, voice), ...ways.lines, ...afterTable(facts, voice, ways), ...priceNotes(facts, voice), ...leftOutNotes(facts), ...engineNotes(facts)];
  const bold = lines.filter((l) => l.includes('**') || l.startsWith(NOT_TRIED)).map((l) => l.replaceAll('**', '').split(/(?<=\.) (?=[A-Z])/).filter((sentence) => !/--|craft file|See "/.test(sentence)).join(' '));
  const lone = (l) => l.replace('The route below is', 'This plan is').replace(/ \([a-z0-9]+(-[a-z0-9]+)+\)/g, ''); // a rule's name is for looking it up in rules.txt
  return [...bold.filter((l) => l && !HAS_A_PLACE.test(l)).map(lone), ...facts.unproven.map(unprovenLine)];
}
export const unprovenLine = (r) => `Not proven yet: ${r.rule} To test it: ${r.cheapest_test}.`;
const rarerBy = ({ doubt }) => (doubt.more - 1) * 100;

/** The first lines: what it costs, and how far that can be trusted. */
function costLines({ solved: { plan }, time, holding, route, bound, total, eighty, div, before, market, gap, played }, { money, inDiv }, stamp) {
  const lines = [`**${TIME_NAMES[time]}${holding ? ' from here' : ''}: ${list(route)}. ${{ exact: 'About', upper: 'At most', lower: 'At least' }[bound]} ${money(total)} on average, under ${inDiv(eighty)} 80% of the time.** ${stamp}`];
  if (plan.ranOut) lines.push(`**The engine stopped before it was sure, so there may be a cheaper way than this.** ${BIG}`);
  if (before) lines.push(...settling(market.league, total / div, before));
  if (gap) lines.push(`**Expect ${money(played.cost)} instead, ${percent(Math.abs(gap))} ${gap > 0 ? 'more' : 'less'}, and under ${inDiv(played.eighty)} 80% of the time.** That's what this plan costs when it's played out ${plan.plays.toLocaleString('en-GB')} times on the real modifier list. The rest of this answer is worked out by a shortcut that doesn't remember which junk is on the item.`);
  return lines;
}

/** How long it takes, and with a time setting what it is next to the cheapest plan. */
function timeLines({ takes, materials, holding, beside }, { some }) {
  if (takes === undefined) return [];
  const [{ count }] = materials;
  const bases = `${digits(count)} ${holding ? 'new ' : ''}base${digits(count) === '1' ? '' : 's'}`;
  return [`Time: about ${howLong(takes)}${digits(count) === '0' ? '' : ` and ${bases}`} on average, at ${TIMED}. That's without ${UNTIMED}.${beside ? ` ${besideWords(beside, some)}` : ''}`];
}
function besideWords({ cost, seconds, bases, isSame }, some) {
  if (isSame) return "It's the cheapest plan as well.";
  const more = (x, words, [up, down] = ['more', 'less']) => `${words(Math.abs(x))} ${x > 0 ? up : down}`;
  return `Next to the cheapest plan that's ${list([more(cost, some), ...(Math.abs(seconds) < 1 ? [] : [more(seconds, howLong)]), ...(Math.abs(bases) < 0.05 ? [] : [more(bases, (n) => `${digits(n)} base${digits(n) === '1' ? '' : 's'}`, ['more', 'fewer'])])])}.`;
}

/** What it makes, and what it reads his item as. */
function itemLines(facts, voice) {
  const { given, craft, goesFor, holding, read, wants, last, lastCost, roomPasted, corrupted } = facts;
  const lines = holding ? [`Your item, as I read it: ${read}.`] : [];
  lines.push(`Making: ${given.name ?? craft.baseId}. Wanted: ${list(wants)}, on item level ${craft.level}.${holding ? '' : ` Included: ${startsWith(facts, voice)}${last ? `, and ${last.name} (${voice.inChaos(lastCost)}) once at the end` : ''}.`}`);
  if (goesFor.length) lines.push(`**Of the choices, this plan only goes for ${list(goesFor)}.** Keeping them all open came out dearer, or I couldn't work it out, because the engine can't plan everything around a choice, so there may be a cheaper way still. Below, any other choice counts as junk. If one lands and the rest is there, you're done.`);
  if (corrupted) lines.push('The one you pasted is Corrupted. This makes it before that.');
  if (roomPasted && !craft.contempt?.needed) lines.push(`**The jewel you pasted also has "${roomPasted}" on it, from a Potent Liquid Contempt. This cost leaves that out.** If you want three on that side, put the third in a craft file's "want".`);
  return lines;
}

/** What to know about the currencies this plan turns on. */
function aboutLines(facts, { off, inDiv, inChaos }) {
  const { craft, solved: { plan, markRarer }, last, vialSwings, wants, socket } = facts;
  const breach = facts.breach && breachLine(facts.breach, (r) => `${costOf(facts, r).bound === 'exact' ? 'about ' : ''}${off(r)}`, facts);
  const lines = [];
  if (vialSwings) lines.push(`**It could be ${markRarer.failed ? 'far more' : off(markRarer)}: how often a vial brings each of its Bloodmarks is a guess.** See "Weakest number".`);
  if (socket) lines.push(...socketLines(socket, { inDiv }));
  const picking = picksIn(plan, craft).length;
  if (craft.contempt && picking) lines.push(...contemptLines(craft.contempt, plan));
  else if (picking) lines.push(`A ${craft.picks} gives one of two crafted modifiers: "increased Effect of Prefixes", a suffix, or "increased Effect of Suffixes", a prefix. When that side is full, it takes one of its modifiers off. If you get the wrong one, that has to come off before you can use another.`);
  if (breach) lines.push(breach);
  if (plan.assumes.flux) lines.push('A Flux turns one resistance into another at a matching tier, so where a row names several, any of them will do. It rolls the number again within that tier. Keep it off an item with another resistance it could pick that\'s crafted, desecrated or below those tiers' + (plan.assumes.hybrids ? ', unless a row names it. What a desecrated one turns into is still desecrated.' : '.'));
  if (last) lines.push(`An item can't roll the same modifier twice, so this rolls ${last.copies === 2 && !last.strict ? 'any two of its Fire, Cold and Lightning versions' : `it beside its ${eats(last)} versions`}, and ${last.name} turns the others into ${title(last.element)} at the end.`);
  if (last?.strict) lines.push(`**Stop as soon as any ${last.copies} of the Fire, Cold and Lightning versions are on it at those tiers, whichever they are${wants.length > last.copies ? ', along with everything else you want' : ''}.** The plan below also wants particular ones, so it costs more than it has to.`);
  return lines;
}
/** That the rune socket goes to Astrid's Creativity, for good, and what keeping it free comes to. */
function socketLines({ share, free, both, anyway }, { inDiv }) {
  const why = both ? `${list(both)} are both crafted, and an item holds one crafted modifier, or two with that in.` : `It lets the item hold a second crafted modifier.`;
  return [
    `**Uses a rune socket${share < 0.995 ? ` on ${shareOf(share)} finished items` : ''}, for ${ASTRIDS}.** ${why} It's socket-bound, so that socket is gone for good. Socket it when a row says so and not before, because most bases never need it. One with no socket takes an Artificer's Orb first.`,
    ...(free === undefined ? [] : [`With the socket kept free it's about ${inDiv(free)}. For those steps, add \`--without astrid\`.`]),
    ...(anyway ? [`**You said to keep the rune socket free, and this can't be made that way.** Take one of those two out for that.`] : []),
  ];
}
const picksIn = (plan, craft) => plan.rows.filter((r) => craft.picks && r.action.includes(craft.picks));

/** What to do with the item he holds. */
function heldLines(facts, voice) {
  const { holding, solved: { plan }, noRune, names, sheet } = facts;
  const lines = [];
  if (holding) lines.push(`**Next move: ${plan.now ? nextMove(plan.now, voice.some) : `start over on a new base.** ${plan.drop ?? NOT_WORTH_IT}`}`,
    `The cost is what finishing your item takes on top of what's already in it. Starting over means paying again for ${startsWith(facts, voice)}.`);
  for (const r of noRune) lines.push(`**I can't see ${names.get(`rune:${r}`)} on your item, and no step here adds it.** If it isn't in yet, add ${voice.inChaos(sheet.prices[`rune:${r}`])}.`);
  if (plan.stuck) lines.push("Fractured modifiers you didn't ask for stay on your item: those slots can never be changed.");
  return lines;
}

function buyLines({ holding, worth, swap, trade, names, solved: { plan } }, { inDiv }) {
  const under = (ex) => `${inDiv(ex)}${holding ? ' plus what yours sells for' : ''}`;
  return [`Buy one instead if it's listed under ${under(worth)}: [trade search](${trade.link})${trade.loose ? LOOSE : ''}`, ...(swap ? [buySwap(swap, names.get(swap.listing), under(swap.under), plan.assumes.hybrids)] : [])];
}

function tableLines({ shown, hidden, share, last, lastCost }, { inDiv, inChaos }) {
  const blocked = shown.some((r) => r.blocked.some((b) => !b.endsWith(' in the way')) || r.unblocked) ? ' Blocked means some of that junk is a low tier or close relative of it, so it can\'t land yet.' : '';
  const crafted = shown.some((r) => r.have.some((h) => h.endsWith('(crafted)'))) ? ' Crafted means an Essence, Alloy or emotion put it there. One that was rolled needs a row without that word.' : '';
  const its = shown.some((r) => r.have.some((h) => h.endsWith('Modifier allowed'))) ? " \"Modifier allowed\" is the Contempt's own line, which isn't counted as junk." : '';
  const closed = shown.some((r) => r.closed.length);
  return [
    `Junk is anything you don't want, low tiers included: 1-2P/0S is 1 or 2 prefixes and no suffixes.${blocked}${crafted}${its}${closed ? " Closed marks aren't counted as junk." : ''}`, '',
    '| # | Do this | Stop when | Chance | Average cost | On a miss |', '|---|---|---|---|---|---|', ...shown.map((r, i) => tableRow(r, i, inChaos, inDiv)),
    ...(last ? [`| ${shown.length + 1} | *Rare with all of that on it:* socket ${last.name}. It takes a rune socket, and turns every other ${eats(last)} modifier on the item into ${title(last.element)} too | it's finished | always | ${inChaos(lastCost)} (1 use) | - |`] : []),
    '', `This table covers ${share < 0.005 ? 'all' : percent(1 - share)} of the cost.${hidden ? ` ${hidden} other situations aren't in it.` : ''} If your item doesn't fit a row, or fits two, paste it and run this again with --holding.${closed ? " I can't read one with a closed mark on yet. If no row works for that, reforge it and paste it then, though that rules out more marks and the Fracturing Orb." : ''}`,
  ];
}

/** What the rows can't say themselves, and what it all takes. */
function afterTable(facts, voice, ways) {
  const { shown, solved: { plan }, craft, lockers, materials } = facts;
  const lines = [];
  if (shown.some((r) => r.keepsOne)) lines.push('', 'A bone offers three modifiers. The odds assume you keep the one that is cheapest to finish from: a wanted one if it\'s there, and otherwise the easiest to get rid of.');
  if (shown.some((r) => r.action.includes('Omen of Whittling'))) lines.push('', "The Omen of Whittling takes off the modifier with the lowest level, even if it's one you want. The plan knows every level, but the rows don't say when it matters. If you're not sure what would go, paste the item and run this again with --holding.");
  lines.push(...clearingLines(plan, shown), ...keptOffLines(plan, shown));
  if (plan.locked > 0.01 && !plan.stuck && !ways.said) lines.push('', `${title(shareOf(plan.locked))} finished items have a fractured modifier you didn't want, from the ${list(lockers)}. That slot can never be changed. ${ways.noJunk || 'If you\'d mind, run it again with \`--without junk\`.'}`);
  if (craft.noFracturedJunk && lockers.length) lines.push('', "**When something you don't want gets fractured, start over.** You want none of that on the finished item, so I count it as worth nothing. Whatever you sell it for comes off the cost.");
  if (plan.overs.cost > plan.cost * 0.01) lines.push('', `You start over about ${digits(plan.overs.times)} times on average, which is ${voice.inChaos(plan.overs.cost)} of the total: ${startsWith(facts, voice)} each time.`);
  return [...lines, '', `**You'll use, on average:** ${materials.filter((m) => m.matters && !m.base).map((m) => `${digits(m.count)} ${m.name}`).join(', ')}.`, ''];
}

// ---- What could be wrong with it
/** Each thing that could be, by its `id` in the facts: what it is, and what the total would be then. */
const DOUBTS = {
  weights: (_, facts, { off }) => {
    const { rarer, commoner } = facts.solved;
    const wide = `If the ones you want are all really half as likely it's ${off(rarer)}, if twice as likely ${off(commoner)}.`;
    if (facts.jewel) return `how likely each modifier is on a jewel. Nobody has published that, so I take them all as equally likely. ${wide}`;
    if (facts.guessed) return `the modifier weights. Nobody has measured a ${facts.guessed}'s, so they're guesses from other weapons. ${wide}`;
    return `the modifier weights, which are community estimates and not in the game files. If the ones you want are all really ${rarerBy(facts)}% rarer it's ${off(rarer)}, if ${rarerBy(facts)}% commoner ${off(commoner)}.`;
  },
  unpublished: () => "the odds of the modifiers you want. Nobody has published them for desecrated ones, so they're assumed equal, and I can't say how far off that is.",
  catalysts: ({ tries: [stronger] }, { jewel }, { off }) => `how much catalysts help. I take a full 20% as making their modifiers 4 times as likely, which one player counted${jewel ? ' on rings' : ''}. At 5 times, which Craft of Exile is said to use, it's ${off(stronger)}.`,
  runes: ({ tries: [half, double] }, _, { off }) => `the weights of the modifiers the rune adds, which come from one spreadsheet from before 1.0.0. It credits Krakenbul, and about 110,000 Chaos Orbs across every base. At half of them it's ${off(half)}, at double ${off(double)}.`,
  vial: ({ tries: [rarer] }, { vials, craft }, { off }) => `how often the vial brings the Bloodmark you want. Nobody has published it, so I take ${list(vials.map((v) => `each of the ${v.brings} that a ${v.name} can bring`))} as equally likely. ${wantsChill(craft) ? 'That fits your own impression of Immune to Chill, from about 8 pairs of boots, which is too few to rule out a third as often' : 'The only one players have counted, Gain 1 Darkness, came about an eighth as often as that'}. At that rate it's ${off(rarer)}.`,
  pick: ({ tries: [rarer, commoner] }, { craft, solved: { plan } }, { off }) => {
    const usesOf = (rows) => rows.reduce((sum, r) => sum + r.uses, 0);
    const picking = picksIn(plan, craft);
    const onFractured = usesOf(picking.filter((r) => r.junk.startsWith('fractured junk') || r.have.some((h) => h.endsWith('(fractured)')))) > usesOf(picking) / 2;
    return `how often a ${craft.picks} gives the one you want of its two modifiers. ${craft.contempt ? "Streamers and one tool's owner say half the time, and 18 uses I found counted fit that" : "I've found no published count, so I take it as half the time"}. At a quarter of the time it's ${off(rarer)}, at three quarters ${off(commoner)}.${onFractured ? ' This plan mostly uses it on a jewel with a fractured modifier. If one of those always gave the wrong one, it would never finish.' : ''}`;
  },
  void: ({ tries: [kept] }, _, { off }) => `which tier of Chaos a Void Flux gives. I go by poe2db's table, where T3 of an element gives T2. If it kept the element's tier number instead, it's ${off(kept)}.`,
  'price-gap': ({ use }, { total }, { inDiv, inChaos }) => `the price of ${use.name}: ${inChaos(use.price)} on GGG's exchange but ${inChaos(use.other)} on poe.ninja. At the other price the total is ${inDiv(total + use.count * (use.other - use.price))}.`,
  price: ({ use, sure }) => `the price of ${use?.name}, which is ${partOf(use?.share)} of the cost.${sure ? ' How often things roll hardly matters here.' : ''}`,
};

function doubtLines(facts, voice, ways) {
  const { weakest, others, range, dearest, biggest, total, unproven } = facts;
  const { inDiv } = voice;
  const said = (doubt) => DOUBTS[doubt.id](doubt, facts, voice);
  const swing = `${biggest.start ? `what you start on, ${startsWith(facts, voice)},` : biggest.name} is ${partOf(biggest.cost / total)} of the total, so 10% on its price moves it by ${inDiv(biggest.cost / 10)}.`;
  return [
    `**Weakest number:** ${said(weakest)}${range?.wide ? ` With each guess about odds${range.all ? '' : ' I could work out'} tried on its own, the total runs from ${inDiv(range.low)} to ${inDiv(range.high)}.` : ''}`,
    `**Test first:** ${unproven.length ? unproven.map((r, i) => `${i ? title(r.cheapest_test) : r.cheapest_test}. (Rule ${r.id} is unproven: ${r.status}.)${ways.tests[r.id] ? ` ${ways.tests[r.id]}` : ''}`).join(' ') : `no rule this route needs is waiting on a test. Try the dearest step once on junk: ${dearest.action}.`}`,
    `**What would change this:** ${[...others.map(said), swing].map((t, i) => (i ? title(t) : t)).join(' ')}`,
  ];
}

// ---- What the numbers rest on
function priceNotes({ uses, mine, yours, div }, { inChaos }) {
  const notes = [];
  const leaned = uses.filter((u) => u.share >= LEANS);
  if (leaned.length) notes.push(`Prices this leans on: ${leaned.map((u) => `${u.name} ${inChaos(u.price)}${u.name in mine ? ' (yours)' : u.alone && u.thin ? ` (only ${u.traded} traded, so it may be off)` : u.thin ? ` (poe.ninja's, and only ${u.traded} traded on the exchange, so it may be old or a guess)` : u.traded && u.name !== 'Chaos Orb' ? ` (${u.traded.toLocaleString('en-GB')} traded)` : ''}`).join(', ')}. 1 div = ${inChaos(div)}.`);
  if (yours) notes.push(`${yours.days > 0 ? `**Your own prices here are ${yours.days} day${yours.days > 1 ? 's' : ''} old**` : 'Your own prices from today'}: ${yours.names.map((k) => `${k} ${mine[k]}`).join(', ')}.`);
  return notes;
}

function oddsNotes({ solved: { plan }, jewel, read, pasted, last, vials, craft }) {
  const notes = [];
  if (plan.assumes.bones) notes.push('The odds of each desecrated modifier are assumed equal. Nobody has published them.');
  if (jewel && plan.assumes.bones) notes.push("The Preserved Cranium's text gives no highest item level, so I take it as having none.");
  if (jewel && jewel.noPrice.length) notes.push(`I have no price for ${list(jewel.noPrice)} right now, so routes using ${jewel.noPrice.length > 1 ? 'them' : 'it'} are left out.`);
  if (jewel) notes.push(`Any roll in the ranges above counts, because a jewel's modifiers have no tiers.${pasted ? ' One with rolls as good as yours costs more to make, and to buy.' : ''}`);
  if (jewel && (read || pasted)) notes.push("Quality and an Effect of Prefixes or Suffixes make a jewel's numbers bigger than they rolled, so I go by which modifiers yours has and not by how good they are.");
  if (last) notes.push(`Iron and the Fracturing Orb are left out: a fractured modifier can't be altered, so ${last.name} couldn't turn it. Locking the ${title(last.element)} one would be safe, but I can't tell the engine that, so there may be a cheaper way.`);
  if (vials.length && plan.assumes.vial) notes.push(`A Bloodvial that brings the wrong modifier ends the item: it lands fractured, and an item can only have one Bloodmark.${craft.baseId.startsWith('Amulets') ? " On an amulet, that each vial has a list of its own is my reading of the game files. The game doesn't say it." : ''}`);
  return notes;
}

/** What has no price here, or no way into the engine. */
function leftOutNotes({ noPrice, unpricedToo, solved: { plan } }) {
  const notes = [];
  if (noPrice.length) notes.push(`${list(noPrice)} could bring it too, but I have no price for ${noPrice.length > 1 ? 'them' : 'it'} right now, so ${noPrice.length > 1 ? "they're" : "it's"} left out.`);
  if (unpricedToo.length) notes.push(`**Left out: ${list(unpricedToo)},** because I have no price for ${unpricedToo.length > 1 ? 'them' : 'it'} right now. With ${unpricedToo.length > 1 ? 'them' : 'it'} this could be a lot cheaper.`);
  if (plan.fluxes === 'strict') notes.push('The resistances you want need different tiers. A spare one only counts here when it\'s good enough for all of them, so there may be a cheaper way.');
  else if (plan.fluxes) notes.push(`**Fluxes are left out${plan.assumes.flux ? ' for the item you hold' : ''},** ${NO_FLUX[plan.fluxes]} With them this could be a lot cheaper.`);
  return notes;
}

/** What the engine couldn't settle, what the records say isn't sure or isn't there, and what's still to do. */
function engineNotes({ solved: { plan }, untried, noise, shaky, missing, avoided, given }) {
  const notes = [];
  if (!plan.drop && plan.played === undefined) notes.push("The engine couldn't play this craft out on the real modifier list, so I haven't checked its average that way.");
  if (untried.length) notes.push(untriedNote(untried));
  if (noise > ROUGH) notes.push(`There was only time to play this craft out ${plan.plays.toLocaleString('en-GB')} times on the real modifier list. So its average and its 80% figure could be up to ${percent(noise)} off without me seeing it. ${BIG}`);
  if (plan.omenUntried) notes.push("The engine couldn't settle whether the Omen of Whittling makes this cheaper, so it's left out.");
  if (plan.astrids?.untried) notes.push(`**I couldn't work out in time whether ${ASTRIDS} makes this cheaper, so it's left out.**`);
  if (plan.withoutBones) notes.push('The engine ran out of time with desecration in, so this is the best route without it.');
  if (shaky.length) notes.push(`**Changed in a patch and not rechecked yet: ${list(shaky)}.** This leans on ${shaky.length > 1 ? 'them' : 'it'} (see mechanics.txt).`);
  if (missing.off.length) notes.push(`**Left out: ${list(missing.off)}.** I don't know that ${missing.off.length > 1 ? "they're" : "it's"} in this league (see mechanics.txt). With ${missing.off.length > 1 ? 'them' : 'it'} this could be cheaper.`);
  if (avoided.length) notes.push(`Left out, because you said so: ${list(avoided)}.`);
  if (missing.unpriced.length) notes.push(`Not priced, because the engine can't model it: ${list(missing.unpriced)}. A route using one could be cheaper.`);
  return [...notes, ...(given.then ?? []).map((t) => `**Still to do after this, and not in the cost:** ${t}`)];
}
function untriedNote(untried) {
  const [they, them] = untried.length > 1 ? ['they', 'them'] : ['it', 'it'];
  const isHopeless = (s) => s.tooBig || s.broke;
  const [noRoom, hopeless] = [untried.some((s) => s.noRoom), untried.every(isHopeless)];
  return `**${untried.length > 1 ? `${untried.length} guesses about the odds are` : 'One guess about the odds is'} left out, because ${noRoom ? 'this computer is busy or short of memory' : hopeless ? `the engine couldn't work ${them} out` : `${they} took too long`}.** So the weakest number could be another one, and the total could range wider.${hopeless ? '' : ` Close other programs and run this again to try ${untried.some(isHopeless) ? 'the rest' : 'them all'}.`}`;
}

/** The same answer for reading in a terminal: each step on lines of its own, and the long trade link at the bottom. */
export function plain(text) {
  const links = [...text.matchAll(/\[trade search\]\((\S+?)\)/g)].map(([, link]) => link);
  const number = (i) => (links.length > 1 ? ` ${i + 1}` : '');
  const lines = links.reduce((all, link, i) => all.replace(`[trade search](${link})`, `link${number(i)} at the bottom`), text).split('\n').filter((l) => !/^\|( #|---)/.test(l)).map((l) => {
    if (!l.startsWith('| ')) return l;
    const [n, what, stop, chance, price, miss] = l.slice(2, -2).split(' | ');
    return `${n}. ${what}\n   Stop when: ${stop}${chance === '-' ? '' : `. Chance: ${chance}`}\n   Cost: ${price}. On a miss: ${miss}\n`;
  });
  return [...lines, ...links.flatMap((link, i) => ['', `Trade search${number(i)}:`, link])].join('\n').replaceAll('**', '').replace(/\*([^*\n]+:)\*/g, '$1');
}
