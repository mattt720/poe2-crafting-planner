// Starts the newest planner in versions/, or the one before it where that doesn't start. What he double-clicks and his icon both run this.
// An update puts a whole new folder in there and never touches this file, so whatever is wrong with a version, this still works. That's why it loads nothing
// but Node's own, and decides nothing else: getting a newer one is up to the planner that runs (update.mjs). To change this one, he needs a new zip.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = (...path) => join(import.meta.dirname, ...path);
const VERSIONS = here('versions');
const LOG = here('.cache', 'app.log');
const AGAIN = 75; // what a planner ends with once there's a newer one beside it
const CUT_OFF = [0xC000013A, 0x40010004]; // he closed its black window, or Windows is shutting down: that says nothing about the version
const LEFT = 24 * 3_600_000; // ms one that didn't start is left alone, in case that was the PC being busy

const failed = (n) => join(VERSIONS, `${n}.failed`);
const isLeft = (n) => { try { return Date.now() - statSync(failed(n)).mtimeMs < LEFT; } catch { return false; } };
const numbers = () => readdirSync(VERSIONS).filter((name) => /^\d+$/.test(name)).map(Number).sort((a, b) => b - a);

/** What he can do without, like a line in the log: a full disk or a file something has open is no reason not to start. */
const quietly = (what) => { try { what(); } catch { /* as above */ } };

/** His crafts, settings and prices stay in this folder, whichever version runs. */
const env = {
  ...process.env, POE2_CRAFTER_START: import.meta.filename, POE2_CRAFTER_VERSIONS: VERSIONS, POE2_CRAFTER_CACHE: here('.cache'), POE2_CRAFTER_SAVED: here('saved'),
  ...(process.env.APPDATA && { POE2_CRAFTER_COPY: join(process.env.APPDATA, 'PoE2 crafting planner', 'saved') }),
};
/** Runs a version until its window is open, and gives back what it ended with. What it says of a fault goes in the log too, so that a report has it. */
function run(n, args) {
  const { status, stderr } = spawnSync(process.execPath, [join(VERSIONS, `${n}`, 'app.mjs'), ...args], { stdio: ['inherit', 'inherit', 'pipe'], env, encoding: 'utf8' });
  if (stderr) process.stderr.write(stderr);
  if (status !== 0 && status !== AGAIN) quietly(() => appendFileSync(LOG, `${new Date().toISOString()} Version ${n} ended with ${status}. ${stderr ?? ''}\n`));
  return status;
}

/** `isNew` where the newest one was only just put there. */
function start(isNew) {
  const all = numbers();
  const good = all.filter((n) => !isLeft(n));
  const tried = [];
  for (const n of good.length ? good : all) {
    const how = !isNew ? [] : tried.length ? ['--before'] : ['--new'];
    const code = run(n, how);
    if (code === 0) return 0;
    if (code === AGAIN && !isNew) return start(true);
    if (code === null || CUT_OFF.includes(code)) return 1;
    quietly(() => writeFileSync(failed(n), '')); // before the next one starts, because that one says so in its window
    tried.push(n);
  }
  for (const n of tried) quietly(() => rmSync(failed(n), { force: true })); // none of them starts, so it's not the version
  return 1;
}

/** Whether this folder can be written in. Without that nothing works, and no version could say so. */
function canWrite() {
  const mine = join(VERSIONS, `try-${process.pid}.txt`); // another start can be doing the same
  try { mkdirSync(here('.cache'), { recursive: true }); writeFileSync(mine, ''); quietly(() => rmSync(mine, { force: true })); return true; } catch (e) {
    console.error(`The planner can't write in its own folder, and it has to. Move the whole folder somewhere else, like Documents, and try again.\n${e.message}`);
    return false;
  }
}

const args = process.argv.slice(2);
process.exitCode = !canWrite() ? 1 : args.length ? (numbers().some((n) => run(n, args) === 0) ? 0 : 1) : start(false);
