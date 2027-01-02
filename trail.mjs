// The steps he's taken with the item in his hand, oldest first, so that he can go back to any of them. A move has its `steps` and which one he's `on`. What
// comes after that he went back from, and it stays until he does something new. Each step has what he did (`by`), and how everything stood when he left it (`was`).
import { digits } from './answer.mjs';
import { unsqueeze } from './packed.mjs';
import { bringsOf, MISS, moneyIn, moveNamed, wordOf } from './views.mjs';

const STANDS = ['card', 'at', 'known', 'rolled', 'swap', 'paste', 'spent', 'turned', 'finished']; // of a move, what a step puts back
const PLANS = ['job', 'list', 'whole']; // and what he went by, where that's still there
const BEGUN = [{ by: 'start' }];
export const PASTED = { by: 'paste' };
export const NEW_BASE = { by: 'base' };
export const STAGE = { by: 'stage' }; // clicked on Whole plan: what landed or went, and not how
const LOOPS = [2, 3]; // moves that take turns, as many as are one step where they go round and land nothing
const SHOWS = 30; // of the steps that landed nothing, the newest. What landed something is always there

const trailOf = ({ steps = BEGUN, on = 0 }) => ({ steps, on });
const partsOf = (move, parts) => Object.fromEntries(parts.map((part) => [part, move[part]]));
/** The steps, with how it stands now on the one he's on. */
function leaving(move) {
  const { steps, on } = trailOf(move);
  const was = partsOf(move, [...STANDS, ...PLANS]);
  return steps.map((s, i) => (i === on ? { ...s, was } : s));
}

/** A step on from where he is, `{ steps, on }`. What he had gone back from goes with it. Before there's a first card there's nothing to come back to. */
export function stepOn(move, step) {
  if (!move.card) return {};
  const { on } = trailOf(move);
  return { steps: [...leaving(move).slice(0, on + 1), step], on: on + 1 };
}
/** The step a click on that result is, with what it `cost` and what he has `paid` by then. `used` is nothing where he didn't count a move he repeats. */
export function clickedOn(card, picked, { used, cost, paid }, { names }, known) {
  const { name, plus, icons } = moveNamed(card.move, names);
  const brings = bringsOf(picked, card, known).map(({ text, word, good, low }) => ({ text, word, good: word === MISS ? undefined : good, ...(low && { low }) })); // a miss can leave him further from done, and is still only a miss
  return { by: 'click', name: [name, plus].filter(Boolean).join(' '), icons: icons.slice(0, 1), used, brings, landed: Boolean(picked.finished || picked.room || [picked.lands, picked.locks, picked.nearer].some((got) => got?.length)), cost, paid };
}

/** A move as it was right after that step, by the plan it went by then (`isIts`) or by the one he's on. */
export function wentTo(move, to, isIts = true) {
  const steps = leaving(move).map((s, i) => (i === to ? { ...s, undone: undefined } : s));
  const { was } = steps[to];
  return { ...move, ...partsOf(was, [...STANDS, ...(isIts ? PLANS : [])]), steps, on: to, cards: move.cards + 1, error: undefined, asks: undefined };
}
/** Which step ahead has the item finished, where he only went back to look: until he does something new, it still is. Not one he took back as a wrong click. */
export const doneAhead = (move) => { const { steps, on } = trailOf(move); const at = steps.findLastIndex((s, i) => i > on && s.was?.finished && !s.undone); return at > on ? at : undefined; };
/** Whether that card is from a planner that told its answers apart by words that aren't on the page any more, or asked for a paste where there are pictures now. */
export const isOldCard = (card) => Boolean(card?.mixed ? !card.looks : card?.results?.some((r) => r.tell !== undefined || r.vague));
/** Whether he can't go anywhere now, or not by a click on card `number`, which may be gone already. */
export const isShut = (move, number) => !move || Boolean(move.turning || move.solved) || move.sold !== undefined || (number ?? move.cards) !== move.cards;
/** Whether he can take his last click back. A paste is the item as it is, so there's no way back past one, or past a plan made since. */
export function canGoBack(move) {
  const { steps, on } = trailOf(move);
  return on > 0 && steps[on - 1].was?.job === move.job && (['click', 'stage'].includes(steps[on].by) || Boolean(steps[on].clicked));
}
/** The move without his last click, and what that added to Spent. */
export function wentBack(move) {
  const { steps, on } = trailOf(move);
  const [{ was: { spent } }, { paid, cost = paid - spent.div }] = [steps[on - 1], steps[on]];
  const typed = move.spent.div !== paid; // he's typed his own since
  const back = wentTo(move, on - 1);
  return { ...back, steps: back.steps.map((s, i) => (i === on ? { ...s, undone: true } : s)), spent: typed ? { div: Math.max(0, move.spent.div - cost), atLeast: move.spent.atLeast } : spent };
}

// ---- Steps by another plan than the one he's on
/** Whether that step goes by a plan that's still open. One that was finished as he pasted it has nothing to close. */
export const isOurs = ({ job, list }, { was }, walks) => Boolean(was?.job) && (!was.job.walk || [job, list].includes(was.job) || walks.has(was.job.walk));
/** The steps where the plan was worked out again: they go by the new one from now on, as far as it has a place for them. */
export const replanned = ({ steps, on }) => ({ on, steps: steps?.map((s) => (s.was ? { ...s, was: { ...s.was, job: undefined } } : s)) });
/** A new plan for the whole craft in place of the one he had, for his steps too. */
export const relisted = ({ steps, list }, now) => ({ list: now, ...(list && { steps: steps?.map((s) => (s.was?.list === list ? { ...s, was: { ...s.was, list: now } } : s)) }) });
/** The plans of his steps that stay open: of all he can go on to again, and the newest from before the one he's on, so that a paste by mistake can be undone. The newest is last. */
export function plansBeside(move) {
  const { steps, on } = trailOf(move ?? {});
  const before = steps.slice(0, on).findLast(({ was }) => was?.job && was.job !== move.job);
  return [...new Set([before, ...steps.slice(on + 1)].flatMap((s) => [s?.was?.list, s?.was?.job]))].filter(Boolean);
}
/** Where a step's item is on another plan than its own: a clean base is in every one, and one he pasted is where a plan made for it starts. */
export const placeOf = ({ at, card }) => at ?? (card.item.rarity === 'normal' ? [['white', 1]] : undefined);
/**
 * Whether this plan has a place for the items of the steps whose own plan is no longer there: gives what marks those steps with it (`gone` if not). Nothing where
 * that's known of all of them. They're kept with this plan, so each is only asked once.
 */
export async function fittedTo(move, walks) {
  const { job } = move;
  const { steps, on } = trailOf(move);
  const [asked, fits] = [new Map(), new Map()];
  for (const s of steps.filter((one, i) => i !== on && one.was && one.tried !== job && !isOurs(move, one, walks))) {
    const { at, card } = s.was;
    const key = JSON.stringify([at, card.item]);
    if (!asked.has(key)) asked.set(key, Boolean(card.waiting || await job.walk?.fits(placeOf(s.was), card.item)));
    fits.set(s.was, asked.get(key));
  }
  return fits.size ? (s) => (fits.has(s.was) ? { ...s, tried: job, gone: !fits.get(s.was) } : s) : undefined;
}

// ---- On disk
/** What tells one plan of a craft from the next. */
export const markOf = (plan) => plan && JSON.stringify([plan.facts.total, plan.facts.eighty, plan.facts.startCost, plan.job.holding?.length]);
/** What's kept of them with a saved craft: the marks of the plans each goes by, instead of the plans. */
export const plainSteps = ({ steps, on, job }) => ({ on, steps: steps?.map(({ tried, gone, was, ...s }) => ({ ...s, ...(tried === job && { gone }), ...(was && { was: { ...was, job: markOf(was.job), list: markOf(was.list) } }) })) });
/**
 * And back again, by the plans that are still there: the `job` he's on, the `list` of the whole craft and any `others`. A craft kept before there were steps has the clicks
 * he could take back (`past`), each as it stood before the click.
 */
export function stepsAgain({ past, ...now }, { job, list, others = [] }) {
  if (past?.length && !now.steps) {
    const { names } = job.facts;
    const clicks = past.map(({ paid, card }) => { const { name, plus, icons } = moveNamed(card.move ?? '', names); return { by: 'click', name: [name, plus].filter(Boolean).join(' '), icons: icons.slice(0, 1), used: 1, paid }; });
    return { ...now, on: past.length, steps: [...BEGUN, ...clicks].map((s, i) => (past[i] ? { ...s, was: { finished: false, ...past[i], job, list, whole: now.whole } } : s)) };
  }
  const plans = new Map([...others, list, job].filter(Boolean).map((p) => [markOf(p), p]));
  const by = (was) => {
    const its = plans.get(was.list) ?? (was.whole && now.whole ? list : undefined);
    return { ...was, list: its, job: was.whole && !its ? undefined : plans.get(was.job) };
  };
  return { ...now, steps: now.steps?.map((s) => (s.was ? { ...s, ...(s.gone !== undefined && { tried: job }), was: by(s.was) } : s)) };
}
/** The steps of the craft he goes on with from Continue, by what's kept of where he was, and the new `step`. Their plans are gone. */
export function stepsFrom(kept, step, log) {
  if (!kept) return {};
  try {
    const { past, ...now } = unsqueeze(kept);
    return stepOn({ ...now, steps: now.steps?.map((s) => (s.was ? { ...s, was: { ...s.was, job: undefined, list: undefined } } : s)) }, step);
  } catch (e) { log(e); return {}; } // half a file, say
}

// ---- On the page
const wantedOn = (item) => new Set((item?.have ?? []).map((m) => m.says));

/** What a step brought, for one that nothing says it of: a paste, or a click from before that was kept. */
function changedFrom(before, item) {
  const [had, has] = [wantedOn(before), wantedOn(item)];
  const plain = (text) => text.replace(/ \(T\d+\+?\)/g, '');
  const [got, lost] = [[...has].filter((m) => !had.has(m)), [...had].filter((m) => !has.has(m))];
  const isLocked = (from, m) => Boolean(from?.have.some((h) => h.says === m && h.fractured));
  const locked = [...has].filter((m) => had.has(m) && isLocked(item, m) && !isLocked(before, m));
  return { landed: got.length + locked.length > 0, brings: [...got.map((m) => ({ text: plain(m), word: wordOf(m), good: true })), ...locked.map((m) => ({ text: `${plain(m)} is locked in`, word: wordOf(m), good: true })), ...lost.map((m) => ({ text: `−${plain(m)}`, word: `−${wordOf(m)}`, good: false }))] };
}
function named(s, before, after) {
  const isWhite = after?.card?.item.rarity === 'normal';
  const { landed, brings } = s.brings ? s : changedFrom(before?.card?.item, after?.card?.item);
  if (s.by === 'click') return { name: s.name, icons: s.icons, landed, brings, used: s.used };
  if (s.by === 'stage') return { name: 'Clicked on Whole plan', icons: [], landed, brings, used: 1 };
  const isBase = s.by === 'base' || (isWhite && !after.known); // one he pasted that's worth no more than a new base is still the one he pasted
  const [name, rest] = isBase ? [s.by === 'start' ? 'Your first base' : 'New base', 'Base'] : [s.by === 'start' ? 'The item you started from' : 'Pasted', 'Pasted'];
  return { name, icons: [isBase ? 'base' : 'paste'], landed: !isWhite && landed, brings: isWhite ? [] : brings, rest, used: 1 };
}
/** In a few letters: the first it brought and the first it took, or else how often it was done. */
function wordsFor({ brings, rest = MISS }, count, isMore) {
  const isLow = !brings.every((b) => b.low); // a roll that's too low is only worth a word where it's all there is
  const [got, lost] = [true, false].map((good) => brings.filter((b) => b.word && !(isLow && b.low) && Boolean(b.good !== false) === good));
  if (got.some((b) => b.good) || lost.length) return [[got, true], [lost, false]].flatMap(([these, good]) => (these.length ? [{ text: `${these[0].word}${these.length > 1 ? ` +${these.length - 1}` : ''}`, good }] : []));
  return [{ text: count > 1 ? `×${digits(count)}${isMore ? '+' : ''}` : got[0]?.word ?? rest }];
}
const NOW = "You're here.";
const BACK = 'Click to go back to right after this.';
const ON = 'You went back from here. Click to come back to it. It goes once you do something else.';
const GONE = "This one's own plan isn't there any more, and the one you're on never meets this item. So you can't go back to it.";
const SOLD = "It's sold, so there's no going back.";
const BUSY = 'Your item is being planned. Press Stop to go back instead.';

/** The same two or three moves over and over, with nothing to show for any of them, as one: `{ all, parts, turns }`, where `parts` are the moves and `all` every step. */
function inTurns(groups, isMiss, kindOf) {
  const kinds = groups.map(([s]) => (isMiss(s) ? kindOf(s) : undefined));
  const turnsAt = (i, size) => { let n = 1; while (kinds.slice(i, i + size).every((k, j) => k && k === kinds[i + n * size + j])) n++; return n; };
  const found = [];
  for (let i = 0; i < groups.length;) {
    const [size, turns] = LOOPS.map((n) => [n, turnsAt(i, n)]).find(([, n]) => n > 1) ?? [1, 1];
    found.push({ all: groups.slice(i, i + size * turns).flat(), parts: groups.slice(i, i + size).map(([s]) => s), turns });
    i += size * turns;
  }
  return found;
}
/**
 * The steps for the page, `{ to, name, icons, words, landed, now, ahead, shut, tip }`: `to` is which one a click goes to, and `shut` one that can't be clicked. The same move over
 * and over with nothing gained is one, and so are two or three that take turns. Of what landed nothing only the newest are there, and `more` says how many others were in between.
 */
export function trailView(move) {
  const { steps, on } = trailOf(move);
  const { inDiv } = moneyIn(move.job.facts);
  const all = steps.map((s, i) => ({ ...named(s, steps[i - 1]?.was, i === on ? move : s.was), to: i, gone: s.gone, was: i === on ? move : s.was }));
  const isMiss = (s) => !s.landed && !s.brings.some((b) => b.good === false);
  const kindOf = (s) => JSON.stringify([s.name, s.to > on, s.brings.map((b) => b.word)]);
  const groups = [];
  for (const s of all) { const last = groups.at(-1); if (last && isMiss(s) && isMiss(last[0]) && kindOf(s) === kindOf(last[0])) last.push(s); else groups.push([s]); }
  const lines = inTurns(groups, isMiss, kindOf);
  const others = lines.filter(({ all: [first], all: its }) => !first.landed && !its.some((s) => s.to === on || s.to === 0));
  const old = new Set(others.slice(0, -SHOWS));
  const left = new Set(lines.filter((l, i) => old.has(l) && (old.has(lines[i - 1]) || old.has(lines[i + 1])))); // one by itself takes no more room than saying it's left out
  return lines.flatMap((line, i) => {
    if (left.has(line)) return left.has(lines[i - 1]) ? [] : [{ more: lines.slice(i, lines.findIndex((x, j) => j > i && !left.has(x))).flatMap((l) => l.all).length }];
    const { all: its, parts, turns } = line;
    const last = its.at(-1);
    const name = parts.map((s) => s.name).join(', then ');
    const count = turns > 1 ? turns : its.reduce((sum, s) => sum + (s.used ?? 1), 0);
    const isMore = turns === 1 && its.some((s) => s.used === undefined);
    const isNow = last.to === on;
    const why = isNow ? NOW : last.gone ? GONE : move.sold !== undefined ? SOLD : move.solved?.stop ? BUSY : undefined;
    const { n, unit } = inDiv((last.was?.spent?.div ?? 0) * move.job.facts.div);
    const tip = [`${name}${count > 1 ? `, ${digits(count)}${isMore ? ' or more' : ''} times` : ''}`, ...last.brings.map((b) => b.text), `Spent by then: ${n} ${unit}`, why ?? (last.to > on ? ON : BACK)];
    return [{ to: last.to, name, icons: parts.flatMap((s) => s.icons), words: wordsFor(last, count, isMore), landed: last.landed, now: isNow, ahead: last.to > on, shut: Boolean(why), tip: tip.join('\n') }];
  });
}
