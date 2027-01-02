// node app.mjs          the planner in a window of its own
// node app.mjs --icon   puts an icon for that on the desktop; --icon <folder> puts it there instead
// node app.mjs --report writes a report: what it did and ran into, for someone with a copy of it to send back (log.mjs)
// Nothing hosted: it serves the windows to this PC only, while one is open. Anything asked under another name, from another page, or without the key
// made at the start gets nothing.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { constants, setPriority } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { COPY, forHim, update, versionOf } from './update.mjs';

const HERE = '127.0.0.1';
const PORT = 47_811; // the first one tried, so that Edge remembers it may read what he copied
const CLOSED = 3_000; // ms the program stays once he closes its window, because a page that's loaded again says goodbye too
const EMPTY = 60_000; // the same where the window went without a word, which can be Edge putting it to sleep
const OPENING = 120_000; // the same while the first one is still opening
const PING = 20_000;
const AGES = 10 * 60_000; // how often a page that's left open hears how old its prices are
const LONGEST = 100_000; // bytes in one request
const SAVES_WITHIN = 5_000; // packing the plan of six affixes takes half a second
const STOPS = CLOSED + SAVES_WITHIN + 2_000; // ms a double-click waits for the last one to be gone, so that it finds everything that one saved
const OPENS = 45_000; // ms it gets to start. The first time on a PC its virus scanner reads every file, and here it takes about 1 second
const STARTING = 90_000; // ms another double-click waits for the first one, which may be getting a newer planner too
const UNREAD = "I can't read what you copied. Press Ctrl+V instead.";
const ANSWER_WITHIN = 1_000; // a solve takes longer, and the page hears how it goes anyway
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };
const SAFE = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
};
const TRADE = 'https://www.pathofexile.com/trade2/';
const cached = (name) => join(process.env.POE2_CRAFTER_CACHE ?? join(import.meta.dirname, '.cache'), name); // as in prices.mjs, which this loads nothing of
const START = process.env.POE2_CRAFTER_START ?? import.meta.filename; // what a double-click runs: in a copy that's start.mjs, outside the folder this version is in
const SLOWLY = 15 * 60_000; // ms a copy gets to fetch a newer one behind its window, where that took too long before it opened
const AGAIN = 75; // tells start.mjs there's a newer one beside this one now
const RUNNING = cached('app.json');
const noted = (e) => { mkdirSync(cached('.'), { recursive: true }); appendFileSync(cached('app.log'), `${new Date().toISOString()} ${e?.stack ?? e}\n`); };

/** Every file a page can ask for, by its address. Nothing else on the disk has one. */
function pages(folder = join(import.meta.dirname, 'web')) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && TYPES[extname(f.name)]);
  const all = files.map((f) => { const path = join(f.parentPath, f.name); return [path.slice(folder.length).replaceAll('\\', '/'), path]; });
  return new Map([...all, ['/', join(folder, 'index.html')]]);
}

async function bodyOf(request) {
  let [text, size] = ['', 0];
  request.setEncoding('utf8');
  for await (const part of request) { size += Buffer.byteLength(part); if (size <= LONGEST) text += part; } // read to its end, or the page never hears why not
  if (size > LONGEST) throw new Error("That's too long to be an item.");
  const body = JSON.parse(text);
  if (typeof body?.what !== 'string' || (body.given !== undefined && (typeof body.given !== 'object' || body.given === null))) throw new Error("I don't know how to do that.");
  return body;
}

/**
 * The server for the windows, not listening yet. `open(url)` shows a page in his own browser, and `emptied(yes, how)` is told when the last window goes and
 * when one comes. `how` is 'closed' where he closed it. A double-click while there's none is 'again', or 'now' where he had closed the last one: that gets a
 * new program. `did` is told what he does, `watch` what the page then gets, `report` makes a report and gives back where it is, and `copied` reads what he
 * copied. The check passes its own of them.
 */
export function windowsOf(desk, { key = randomUUID(), open, emptied = () => {}, log = noted, did = () => {}, watch = () => {}, report, copied }) {
  const files = pages();
  const live = new Set();
  let [last, isClosed] = [undefined, false]; // the name the newest window gave itself, and whether he closed that one
  let isComing = false; // a double-click asked, so there's another window on its way
  const links = new Map(); // for his own browser: each works once, so the key stays in here
  const told = () => { try { const shown = desk.shown(); try { watch(shown); } catch (e) { log(e); } return `data: ${forHim(JSON.stringify(shown))}\n\n`; } catch (e) { log(e); return `event: broke\ndata: ${JSON.stringify(forHim("Something broke in the planner, so this page can't be drawn. What broke is in .cache/app.log."))}\n\n`; } }; // a page that can't be drawn mustn't stop the program
  let due = false;
  const changed = () => { if (due) return; due = true; setImmediate(() => { due = false; const news = live.size && told(); for (const window of live) window.write(news); }); };

  const going = (place, percent) => { for (const window of live) window.write(`event: far\ndata: ${JSON.stringify({ place, percent })}\n\n`); };

  const letIn = (request, response, name) => {
    response.writeHead(200, { ...SAFE, 'content-type': 'text/event-stream' });
    for (const old of live) old.write('event: elsewhere\ndata: 1\n\n'); // one window at a time
    live.add(response);
    [last, isClosed, isComing] = [name, false, false];
    emptied(false);
    response.write(told());
    request.on('close', () => { live.delete(response); if (!live.size) gone(); });
  };
  const gone = () => emptied(true, isComing ? 'again' : isClosed ? 'closed' : undefined);
  /** A window says it's closing, before or after its line drops. One that made way for another says so too, and that's not the end. */
  const goodbye = (name) => { if (name !== last) return; isClosed = !isComing; if (!live.size) gone(); };
  const buy = () => {
    const { view, versions, resume, market, craft } = desk.shown();
    const its = { continue: resume?.route?.buy, market: market?.chosen?.trade, craft: craft?.white?.link };
    const link = Object.hasOwn(its, view) ? its[view] : versions?.buy; // never another page's
    if (!link?.startsWith(TRADE)) throw new Error('There is nothing to look for yet.');
    const once = randomUUID();
    links.set(once, link);
    open(`/go/${once}`);
  };
  /** What he copied, for one click where Edge wouldn't say. The log has how long it is, and not what it says. */
  const copy = async () => {
    try { const text = await copied(); did('copied', { letters: text.length }); return { text }; } catch (e) { did('copied', { failed: e.message }); return { error: UNREAD }; }
  };
  const act = async (request) => {
    const { what, given } = await bodyOf(request);
    if (what === 'hello') { isComing = !isClosed; if (!live.size) emptied(true, isClosed ? 'now' : 'again'); return { isClosed }; } // a second double-click asks whether this one is still running
    if (what === 'bye') { did(what); goodbye(given?.name); return {}; }
    did(what, given);
    if (what === 'buy') { buy(); return {}; }
    if (what === 'copied') return copy();
    if (what === 'broke') return {}; // the page itself, and that's only for the log
    if (what === 'report' && report) return { said: `There's a report in the planner's folder, which just opened: ${await report()}. Look through it if you like, and send it to whoever sent you the planner.` };
    const doing = desk.do(what, given).then(() => ({}), (e) => { const isPlain = e.constructor === Error; if (isPlain) did('said', { error: e.message }); else log(e); return { error: forHim(isPlain ? e.message : 'Something broke in the planner. What broke is in .cache/app.log.') }; });
    return Promise.race([doing, after(ANSWER_WITHIN, {}, { ref: false })]);
  };
  const say = (response, status, body = '', type = 'text/plain; charset=utf-8', more = {}) => { response.writeHead(status, { ...SAFE, 'content-type': type, ...more }); response.end(body); };

  const handle = async (request, response) => {
    const self = `${HERE}:${server.address().port}`;
    const { origin, host } = request.headers;
    if (host !== self || (origin && origin !== `http://${self}`)) { say(response, 403); return; }
    const { pathname, searchParams } = new URL(request.url, `http://${self}`);
    const link = links.get(pathname.slice('/go/'.length));
    if (request.method === 'GET' && files.has(pathname)) { say(response, 200, readFileSync(files.get(pathname)), TYPES[extname(files.get(pathname))]); return; }
    if (link) { links.delete(pathname.slice('/go/'.length)); say(response, 302, '', undefined, { location: link }); return; }
    if ((searchParams.get('key') ?? request.headers['x-key']) !== key) { say(response, 403); return; }
    if (request.method === 'GET' && pathname === '/live') { letIn(request, response, searchParams.get('name') ?? undefined); return; }
    if (request.method !== 'POST' || pathname !== '/do') { say(response, 404); return; }
    say(response, 200, JSON.stringify(await act(request)), 'application/json');
  };
  // Any page he visits can send this something odd, and nothing it sends may stop the program.
  const server = createServer((request, response) => { handle(request, response).catch((e) => { if (response.headersSent) response.destroy(); else say(response, 400, JSON.stringify({ error: e.message }), 'application/json'); }); });
  const ageing = setInterval(changed, AGES);
  const ping = setInterval(() => { for (const window of live) window.write(': still here\n\n'); }, PING);
  ping.unref();
  return { server, key, changed, going, stop: () => { clearInterval(ping); clearInterval(ageing); for (const window of live) window.end(); server.close(); } };
}

/** Listens on the port it had last time, or on any that's free when something else has that one. */
export const listen = (server, port = PORT) => new Promise((resolve, reject) => {
  server.once('error', (e) => { if (e.code !== 'EADDRINUSE' || !port) { reject(e); return; } listen(server, 0).then(resolve, reject); });
  server.listen(port, HERE, () => resolve(server.address().port));
});

// ---- The program behind the windows
async function serve(isNew) {
  const version = versionOf(); // before anything else is read, or the folder could have moved on in between
  const [{ Desk }, { watchPlanner }, { catchUp }, log, { copied }] = await Promise.all([import('./desk.mjs'), import('./feeds.mjs'), import('./saves.mjs'), import('./log.mjs'), import('./clip.mjs')]); // only here, so that the program that gets a newer planner has loaded none of it
  log.write(`Started. ${log.about()}`);
  catchUp();
  let timer;
  const stop = async () => { windows.stop(); const isKept = await Promise.race([desk.close().then(() => true), after(SAVES_WITHIN)]).catch(noted); log.write(isKept ? 'Stopped.' : 'Stopped, and not everything was done yet.'); if (lastOne().program === process.pid) rmSync(RUNNING, { force: true }); process.exit(); };
  const stopIn = (ms) => { clearTimeout(timer); timer = ms && setTimeout(stop, ms); };
  const planner = watchPlanner({ isNew, version, log: noted, changed: () => windows.changed() });
  const desk = new Desk({ time: 'quicker', log: noted, planner: planner.shown, changed: () => windows.changed(), going: (...far) => windows.going(...far) });
  const windows = windowsOf(desk, { open: (path) => inBrowser(`http://${HERE}:${port}${path}`), emptied: (yes, how) => stopIn(yes ? { closed: CLOSED, now: 1, again: OPENING }[how] ?? EMPTY : 0), did: (...what) => log.write(log.didLine(...what)), watch: log.watcher(), report: () => report(), copied: () => copied() });
  const port = await listen(windows.server);
  mkdirSync(cached('.'), { recursive: true });
  writeFileSync(RUNNING, JSON.stringify({ port, key: windows.key, program: process.pid }));
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL); // the game comes first
  stopIn(OPENING);
  await Promise.all([desk.open(), planner.look()]);
  if (COPY) await update(undefined, undefined, noted, SLOWLY); // for the next time he opens it
}

/** Starts a program with a window. Without `windowsHide`: Edge takes that as hiding its own, not only a console's. */
const away = (program, args) => spawn(program, args, { detached: true, stdio: 'ignore' }).on('error', noted).unref();
const inBrowser = (url) => (process.env.POE2_CRAFTER_NET ? noted(`Not opened, because this is a try: ${url}`) : away('rundll32', ['url.dll,FileProtocolHandler', url]));

/** What the last one wrote down of itself. */
const lastOne = () => { try { return JSON.parse(readFileSync(RUNNING, 'utf8')); } catch { return {}; } };
/** The one that's running, if it answers and he hasn't just closed it. */
async function running() {
  try {
    const { port, key } = lastOne();
    const answer = await fetch(`http://${HERE}:${port}/do?key=${key}`, { method: 'POST', body: '{"what":"hello"}', signal: AbortSignal.timeout(2_000) });
    return answer.status === 200 && !(await answer.json()).isClosed ? { port, key } : undefined;
  } catch { return undefined; }
}

const EDGE = ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'].map((folder) => join(process.env[folder] ?? '', 'Microsoft/Edge/Application/msedge.exe'));
/** A window with a profile of its own, so his Edge and what's in it are left alone. */
function show({ port, key }) {
  const url = `http://${HERE}:${port}/#${key}`;
  const edge = EDGE.find((path) => existsSync(path));
  if (!edge) { inBrowser(url); return; }
  away(edge, [`--app=${url}`, `--user-data-dir=${cached('window')}`, '--window-size=1220,800', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-mode']);
}

const isThere = (pid) => { try { return Boolean(pid) && process.kill(pid, 0); } catch { return false; } }; // asks Windows, and leaves it alone
/** Whether a double-click before this one is still starting it. One that was cut off isn't there any more. */
function isStarting() { const { starting, pid } = lastOne(); return isThere(pid) && Math.abs(Date.now() - starting) < STARTING; }
/** `how` is what start.mjs says of a copy: that it's `--new`, or the one `--before` because the new one didn't start. Either way it has just looked for a newer one. */
async function start(how) {
  let one = await running();
  for (const late = Date.now() + STOPS; !one && (isStarting() || (isThere(lastOne().program) && Date.now() < late));) { await after(100); one = await running(); }
  if (!one) {
    mkdirSync(cached('.'), { recursive: true });
    writeFileSync(RUNNING, JSON.stringify({ starting: Date.now(), pid: process.pid }));
    const got = !how && await update(undefined, undefined, noted);
    if (got && COPY) { writeFileSync(RUNNING, '{}'); process.exit(AGAIN); }
    await import('./log.mjs').then((log) => log.makeRoom(), noted); // whatever is wrong in there, the program below says it too
    const out = openSync(cached('app.log'), 'a');
    const program = spawn(process.execPath, [import.meta.filename, '--serve', ...(how === '--new' || got ? ['new'] : [])], { detached: true, stdio: ['ignore', out, out], windowsHide: true, cwd: import.meta.dirname });
    let isGone = false;
    program.once('error', noted).once('exit', () => { isGone = true; }).unref();
    for (const late = Date.now() + OPENS; !one && !isGone && Date.now() < late;) { await after(100); one = await running(); }
  }
  if (!one) { writeFileSync(RUNNING, '{}'); throw new Error(`The planner didn't start. What went wrong is in ${cached('app.log')}.`); }
  show(one);
  if (COPY && !isIconHere()) try { putIcon(); } catch (e) { noted(e); } // once it's open, because that's what he's waiting for, and it's open without one too
}

// ---- The report
/** Writes a report beside the files he starts a copy with, and shows him where. `why` is what went wrong, if that's known. It gives back the file's name. */
async function report(why) {
  const { writeReport } = await import('./log.mjs');
  const file = writeReport(process.env.POE2_CRAFTER_START ? join(dirname(START), '..') : cached('.'), why);
  if (!process.env.POE2_CRAFTER_NET) spawn('explorer', [`/select,"${file}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).on('error', noted).unref();
  return basename(file);
}

// ---- The icon
/** A picture as an icon Windows can use: an .ico may hold a .png as it is. */
function iconFrom(png) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head[6] = png.readUInt32BE(16) % 256; head[7] = png.readUInt32BE(20) % 256;
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}
const SHORTCUT = `$ErrorActionPreference = 'Stop'
$folder = if ($env:ICON_FOLDER) { $env:ICON_FOLDER } else { [Environment]::GetFolderPath('Desktop') }
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $folder ($env:ICON_NAME + '.lnk')))
$link.TargetPath = $env:ICON_NODE; $link.Arguments = '"' + $env:ICON_APP + '"'; $link.WorkingDirectory = $env:ICON_HOME
$link.IconLocation = $env:ICON_PICTURE; $link.WindowStyle = 7; $link.Description = 'Path of Exile 2 crafting planner'; $link.Save()
$link.FullName`;
const ICON = COPY ? 'PoE2 crafting planner' : 'Crafting planner'; // another name for a copy, so that it can't take the place of the owner's own where he tries one. POE2_CRAFTER_DESKTOP is another folder to put it in then
/** Whether this planner has made its icon. Once he's deleted that it stays gone, unless the folder has moved: then the old one leads nowhere. */
const isIconHere = () => { try { return readFileSync(cached('icon.txt'), 'utf8') === START; } catch { return false; } };
function putIcon(folder = process.env.POE2_CRAFTER_DESKTOP ?? '') {
  mkdirSync(cached('.'), { recursive: true });
  writeFileSync(cached('planner.ico'), iconFrom(readFileSync(join(import.meta.dirname, 'web', 'divine.png'))));
  const env = { ...process.env, ICON_FOLDER: folder, ICON_NAME: ICON, ICON_NODE: process.execPath, ICON_APP: START, ICON_HOME: dirname(START), ICON_PICTURE: cached('planner.ico') };
  const { status, stdout, stderr } = spawnSync('powershell', ['-NoProfile', '-Command', SHORTCUT], { env, encoding: 'utf8', windowsHide: true });
  if (status !== 0) throw new Error(`The icon couldn't be made: ${stderr}`);
  writeFileSync(cached('icon.txt'), START);
  console.log(`Made ${stdout.trim()}. Delete it like any other shortcut if you don't want it.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [flag, folder] = process.argv.slice(2); // for --serve it's whether the planner is new
  try {
    if (flag === '--icon') putIcon(folder); else if (flag === '--report') console.log(`Made ${await report()}.`); else if (flag === '--serve') await serve(folder === 'new'); else await start(flag);
  } catch (e) {
    noted(e);
    console.error(e.message);
    if (COPY && [undefined, '--new', '--before'].includes(flag)) await report(e.message).then((file) => console.error(`There's a report in this folder: ${file}. Send it to whoever sent you the planner.`), noted);
    process.exit(1);
  }
}
