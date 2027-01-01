// What he copied, for the page he's on.
export const PASTE = 'Press Ctrl+Alt+C on the item in game, then click here or press Ctrl+V.';

let asking; // what the planner is reading now, if it is
/** What he copied, as `{ text }`. Edge reads it if it lets this window, and otherwise `ask` has the planner read it, once for this click: a second one while it's at it gets the same. `{ error }` says it if neither can. */
export async function copied(ask, from = navigator) {
  try { return { text: await from.clipboard.readText() }; } catch (e) {
    asking ??= ask('copied', { edge: String(e) }).finally(() => { asking = undefined; });
    return asking;
  }
}
/**
 * The same for one click on a paste. `done` counts what he does here. If that moved while this was reading, he's had something else happen since, so it's nothing: Edge's own question can stay
 * open for as long as he leaves it, and what he copied then would land on top of that.
 */
export async function copiedFor(ask, done, from) {
  const mine = done();
  const got = await copied(ask, from);
  return done() === mine ? got : {};
}
