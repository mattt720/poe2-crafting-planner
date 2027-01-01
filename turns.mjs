// How many solves run side by side: as many as there are memory and cores for, and two at most while the game runs. The rest wait their turn.
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

const EACH = 4 * 2 ** 30; // bytes. About the most I've seen one solve take: 4.3 GB for an amulet with six wanted modifiers. A small craft takes 0.1 GB

/** How many solves fit in this much memory and on this many cores. Always one, because there has to be an answer. */
export const placesIn = (memory, cores) => Math.max(1, Math.min(cores, Math.floor(memory / EACH)));

/**
 * A queue for `places` solves at a time: a number, or a function that's asked again before each one starts. It calls `start(free)` once there's a place, and `free` gives the place back. A higher `first` goes
 * ahead of the lower ones that wait, and behind its own kind. One that has waited `patience` ms is left out: `leftOut` is called instead. Once `signal` aborts, one that's
 * waiting never starts. `again` has it look once more, for when there may be more places than there were.
 */
export function turnsFor(places) {
  const queue = [];
  let running = 0;
  const room = typeof places === 'function' ? places : () => places;
  const next = () => {
    while (queue.length && (running === 0 || running < room())) {
      const { start, timer } = queue.shift();
      clearTimeout(timer);
      running += 1;
      start(() => { running -= 1; next(); });
    }
  };
  const turn = ({ start, leftOut, first = 0, patience = Infinity, signal }) => {
    if (signal?.aborted) return;
    const waiting = { start, first: Number(first) };
    const leave = () => { const at = queue.indexOf(waiting); if (at >= 0) queue.splice(at, 1); clearTimeout(waiting.timer); return at >= 0; };
    if (patience < Infinity) waiting.timer = setTimeout(() => leave() && leftOut(), patience);
    signal?.addEventListener('abort', leave);
    queue.splice(queue.findLastIndex((w) => w.first >= waiting.first) + 1, 0, waiting);
    next();
  };
  return Object.assign(turn, { again: next });
}

// ---- While he plays
const WHILE_PLAYING = 2; // solves at once, so that the game keeps most of the cores
const ASKED_EVERY = 15_000; // ms
const GAME = 'PathOfExile'; // how its program's name starts, whichever shop it's from
const TASKS = join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tasklist.exe');

/** Whether one of the names in Windows' list of what's running is the game's. */
export const hasGame = (list) => list.split('\n').some((line) => line.replace('"', '').startsWith(GAME));
/** Whether the game runs, by that name and nothing else about it. */
const gameRuns = () => new Promise((resolve, reject) => {
  if (process.platform !== 'win32') { resolve(false); return; }
  execFile(TASKS, ['/FI', `IMAGENAME eq ${GAME}*`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: ASKED_EVERY }, (e, list) => (e ? reject(e) : resolve(hasGame(list))));
});
/**
 * Whether he's playing, by what `ask` last said. It's asked again when that's `ASKED_EVERY` old, and nobody waits for it: until it's back that's `unsure`, and `heard` is called then.
 * If it can't be asked he isn't, and everything is as it was before the game counted.
 */
export function playingBy(ask, heard, clock = Date.now) {
  let [is, at, unsure] = [false, -Infinity, false];
  return () => {
    if (!unsure && clock() - at >= ASKED_EVERY) {
      unsure = true;
      ask().catch(() => false).then((yes) => { [is, at, unsure] = [yes, clock(), false]; heard(); });
    }
    return { is, unsure };
  };
}
const playing = playingBy(gameRuns, () => inTurn.again());

// ---- The queue
const PLENTY = 6; // places: a big plan takes two, and what-ifs beside those don't slow it down

/** How many places there are: as many as there's `room` for, and two at most while he's `playing`, or may be. */
export const placesWhile = (playing, room) => { const { is, unsure } = playing(); return is || unsure ? Math.min(WHILE_PLAYING, room()) : room(); };
/** Whether that leaves some to spare beside a big plan. */
export const spareWhile = (playing, room) => !playing().is && room() >= PLENTY;

const placesNow = () => placesIn(process.availableMemory(), availableParallelism()); // what a running one has already taken counts against the next one twice, which is the safe way round
/** The one queue every solve goes through. Before each one starts it measures the free memory and asks after the game, because he may have opened it since the last. */
export const inTurn = turnsFor(() => placesWhile(playing, placesNow));
/** Whether there's room to try what-ifs while the plan is still being worked out. */
export const roomToSpare = () => spareWhile(playing, placesNow);
