// What Quick, Normal and Full each do with a craft, and solving one for the windows that way.
import { factsFor, guessesOf, planOf, wayOf, weightsAhead } from './craft.mjs';
import { oneByOne, inTwo } from './progress.mjs';
import { inShort, isPlain } from './typed.mjs';

export const SPEEDS = ['quick', 'normal', 'full'];
/** What gets a place before the rest (turns.mjs): the plan he's waiting for, then the guesses about that one and the first version he'd be shown, and then all else. */
export const URGENT = 3;
export const SOON = 2;
const PLAN = 0.5; // of the wait is for the plan, where guesses about it come after
const AHEAD = { quick: 50, normal: 33, full: 25 }; // percent of it is for the cheapest plan, where that has to be made first

/**
 * How each speed costs a craft: Quick only makes the plan, Normal tries the guesses that move a cost the most, and Full all of them however long they take. `kept` gets
 * every plan that can be walked through, and `first` is how soon the plan gets a place, given back for the check. What comes after it is one less urgent.
 * `said` hears how far along it all is, in percent. Where it's only part of what he waits for, `far` has what follows it instead (inTwo in progress.mjs).
 */
export function howFor(speed, { kept, stopped, first = 1, said, far = said ? inTwo(said, speed === 'quick' ? 1 : PLAN) : {} }) {
  const after = { first: first - 1, follow: far.rest };
  const plan = (job, signal) => planOf(job, signal, kept, { first, follow: far.first });
  const way = (one, signal) => wayOf(one, signal, kept, after);
  if (speed === 'quick') return { first, plan, way, stopped, begin: () => undefined, guesses: () => ({}) };
  return { first, plan, way, stopped, begin: (job, signal) => weightsAhead(job, signal, after), guesses: (job, made, signal, weights) => { far.next?.(); return guessesOf(job, made, signal, weights, speed === 'normal', after); } };
}
/** The job at that speed: Quick doesn't say why it does things, and Full has no cut-off. */
export const hurried = (job, speed) => ({ ...job, ...(speed === 'quick' && { reasons: undefined }), ...(speed === 'full' && { patience: Infinity }) });

/**
 * The facts of a craft and its plan to walk through, or the `error` and what it `needs` a price for. The plan is whoever asked's to put on the desk or close, and
 * any other that was made is closed here. `costing` solves it, `log` hears what broke, and the rest is how it waits (howFor).
 */
export async function solvedFor({ target, settings, prices: { base, ...mine }, roomPasted, holding, choices }, signal, { walks = true, feeds, costing, log, ...how }) {
  const made = [];
  let [walk, over] = [undefined, false];
  const kept = (one) => { if (over) one.close(); else made.push(one); };
  try {
    const { prices, posts, past, newer } = await feeds;
    if (signal.aborted) throw new Error('Stopped.');
    const stopped = new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('Stopped.')), { once: true }); });
    const next = oneByOne(how.said);
    const solve = (job, also) => costing(hurried(job, settings.speed), { ...howFor(also ? 'quick' : settings.speed, { ...how, said: next(also && AHEAD[settings.speed]), kept: walks ? kept : undefined, stopped: signal }), ...also }); // `also` is for the plan a time setting goes by
    const facts = await Promise.race([factsFor({ given: { ...target, myPrices: mine }, prices, base, pasted: true, roomPasted, holding, readAs: choices, posts, past, newer, solve, time: settings.time, perHour: settings.perHour }), stopped]);
    walk = facts.solved.plan.walk;
    return { facts, walk };
  } catch (e) {
    if (!isPlain(e)) log(e);
    return isPlain(e) ? { error: inShort(e.message), needs: e.needs } : { error: 'Something broke in the planner, so there is no answer. What broke is in .cache/app.log.' };
  } finally {
    over = true;
    for (const other of made) if (other !== walk) other.close();
  }
}
