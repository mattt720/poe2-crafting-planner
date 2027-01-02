// The whole plan while he crafts: which of the two pages he's on, the list of each stage from the item in his hand on, and what a click there does. The stages come from stages.mjs,
// the lines from the walk (lines.mjs). After a click nobody knows what else is on it, so his item is everything it could be, each as likely as the plan has it.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { doesOf } from './does.mjs';
import { lineOf, PASTE } from './lines.mjs';
import { cached } from './prices.mjs';
import { DONE, likeliest } from './stages.mjs';
import { isShut, NEW_BASE, STAGE, stepOn } from './trail.mjs';
import { oneOf } from './typed.mjs';
import { chanceOf, countsOn, moneyIn, moveNamed, SHOWS as MATTERS, tenths, tooLow, whyOf, wordOf } from './views.mjs';

const LOOKS = ['plan', 'step'];
const LAST = 'look.json'; // which one he used last, for the next time he opens the windows
const NEVER = 'The plan never has an item like that. Paste yours instead.';
const HARDLY = 0.005; // a line that's less likely than this to be his isn't asked about
const MUCH = 0.05; // what going by eye adds is said above the list from here on

/** Which page he used last. The first time it's the whole plan. */
function lastLook() { try { return oneOf(JSON.parse(readFileSync(cached(LAST), 'utf8')).look, LOOKS, 'page'); } catch { return LOOKS[0]; } }

export class Whole {
  look = lastLook();
  /** `move` gives where he is, `put` changes part of that, `turnTo` puts another item in his hand, and `list` works out the lines of a plan that has none. */
  constructor({ move, put, turnTo, list }) { Object.assign(this, { move, put, turnTo, list }); }

  static CAN = {
    look: (whole, { look }) => whole.#see(oneOf(look, LOOKS, 'page')),
    affix: (whole, { is, on, card }) => whole.#affix(String(is), Boolean(on), card),
    line: (whole, { line, card }) => whole.#line(line, card),
    list: (whole) => whole.list(whole.move().job),
  };
  async do({ does, ...given }) {
    if (!Object.hasOwn(Whole.CAN, does)) throw new Error("I don't know how to do that.");
    if (!this.move()) throw new Error('Nothing is being crafted.');
    await Whole.CAN[does](this, given);
  }

  /** Works the stages out for the item in his hand, if he's on the page that shows them. */
  async fill() {
    const { job, card, cards, at, rows, solved, finished } = this.move() ?? {};
    if (!job?.walk?.stages || !card || card.waiting || isSingle(card) || finished || solved || this.look !== 'plan' || isFor(rows, this.move())) return;
    const isGone = () => { const now = this.move(); return now?.job !== job || now.cards !== cards; };
    try {
      const found = await job.walk.stages(at);
      if (!isGone() && found) this.put({ rows: { ...found, job, cards } });
    } catch (e) { if (!isGone()) throw e; } // the plan was closed under it
  }
  #see(look) {
    this.look = look;
    this.put({});
    mkdirSync(dirname(cached(LAST)), { recursive: true });
    writeFileSync(cached(LAST), JSON.stringify({ look }));
  }

  /** One affix on his item more, or less where it isn't `on`. `is` is its side and text. */
  async #affix(is, on, number) {
    const { job, at, card } = this.move();
    if (isShut(this.move(), number) || !job.walk || card?.waiting) return;
    await this.#become(() => job.walk.having(at, is, on), number);
  }
  /** His item looks like that line now: the ones it could be that do, or else any the plan has in that stage. Or he has started another one, where that's what the line says. */
  async #line(at, number) {
    const move = this.move();
    if (isShut(move, number) || !isFor(move.rows, move)) return;
    const { job, rows: { stages: [{ stage }], mine } } = move;
    const list = listOf(job, stage);
    if (!list.lines[at] || list.lines[at].move === PASTE) return;
    if (isRestart(list.lines[at].move)) { const { startCost, div } = job.facts; await this.#go({ ...NEW_BASE, clicked: true }, [['white', 1]], startCost / div); return; }
    const his = mine.filter(({ seen }) => lineOf(list, seen) === at).map(({ key, share }) => [key, share]);
    if (his.length) await this.turnTo(likeliest(his), { socketed: true, runeIn: move.card.item.socketed }); else await this.#become(() => job.walk.like(stage, list, at), number);
  }
  /** Puts what that finds in his hand, as a step. What it took isn't known, so Spent is "at least". */
  async #become(finding, number) {
    const { job } = this.move();
    const found = await finding();
    if (isShut(this.move(), number) || this.move().job !== job) return;
    if (!found) throw new Error(NEVER);
    await this.#go(STAGE, found);
  }
  async #go(step, at, cost = 0) {
    const move = this.move();
    const paid = move.spent.div + cost;
    this.put({ ...stepOn(move, { ...step, cost, paid }), spent: { div: paid, atLeast: true } });
    await this.turnTo(at, { socketed: step.by !== NEW_BASE.by, runeIn: step.by !== NEW_BASE.by && move.card.item.socketed });
  }
}
/** Whether there's one thing left to do with that item, the last or another base: both pages show it as a move. */
export const isSingle = (card) => Boolean(card.last || card.over);
/** Whether those stages are for the item in his hand. */
const isFor = (rows, { job, cards }) => Boolean(rows) && rows.job === job && rows.cards === cards;
const isRestart = (move) => /^Start over/.test(move);
const listOf = (job, stage) => job.walk?.lists?.stages[stage] ?? { lines: [] };

// ---- On the page
const ANNUL = 'Orb of Annulment';
const RARITY = { normal: 'White', magic: 'Magic', rare: 'Rare' };

/** Which sides have room, in words. */
function roomIn({ rarity, room, prefix, suffix }) {
  const [p, s] = [room === false ? false : prefix ?? (room && suffix === false ? true : undefined), room === false ? false : suffix ?? (room && prefix === false ? true : undefined)];
  const full = (side) => `${side}${rarity === 'magic' ? '' : 'es'} full`;
  if (p === undefined && s === undefined) return room ? 'a side has room' : undefined;
  if (p === s) return p ? 'both sides have room' : 'both sides full';
  if (p !== undefined && s !== undefined) return `only a ${p ? 'prefix' : 'suffix'} is empty`;
  const [side, is] = p === undefined ? ['suffix', s] : ['prefix', p];
  return is ? `a ${side} is empty` : full(side);
}
/** What else a line can say, what's on it first. */
const SAID = {
  on: (names) => `with ${names.map(wordOf).join(' and ')}`, low: (which) => (which === true ? "a wanted affix that's too low" : tooLow(which)), green: (side) => `a green ${side === true ? 'affix' : side} you don't want`,
  rune: (is) => (is ? 'the rune in' : 'the rune not in yet'), locked: (is) => (is ? 'a dead fracture' : 'no dead fracture'), closed: (is) => (is ? 'a closed mark' : 'no closed mark'), mark: () => "the lord's Mark on", flux: (is) => (is ? 'a resistance a Flux can turn' : 'no resistance a Flux can turn'),
};
/** Whether a line for that is passed over by everything a line for `other` is for. */
const isUnder = (says, other) => Object.entries(other).every(([what, value]) => String(says[what]) === String(value));
/**
 * What an item on a line looks like, `[what's in bold, the rest]`. One that has nothing to tell it from the lines `above` is all the rest of its rarity, or, where one of those is for it too, for when
 * the game refuses that one's move.
 */
export function looksLike(says, above = []) {
  const said = (isOn) => Object.keys(SAID).filter((what) => says[what] !== undefined && Boolean(says[what]) === isOn).map((what) => SAID[what](says[what]));
  const rest = [...said(true), says.rarity !== 'normal' && roomIn(says), ...said(false)].filter(Boolean);
  const refused = above.findLast((l) => isUnder(says, l.says));
  if (refused) rest.push(says.rarity === 'magic' && refused.move === ANNUL ? 'with no affix on it' : `if ${moveNamed(refused.move, []).name} is refused`);
  return [RARITY[says.rarity] ?? 'Magic or rare', rest.length ? rest.join(', ') : above.some((l) => l.says.rarity === says.rarity) ? 'anything else' : ''];
}
/** All of what an item looks like, where no line says it. */
const allOf = ({ rarity, rune, closed, mark, green, locked, low, prefix, suffix }) => ({ rarity, prefix, suffix, ...(rune && { rune }), ...(closed && { closed }), ...(mark && { mark }), ...(green && { green }), ...(locked && { locked }), ...(low.length && { low: low[0] }) });

/** A line: what the item looks like, the move, what that does and why. */
function lineView(line, at, lines, { names }) {
  const looks = looksLike(line.says, lines.slice(0, at));
  if (line.move === PASTE) return { line: at, looks, paste: true };
  const move = line.bone ? `${line.move}, then a ${line.bone}` : line.move;
  const { name, plus, icons } = moveNamed(move, names);
  const open = { prefix: line.says.room === false ? false : line.says.prefix, suffix: line.says.room === false ? false : line.says.suffix };
  const does = isRestart(move) ? "This one isn't worth going on with" : [doesOf(move, { open }), /^Socket /.test(move) && 'Socket it now'].filter(Boolean).join('. ');
  return { line: at, looks, name, plus, icons, does, why: whyOf(line, names), isNew: isRestart(move), tip: [[name, plus].filter(Boolean).join(' '), does].filter(Boolean).join('\n') };
}
/** His own line: the exact move for it, and why as far as that's known. */
const ownView = (mine, why) => ({ name: mine.name, plus: mine.plus, icons: mine.icons, does: [mine.does, mine.how].filter(Boolean).join('. '), why, tip: [...new Set([[mine.name, mine.plus].filter(Boolean).join(' '), mine.does, mine.how, ...mine.lines.map((l) => l.text)])].filter(Boolean).join('\n') });

/** The list of the stage he's on. `own` is the move for his item (views.mjs) and `why`, where it's known to be one. */
function listHere({ lines, past, rest }, { mine, looks }, { own, why = [] }, { names }) {
  const met = new Set(looks.map((seen) => lineOf({ lines, past }, seen))); // the rest are only for items he has to paste
  const views = lines.map((l, k) => ({ ...lineView(l, k, lines, { names }), ...(!isRestart(l.move) && !met.has(k) && { unmet: true }) }));
  const shares = Map.groupBy(mine, ({ seen }) => (seen.mark ? -1 : lineOf({ lines, past }, seen))); // the lines aren't for one with the Mark on: that's always a bone
  const could = [...shares].map(([k, all]) => [k, all.reduce((sum, { share }) => sum + share, 0)]).filter(([, share]) => share >= HARDLY).sort((a, b) => b[1] - a[1]);
  const isSure = Boolean(own) || (could.length === 1 && could[0][0] >= 0);
  const [[his]] = could;
  const edged = isSure ? [] : could.map(([k]) => k);
  const whyOn = (v) => (why.length || v.name !== own.name || v.plus !== own.plus ? why : v.why);
  const all = views.map((v) => ({ ...v, ...(isSure && v.line === his && { lit: true, ...(own && { ...ownView(own, whyOn(v)), paste: false }) }), could: edged.includes(v.line) }));
  const unlisted = isSure && his < 0 && { looks: looksLike(allOf(mine.reduce((a, b) => (b.share > a.share ? b : a)).seen)), ...ownView(own, why), lit: true };
  return { lines: unlisted ? [unlisted, ...all] : all, which: edged.length > 1 ? 'line' : edged.length ? 'look' : undefined, rest: rest || edged.includes(-1), restCould: edged.includes(-1) };
}

/** What a stage is for: what can land next, the likeliest first. */
function titleOf({ ends, on }) {
  const ways = ends.map(({ lands, locks }) => (lands.length ? lands : locks).map(wordOf));
  if (ends[0] && !ends[0].lands.length && ends[0].locks.length) return { does: 'Fracture', ways: [ways[0]] };
  const alone = ways.filter((words) => words.length === 1).flat();
  const isSaid = (words) => words.length === 1 || (words.length > 0 && !words.some((w) => alone.includes(w))); // one that will do by itself needs no "and that too"
  const named = [...new Map(ways.filter(isSaid).map((words) => [words.join(), words])).values()];
  return named.length ? { does: 'Get', ways: named.slice(0, WAYS), more: Math.max(0, named.length - WAYS) } : { does: 'Finish', ways: [], on };
}
const WAYS = 3;
/** To a tenth of a div. */
const leftIn = (ex, { div, inDiv }) => (ex >= MATTERS * div ? { ...inDiv(ex), n: tenths(ex / div) } : inDiv(ex));
/** What going by the lines alone costs, where that's known. */
function byEye(lists) {
  if (lists?.more === undefined) return undefined;
  const copies = Math.round(lists.copies);
  return { much: lists.more >= MUCH, text: `${lists.more < 0.001 ? 'Going by your own eyes costs next to nothing more' : `Going by your own eyes costs about ${chanceOf(lists.more)} more`} on average${copies ? `, with ${copies === 1 ? 'one item that needs' : `${copies} items that need`} a closer look` : ''}.` };
}

/** The stages for the page. What's on his item already comes first. `own` is the move for it (views.mjs), if it's one. */
export function stagesShown({ rows, ...move }, own) {
  if (!rows?.stages.length) return undefined;
  const { facts, walk } = move.job;
  const { names } = facts;
  const money = { ...moneyIn(facts), div: facts.div };
  const [{ on }] = rows.stages;
  const held = new Set(on.map((o) => wordOf(o.name)));
  const { card } = move;
  const isFirst = Boolean(card.first); // a rune goes in the base before the move there's a line for
  const his = isFirst ? { ...moveNamed(card.results[0].next, names), does: doesOf(card.results[0].next, { open: card.item.open }), lines: [] } : own;
  const loose = [...new Set((card.item?.have ?? []).map((h) => wordOf(h.says)))].filter((word) => !held.has(word)); // on it, but not something the plan holds on to by itself
  const isLess = (i) => rows.stages.slice(0, i).every((before) => before.toGo > rows.stages[i].toGo); // the items that get there can be worse ones than most, and a number that goes up would look like a step back
  return {
    fresh: isFor(rows, move), done: on.map((o) => ({ word: wordOf(o.name), fractured: o.fractured, tip: `${o.name}${o.fractured ? '\nFractured, so it stays.' : ''}` })),
    listing: !walk?.lists && (walk?.listed ? 'now' : 'asks'), eye: byEye(walk?.lists), loose: loose.join(', ') || undefined, ...(isFirst && { first: { name: own.name, icons: own.icons } }),
    rows: rows.stages.map((row, i) => {
      const known = listOf(move.job, row.stage);
      const its = { ...known, rest: known.rest || (Boolean(walk?.lists) && !known.lines.length) };
      const list = i ? { lines: its.lines.map((l, k) => lineView(l, k, its.lines, { names })), rest: its.rest } : listHere(its, rows, { own: his, why: isFirst || !own ? [] : whyOf(card, names) }, { names });
      return { row: i, number: (on.length ? 2 : 1) + i, title: titleOf(row), on: row.on.map((o) => `${wordOf(o.name)}${o.fractured ? ' (fractured)' : ''}`), toGo: isLess(i) ? leftIn(row.toGo, money) : undefined, ...list, icons: [...new Set(list.lines.flatMap((l) => l.icons?.[0] ?? []))] };
    }),
  };
}
