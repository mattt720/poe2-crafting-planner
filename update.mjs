// A newer planner on GitHub: whether there is one, and getting it before the windows open. Nothing here loads any of the planner, so that a version that
// doesn't start can still get the one that does.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { promisify } from 'node:util';

// ---- Whose planner this is: the owner's own, from his private GitHub, or a copy for someone else, from a public one (crafting/friend-copy.md)
const here = (file) => join(import.meta.dirname, file);
/** A copy has copy.json, from pack.mjs. It never reads poe2fun.com either, also once someone puts it in a git of their own, so a folder that isn't from git is one whatever became of that file. */
function read() {
  if (!existsSync(here('copy.json')) && existsSync(here('.git'))) return undefined;
  try { return JSON.parse(readFileSync(here('copy.json'), 'utf8')); } catch { return { made: 'an unknown day', commit: 'an unknown version' }; }
}
/** What this copy is, or nothing in the owner's own planner: its number `n`, the day it was `made`, the `commit` it's from, where newer ones come `from`, the `node` it needs, and the `print` of its files. */
export const COPY = read();
/** What comes of something newer than the planner, in a copy. */
export const NEWER = COPY && (process.env.POE2_CRAFTER_VERSIONS ? 'The planner gets a newer version by itself once there is one.' : 'Get the newest planner from where you got this one.');
/** What the windows say, for whoever has this planner. Claude only looks after the owner's own. */
export const forHim = (text) => (COPY ? text.replaceAll('What broke is in .cache/app.log.', "Press Report a problem at the bottom, or open Make a report in the planner's folder.").replaceAll('Claude', 'whoever sent you this') : text);

// ---- The owner's own, by git
const ASKING = 5_000; // ms for GitHub to say what its newest is, or it's as if there were no internet
const GETTING = 30_000; // ms to fetch it
const LOCAL = 60_000; // ms for anything on this PC alone
const QUIET = ['-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=5']; // git's own helpers give up on a server that says nothing, or they'd outlive the one that's told to stop
const HIDDEN = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }; // never a sign-in window in the middle of a craft

const gitIn = (folder) => async (timeout, ...args) => (await promisify(execFile)('git', ['-C', folder, ...QUIET, ...args], { env: HIDDEN, timeout, windowsHide: true })).stdout;
const isIn = (git, commit, at = 'HEAD') => git(LOCAL, 'merge-base', '--is-ancestor', commit, at).then(() => true, () => false);
/** The newest planner there is, if GitHub says so. */
const newest = async (git) => /^[0-9a-f]{40}/.exec(await git(ASKING, 'ls-remote', 'origin', 'refs/heads/main').catch(() => ''))?.[0];

/** Why this folder has to stay as it is, if it does: whatever someone is working on in it comes first. A file git doesn't know, or is told to leave alone, is no reason, because `update` never goes over one. */
async function heldBack(git) {
  if ((await git(LOCAL, 'branch', '--show-current')).trim() !== 'main') return "its folder isn't on main";
  if (await git(LOCAL, 'status', '--porcelain', '--untracked-files=no')) return 'something in its folder has been changed';
  return (await git(LOCAL, 'rev-list', '-n', '1', 'origin/main..HEAD')) ? "its folder has work that isn't on GitHub" : undefined;
}

/** Which planner this folder has: its number `n`, which is how many commits it has, as in pack.mjs, and the `commit` it's at. A copy knows its own. There's no `n` in a folder that doesn't have all of its history, and only an `error` where git can't say. */
export async function versionOf(folder = import.meta.dirname, copy = COPY) {
  if (copy) return { n: copy.n };
  const git = gitIn(folder);
  try {
    const [commit, isShallow] = (await git(LOCAL, 'rev-parse', 'HEAD', '--is-shallow-repository')).trim().split(/\s+/);
    return { commit, n: isShallow === 'true' ? undefined : await git(LOCAL, 'rev-list', '--count', commit).then(Number, () => undefined) };
  } catch { return { error: "I can't tell which version this is, so not whether there's a newer one either." }; }
}

/**
 * Whether GitHub has a newer planner than this folder, as after a patch was worked in somewhere else: `line` if so, and why it can't get that by itself (`held`).
 * `error` if there's no telling, and `isAlone` for a copy that never asks. `at` is the commit a program that's been open for a while began at, because its folder can have moved on since.
 */
export async function newerPlanner(folder = import.meta.dirname, copy = COPY, at = undefined) {
  if (copy) return newerCopy(copy);
  const git = gitIn(folder);
  const theirs = await newest(git);
  if (!theirs) return { error: "I couldn't ask GitHub whether there's a newer planner than this folder." };
  if (await isIn(git, theirs, at)) return {};
  const isHere = at && await isIn(git, theirs);
  return { line: 'GitHub has a newer planner than this folder. Get it first: git pull origin main', held: isHere ? undefined : await heldBack(git).catch(() => "I can't tell what state its folder is in") };
}

/**
 * Whether every file that changes can be replaced. One that another program holds open can't be, and git would only find out halfway. Giving a file the name
 * it has asks Windows that and changes nothing.
 */
async function isFree(git, folder, theirs) {
  const files = (await git(LOCAL, 'diff', '--name-only', '-z', 'HEAD', theirs)).split('\0').filter(Boolean).map((file) => join(folder, file));
  return files.every((file) => { try { renameSync(file, file); return true; } catch (e) { return e.code === 'ENOENT'; } });
}

/**
 * Gets the newest planner, where it's only a step forward for this folder, and says whether it did. Offline, or with something changed in here, everything
 * stays as it is. It fetches first and moves forward after that, because fetching can be given up on and changing the files can't be cut off halfway. If the PC goes off in
 * those few seconds, the folder counts as changed from then on, and the window says to ask Claude. In a copy the newer one is beside this one then, `say` is told why not, and `within` is how many ms it may take.
 */
export async function update(folder = import.meta.dirname, copy = COPY, say = () => {}, within) {
  if (copy) return updateCopy(copy, within).catch((e) => { say(`No newer planner: ${e.message}`); return false; });
  const git = gitIn(folder);
  try {
    if (await heldBack(git)) return false;
    const theirs = await newest(git);
    if (!theirs || await isIn(git, theirs)) return false;
    await git(GETTING, 'fetch', '--quiet', 'origin', 'main');
    if (!await isFree(git, folder, theirs)) return false;
    await git(LOCAL * 5, 'merge', '--ff-only', '--no-overwrite-ignore', '--quiet', theirs);
    return true;
  } catch { return false; } // the line at the bottom of the window says there's a newer one, and why it isn't here
}

// ---- A copy's, as a plain download. The newer one goes in a folder of its own beside this one, and pack/start.mjs starts the newest there is
const DOWNLOAD = 20_000; // ms for about 5 MB while he waits for the window. The program behind the window gets longer (app.mjs), so a slow line has it the next time
const OFTEN = 10; // times it tries to give the folder its name, because a virus scanner may still be reading what's in it
const TAR = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe') : 'tar';
const versionsNow = () => process.env.POE2_CRAFTER_VERSIONS; // from start.mjs. Without that it's a folder someone set up himself, and it stays as he has it

/** `from` is the number GitHub gave the repo. Its name could go to someone else one day, and with that what runs on every PC with a copy. */
async function fromGitHub({ from }, what, accept, ms) {
  const answer = await fetch(`https://api.github.com/repositories/${from}/${what}`, { headers: { accept, 'user-agent': 'poe2-crafter/1.0' }, signal: AbortSignal.timeout(ms) });
  if (!answer.ok) throw new Error(`GitHub said ${answer.status}`);
  return answer;
}
/** The newest copy there is, as its copy.json has it, where that's newer than this one. */
async function newestCopy(copy) {
  const theirs = await (await fromGitHub(copy, 'contents/copy.json', 'application/vnd.github.raw+json', ASKING)).json();
  if (!Number.isInteger(theirs?.n)) throw new Error("GitHub's copy.json isn't in the shape I know");
  return theirs.n > copy.n ? theirs : undefined;
}
/** Whether this Node is too old for that one. Node only comes with a zip. */
function needsNode({ node = '0' }) {
  const [[major, minor = 0], [hasMajor, hasMinor]] = [node, process.versions.node].map((v) => v.split('.').map(Number));
  return hasMajor < major || (hasMajor === major && hasMinor < minor);
}
async function newerCopy(copy) {
  if (!copy.from || !versionsNow()) return { isAlone: true };
  try {
    const theirs = await newestCopy(copy);
    if (!theirs) return {};
    const held = needsNode(theirs) ? 'it has to come in a new zip this time' : existsSync(join(versionsNow(), `${theirs.n}.failed`)) ? "it didn't start on this PC" : undefined;
    return { line: "There's a newer planner. Close this one, and open it again to get it.", held };
  } catch { return { error: "I couldn't ask GitHub whether there's a newer planner than this one." }; }
}

/** One print of everything in a folder but its copy.json, which has the print in it. */
export function printOf(folder) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(join(folder, '/').length).replaceAll('\\', '/'));
  const sumOf = (file) => createHash('sha256').update(readFileSync(join(folder, file))).digest('hex');
  return createHash('sha256').update(files.filter((f) => f !== 'copy.json').sort().map((f) => `${f} ${sumOf(f)}`).join('\n')).digest('hex');
}
async function named(folder, name) {
  for (let i = 1; ; i++) try { renameSync(folder, name); return; } catch (e) { if (i === OFTEN || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e; await after(300); }
}
/**
 * Puts the newest copy beside this one, and says whether it did. Until all of it is there and is what it should be, it's in a folder start.mjs doesn't look
 * at, so one that's cut off changes nothing. This one stays too, for when the newer one doesn't start. Any before this one go. One that's there already is only
 * fetched again where it's damaged, and only once, or a virus scanner that keeps taking a file would have it fetched each time.
 */
async function updateCopy(copy, within = DOWNLOAD) {
  const versions = versionsNow();
  const theirs = copy.from && versions && await newestCopy(copy);
  if (!theirs || needsNode(theirs)) return false;
  const [there, failed, again, getting] = [`${theirs.n}`, `${theirs.n}.failed`, `${theirs.n}.again`, 'getting'].map((name) => join(versions, name));
  const gone = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
  if (existsSync(there)) {
    const isWhole = printOf(there) === theirs.print;
    if (isWhole || existsSync(again)) return isWhole && !existsSync(failed);
    for (const old of [there, failed]) rmSync(old, gone);
    writeFileSync(again, ''); // after that, because something can have one of its files open now and not the next time
  }
  rmSync(getting, gone);
  mkdirSync(getting, { recursive: true });
  const all = await fromGitHub(copy, 'tarball/main', 'application/vnd.github+json', within);
  writeFileSync(join(getting, 'all.tar.gz'), Buffer.from(await all.arrayBuffer()));
  await promisify(execFile)(TAR, ['-xzf', 'all.tar.gz', '--strip-components=1'], { cwd: getting, timeout: LOCAL, windowsHide: true }); // from inside it, because tar can't read every folder's name
  rmSync(join(getting, 'all.tar.gz'), gone);
  const got = JSON.parse(readFileSync(join(getting, 'copy.json'), 'utf8'));
  if (!(got.n > copy.n) || got.print !== printOf(getting)) throw new Error("what came from GitHub isn't whole");
  await named(getting, join(versions, `${got.n}`));
  for (const name of readdirSync(versions).filter((f) => Number.parseInt(f, 10) < copy.n)) try { rmSync(join(versions, name), gone); } catch { /* something has it open. The next one tries again */ }
  return true;
}
