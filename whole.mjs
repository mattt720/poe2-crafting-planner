// The whole plan while he crafts: which of the two pages he's on, the rows from the item in his hand on, and what a click there does. The rows come from stages.mjs. After
// a click on one, nobody knows what else landed, so his item is everything it could be, each as likely as the plan has it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { digits } from './answer.mjs';
import { cached } from './prices.mjs';
import { DONE, LANDS, likeliest, LOSES, NEW_BASE as BASE } from './stages.mjs';
import { isShut, NEW_BASE, STAGE, stepOn } from './trail.mjs';
import { oneOf } from './typed.mjs';
import { chanceOf, changeIn, countsOn, moneyIn, moveNamed, SHOWS as MATTERS, tenths, wordOf } from './views.mjs';

const LOOKS = ['plan', 'step'];
const LAST = 'look.json'; // which one he used last, for the next time he opens the windows
const NEVER = 'The plan never has an item like that. Paste yours instead.';
const SHOWS = 0.01; // an end rarer than this isn't drawn, but said
const ENDS = 6;
const AGAIN = 2; // rounds of a loop: up to this many it doesn't say how many

/** Which page he used last. The first time it's the whole plan. */
function lastLook() { try { return oneOf(JSON.parse(readFileSync(cached(LAST), 'utf8')).look, LOOKS, 'page'); } catch { return LOOKS[0]; } }

export class Whole {
  look = lastLook();
  /** `move` gives where he is, `put` changes part of that, and `turnTo` puts another item in his hand. */
  constructor({ move, put, turnTo }) { Object.assign(this, { move, put, turnTo }); }

  static CAN = {
    look: (whole, { look }) => whole.#see(oneOf(look, LOOKS, 'page')),
    land: (whole, { end, each, card }) => whole.#land(end, each, card),
    affix: (whole, { is, on, card }) => whole.#affix(String(is), Boolean(on), card),
    narrow: (whole, { column, card }) => whole.#narrow(column, card),
    follow: (whole, { row, stage, card }) => whole.#follow(row, stage, card),
  };
  async do({ does, ...given }) {
    if (!Object.hasOwn(Whole.CAN, does)) throw new Error("I don't know how to do that.");
    if (!this.move()) throw new Error('Nothing is being crafted.');
    await Whole.CAN[does](this, given);
  }

  /** Works the rows out for the item in his hand, where a page needs them: Whole plan, and One step where more than one move could be right. */
  async fill() {
    const { job, card, cards, at, picks, rows, solved, finished } = this.move() ?? {};
    if (!job?.walk?.stages || !card || card.waiting || isSingle(card) || finished || solved || (this.look !== 'plan' && !card.mixed) || (isFor(rows, this.move()) && rows.picks === picks)) return;
    const isGone = () => { const now = this.move(); return now?.job !== job || now.cards !== cards || now.picks !== picks; };
    try {
      const stages = await job.walk.stages(at, picks);
      if (!isGone()) this.put({ rows: { stages, job, cards, picks } });
    } catch (e) { if (!isGone()) throw e; } // the plan was closed under it
  }
  #see(look) {
    this.look = look;
    this.put({});
    mkdirSync(dirname(cached(LAST)), { recursive: true });
    writeFileSync(cached(LAST), JSON.stringify({ look }));
  }

  /** The rows a click is on, unless they're of an item he hasn't got any more. */
  #rowsFor(number) { const move = this.move(); return isShut(move, number) || !isFor(move.rows, move) ? undefined : move.rows.stages; }

  /** What ended the row he's on: that `end` of it, or `each` one of the ways to be worse off. What it took isn't known, so Spent is "at least". */
  async #land(end, each, number) {
    const [row] = this.#rowsFor(number) ?? [];
    if (!row) return;
    const to = each === undefined ? row.ends[end] : row.ends[end]?.each?.[each];
    if (!to || (to.each && each === undefined)) throw new Error('Click which one went.');
    const { facts } = this.move().job;
    if (to.kind === BASE) await this.#go({ ...NEW_BASE, clicked: true }, [['white', 1]], facts.startCost / facts.div); else await this.#go(STAGE, likeliest(to.at));
  }
  /** One affix on his item more, or less where it isn't `on`. `is` is its side and text. */
  async #affix(is, on, number) {
    const { job, at, card } = this.move();
    if (isShut(this.move(), number) || !job.walk || card?.waiting) return;
    const found = await job.walk.having(at, is, on);
    if (isShut(this.move(), number) || this.move().job !== job) return;
    if (!found) throw new Error(NEVER);
    await this.#go(STAGE, found);
  }
  async #go(step, at, cost = 0) {
    const move = this.move();
    const paid = move.spent.div + cost;
    this.put({ ...stepOn(move, { ...step, cost, paid }), spent: { div: paid, atLeast: true } });
    await this.turnTo(at, { socketed: step.by !== NEW_BASE.by });
  }
  /** Which of the columns his item is in, where One step has to ask. */
  async #narrow(column, number) {
    const at = this.#rowsFor(number)?.[0].columns[column]?.at;
    if (at?.length) await this.turnTo(at, { socketed: true });
  }
  /** Shows the way on from another end of a later row. It changes nothing about where he is. */
  async #follow(row, stage, number) {
    const its = this.#rowsFor(number)?.[row];
    if (!its?.ends.some((e) => e.kind === LANDS && e.stage === stage)) return;
    this.put({ picks: [...(this.move().picks ?? []).filter(([from]) => from !== its.stage), [its.stage, stage]] });
  }
}
/** Whether there's one thing left to do with that item, the last or another base: both pages show it as a move. */
export const isSingle = (card) => Boolean(card.last || card.over);
/** Whether those rows are for the item in his hand. */
const isFor = (rows, { job, cards }) => Boolean(rows) && rows.job === job && rows.cards === cards;

// ---- On the page
const NTH = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
const RARITY = { normal: 'White', magic: 'Magic', rare: 'Rare' };
const SIDES = ['prefix', 'suffix'];

/** What he's holding in a column, `[rarity, the rest]`. It says what's dead where that's one side of a magic item, and what's open anywhere else. */
export function heldIn({ rarity, closed, isMarked, isSocketed, desecrated, looks, dead }) {
  if (rarity === 'normal') return [RARITY.normal, 'base'];
  if (isMarked) return [RARITY[rarity], "the lord's Mark on"]; // the bone is next, wherever there's room
  const some = (side, open) => looks.every((l) => l[side] === open);
  const [openOn, shutOn] = [true, false].map((open) => SIDES.filter((side) => some(side, open)));
  const isApart = !openOn.length && !shutOn.length; // two looks with nothing in common
  const room = looks.length >= 3 ? '' : isApart ? (looks.some((l) => l.prefix && l.suffix) ? 'both sides open or full' : 'one side open') : shutOn.length === 2 ? 'full' : rarity === 'magic' && shutOn.length === 1 && dead[shutOn[0]] ? `dead ${shutOn[0]}` : openOn.length === 2 ? 'both sides open' : openOn.length ? `open ${openOn[0]}` : `no open ${shutOn[0]}`;
  return [RARITY[rarity], [isSocketed && 'rune in', closed && 'closed mark', desecrated && 'dead desecrated', room].filter(Boolean).join(', ')];
}

/** An end of a row: what it says, how likely, and what it changes. */
function endView(e, i, money) {
  const small = (labels, good, pre = '') => labels.map((label) => ({ text: `${pre}${wordOf(label)}`, good }));
  const says = {
    [LANDS]: () => [...small(e.lands.filter((l) => !e.locks.includes(l)), true), ...e.locks.map((l) => ({ text: wordOf(l), good: true, fractured: true })), ...small(e.loses, false, '−')],
    [LOSES]: () => (e.each.length === 1 && e.each[0].loses.length ? small(e.each[0].loses, false, '−') : [{ text: e.each.length === 1 ? 'Worse off' : 'Lose one', good: false, plain: true }]),
    [DONE]: () => (e.lands.length ? small(e.lands, true) : [{ text: 'Finished', good: true, plain: true }]), [BASE]: () => [{ text: 'New base', good: false, plain: true }],
  }[e.kind]();
  const about = {
    [LANDS]: () => [...e.lands, ...e.locks.map((l) => `${l} is fractured`), ...e.loses.map((l) => `${l} is gone`), ...(e.risks ?? []).map((l) => `${l} may be gone`)], [LOSES]: () => e.each.slice(0, ENDS).map((x) => `${chanceOf(x.chance)}: ${[...x.loses.map((l) => `${l} is gone`), ...x.lands].join(', ')}`),
    [DONE]: () => [...e.lands, 'Then everything you wanted is on it.'], [BASE]: () => ['This one isn\'t worth going on with.'],
  }[e.kind]();
  const change = changeIn(e.change, money.div);
  return {
    end: i, kind: e.kind, stage: e.stage, words: says, chance: chanceOf(e.chance), followed: e.followed, ...(e.followed && e.kind === LANDS && { below: `The rows below go on from this one.${e.picked ? '' : ' Most finished crafts do.'}` }), ...(change && { change }), about: [...about, e.kind === DONE ? '' : `Then ${money.words(e.toGo)} to go.`].filter(Boolean).join('\n'),
    ...(e.each?.length > 1 && { each: e.each.slice(0, ENDS).map((x, k) => ({ each: k, words: [...small(x.loses, false, '−'), ...small(x.lands, true)], chance: chanceOf(x.chance) })) }), ...(e.each?.length === 1 && { only: 0 }),
  };
}

const rounds = (n) => (n > AGAIN ? digits(Math.round(n)) : undefined);
const briefly = (name) => name.replace(/\bOrb of /, ''); // "Perfect Augmentation"
/** A column: what he's holding, its moves, and how long it goes round in itself. `mine` is his own move, where his item is one of these and there's only one right for it. */
function columnView(c, i, { names, plan, money, mine, isMixed }) {
  const [rarity, rest] = heldIn(c);
  const isHere = c.here > 0;
  const moveView = (m) => {
    const { name, plus, note, icons } = moveNamed(m.move, names);
    return { name: briefly(name), plus, icons, tip: [[name, plus].filter(Boolean).join(' '), note, ...countsOn({ move: m.move, keepsOne: m.n.keepsOne }, { plan, money }).map((l) => l.text), m.share < 0.995 ? `${chanceOf(m.share)} of the time here.` : ''].filter(Boolean).join('\n') };
  };
  const main = moveView(c.main);
  const pictureOf = ({ icons }) => (icons[0] === main.icons[0] ? icons.find((x) => !main.icons.includes(x)) : icons[0]); // the omen, where that's what's different. None where the same thing is only used another way
  const byPicture = [...Map.groupBy(c.others.map(moveView), pictureOf)].map(([icon, all]) => ({ icon, name: all[0].name, tip: all.map((m) => m.tip).join('\n') })); // the rest of what goes with one is on hover
  const his = isHere && mine && { name: briefly(mine.name), plus: mine.plus, icons: mine.icons, tip: [[mine.name, mine.plus].filter(Boolean).join(' '), mine.note, ...mine.lines.map((l) => l.text)].filter(Boolean).join('\n') };
  return { column: i, rarity, rest, main: his || main, others: his ? [] : byPicture.filter((m) => m.icon), another: his ? undefined : byPicture.find((m) => !m.icon)?.tip, sure: Boolean(his) || c.certain, here: isHere && !isMixed, could: isHere && isMixed ? chanceOf(c.here).replace('under ', '<') : undefined, likely: c.here, leads: c.leads, ...(c.rounds && { rounds: rounds(c.rounds) ?? '' }) };
}

/** Neighbours that look the same are one: with another omen, or on another kind of item, the orb is still the same. */
const inTurn = (columns) => columns.reduce((all, c) => {
  const last = all.at(-1);
  if (!last || !c.main.icons.length || last.icon !== c.main.icons[0]) return [...all, { icon: c.main.icons[0], loops: c.rounds !== undefined, of: [c] }];
  return [...all.slice(0, -1), { ...last, loops: last.loops || c.rounds !== undefined, of: [...last.of, c] }];
}, []);
/** Where another column says more of the same rarity, one with nothing to tell is all the rest of it. */
const named = (columns) => columns.map((c) => (!c.rest && columns.some((x) => x !== c && x.rarity === c.rarity) ? { ...c, rest: 'anything else' } : c));
/** To a tenth of a div, like the changes beside it. */
const leftIn = (ex, { div, inDiv }) => (ex >= MATTERS * div ? { ...inDiv(ex), n: tenths(ex / div) } : inDiv(ex));

/** What a row is called: which affix it's for, or what else it does. */
function nameOf(row, wanted) {
  const next = row.ends.find((e) => e.followed);
  if (next?.locks?.length && !next.lands.length) return 'Fracture'; // of what's on it already. One that lands fractured is the next affix
  if (row.on.length >= wanted) return 'Finish';
  const nth = (n) => NTH[n - 1] ?? `${n}th`;
  const [from, to] = [row.on.length + 1, row.on.length + Math.max(1, next?.lands?.length ?? 1)];
  return from === wanted ? 'Last affix' : from === to ? `${nth(from)} affix` : `${nth(from)} to ${nth(to)} affix`;
}
/** The ends worth drawing, with which one each is. The rest is said as one share. */
function endsShown(row) {
  const all = row.ends.map((e, k) => ({ e, k }));
  const some = all.filter(({ e }, i) => e.followed || e.chance >= SHOWS || i === 0);
  const extra = Math.max(0, some.length - ENDS);
  const least = some.filter(({ e }) => e.kind === LANDS && !e.followed).slice(-extra || Infinity);
  const shown = extra ? some.filter((x) => !least.includes(x)) : some;
  return { shown, left: 1 - shown.reduce((sum, { e }) => sum + e.chance, 0) };
}

/** The rows for the page, what's on his item already first. `wanted` is how many affixes a finished one has, and `mine` the move he's on (views.mjs), if it's one. */
export function stagesShown({ rows, ...move }, wanted, mine) {
  if (!rows) return undefined;
  const { facts } = move.job;
  const money = { ...moneyIn(facts), div: facts.div };
  const { names, solved: { plan } } = facts;
  const isMixed = Boolean(move.card?.mixed) && rows.stages[0].columns.filter((c) => c.here > 0).length > 1; // with one, that's what he's holding, and only a paste says more
  const [{ on }] = rows.stages;
  const held = new Set(on.map((o) => wordOf(o.name)));
  const loose = [...new Set((move.card.item?.have ?? []).map((h) => wordOf(h.says)))].filter((word) => !held.has(word)); // on it, but not something the plan holds on to by itself
  return {
    fresh: isFor(rows, move), done: on.map((o, i) => ({ name: `${NTH[i]} affix`, word: wordOf(o.name), fractured: o.fractured, tip: `${o.name}${o.fractured ? '\nFractured, so it stays.' : ''}` })),
    rows: rows.stages.map((row, i) => {
      const { shown, left } = endsShown(row);
      const columns = named(row.columns.map((c, k) => columnView(c, k, { names, plan, money, isMixed, mine: i ? undefined : mine })));
      return {
        row: i, number: on.length + i + 1, name: nameOf(row, wanted), after: row.on.map((o) => `${wordOf(o.name)}${o.fractured ? ' (fractured)' : ''}`), toGo: leftIn(row.toGo, money), ends: shown.map(({ e, k }) => endView(e, k, money)), left: left >= SHOWS / 2 ? chanceOf(left) : undefined,
        columns, moves: i ? inTurn(columns) : undefined, ...(i === 0 && loose.length && { loose: loose.join(', ') }), back: row.back && { ...row.back, rounds: rounds(row.back.rounds) ?? '' }, rest: row.rest >= SHOWS / 2,
      };
    }),
  };
}
