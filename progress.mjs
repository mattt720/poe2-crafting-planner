// How far along an answer is, by the engine's own count of its work. Nothing is worked out for it, and it's rough: a bar that moves, and no promise of when it's done.
const MOST = 99; // percent, for as long as the answer isn't there
const BESIDE = 0.75; // of the wait is for the first part where some of the rest is done beside it

/** Some solves he waits for all of. Call it for each one that's asked for, with its `size` next to the others: it gives back what to call with how far that one is, 0 to 1. `said` hears how far they are together. */
export function together(said) {
  const [sizes, fars] = [[], []];
  const sum = (each) => each.reduce((so, x) => so + x, 0);
  return (size = 1) => {
    const at = sizes.push(size) - 1;
    fars.push(0);
    return (far) => { fars[at] = Math.max(fars[at], far); said(sum(fars.map((x, i) => x * sizes[i])) / sum(sizes)); };
  };
}

/** Passes a part done, 0 to 1, on to `said` in whole percent, and only when there's more of them than before. */
export function percents(said, most = 100) {
  let last = 0;
  return (far) => { const now = Math.min(most, Math.floor(far * 100 + 1e-9)); if (now > last) { last = now; said(now); } };
}

/**
 * An answer in two parts, one after the other: what `first` and then `rest` is asked for, each as in `together`. The first is `share` of it all, and `next` is where the rest
 * begins. Some of the rest may have been under way beside the first, and only counts from there. `said` hears percents, which never go back.
 */
export function inTwo(said, share) {
  let [isNext, isBeside] = [false, false];
  const tell = percents(said, MOST);
  const upTo = () => (isBeside ? Math.max(share, BESIDE) : share);
  const rest = together((far) => { if (isNext) tell(upTo() + (1 - upTo()) * far); });
  return { first: together((far) => { if (!isNext) tell(upTo() * far); }), rest: (size) => { isBeside ||= !isNext; return rest(size); }, next: () => { isNext = true; } };
}

const LONE = 0.15; // of the wait
/** Lesser versions of an item: what each affix costs by itself, and then every version on the way up. */
export const inClimb = (said) => inTwo(said, LONE);

/** Answers made one after another. Each call is for the next one, which gets as far as `till` percent of it all, and gives back what to call with how far that one is. */
export function oneByOne(said) {
  let done = 0;
  return (till = 100) => {
    const from = done;
    done = till;
    return said && ((percent) => said(Math.floor(from + ((till - from) * percent) / 100)));
  };
}

/** One solve in as many runs of the engine as it takes. Each call is for the next run, which is `share` of what's left, and gives the engine what to call as it goes. */
export function inRuns(said, paced) {
  let done = 0;
  return (share) => {
    const from = done;
    done += (1 - done) * share;
    const upTo = done;
    return said && (({ fraction }) => said(from + (upTo - from) * paced(fraction)));
  };
}

// How far the engine says it is, and how much of the time had gone by then: with a plan that's played out after, and with one that isn't. Measured on a ring, boots and
// two jewels on 31 December 2026. Jewels differ so much from each other that theirs is halfway between those two.
const CURVES = {
  played: { jewel: [[0, 0], [0.35, 0.07], [0.65, 0.88], [1, 1]], other: [[0, 0], [0.58, 0.96], [1, 1]] },
  solved: { jewel: [[0, 0], [0.7, 0.45], [0.82, 0.97], [1, 1]], other: [[0, 0], [1, 1]] },
};
/** The engine's count isn't even: a plan that's played out is all but done at 60%, and a jewel's hardly begun at 35%. This goes by the time it took. */
export const pacedFor = ({ isJewel, isPlayed }) => (far) => {
  const curve = CURVES[isPlayed ? 'played' : 'solved'][isJewel ? 'jewel' : 'other'];
  const at = curve.findIndex(([says]) => far <= says);
  if (at < 1) return at < 0 ? 1 : 0;
  const [[from, took], [to, takes]] = [curve[at - 1], curve[at]];
  return took + ((takes - took) * (far - from)) / (to - from);
};

/** How far each thing he waits for is, kept by what stops that one. `said` hears each new percent, with the place on the desk it's for. */
export class Followed {
  #far = new WeakMap();
  #said;
  constructor(said) { this.#said = said; }
  follow(place, stop) { return (percent) => { if (stop.signal.aborted) return; this.#far.set(stop, percent); this.#said(place, percent); }; }
  of(solved) { return solved?.stop && this.#far.get(solved.stop); }
}
