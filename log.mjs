// What the planner writes down as it runs, in .cache/app.log, and the report someone with a copy of it sends back when something's wrong. Nothing here
// sends anything. What he pastes is only written down where it's an item, and his Windows name and folders are taken out of a report. It loads nothing of the
// planner, so that there's a report of one that doesn't start too.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, freemem, homedir, release, totalmem, userInfo, version } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { COPY } from './update.mjs';

const here = (name) => join(import.meta.dirname, name);
const cached = (name) => join(process.env.POE2_CRAFTER_CACHE ?? here('.cache'), name); // as in prices.mjs
const saved = () => process.env.POE2_CRAFTER_SAVED ?? here('saved'); // and in saves.mjs
const LOG = 'app.log';
const BEFORE = 'app.before.log';
const FULL = 1_000_000; // bytes. Then it starts again, and the last one is kept
const LINE = 6_000; // letters
const CRAFTS = 5; // of his own go in a report, the last ones he worked on
const ITEM = /^\s*(Item Class|Rarity):/m;
const inGb = (bytes) => `${(bytes / 2 ** 30).toFixed(1)} GB`;

/** Makes room in the log, if it's full. */
export function makeRoom() { try { if (statSync(cached(LOG)).size > FULL) renameSync(cached(LOG), cached(BEFORE)); } catch { /* there's none yet, or something has it open, and then it grows a little longer */ } }
/** Writes one line down. It never stops the planner: a full disk says so where it matters. */
export function write(line) {
  try { mkdirSync(cached('.'), { recursive: true }); appendFileSync(cached(LOG), `${new Date().toISOString()} ${line.length > LINE ? `${line.slice(0, LINE)}… (${line.length} letters)` : line}\n`); } catch { /* nowhere to write it */ }
}

/** Which planner this is and what it runs on. */
export const about = () => [
  COPY ? `A copy, version ${COPY.n}, made on ${COPY.made} from ${COPY.commit}` : "The owner's own planner",
  `${version()} ${release()}, ${process.arch}, Node ${process.versions.node}`,
  `${cpus()[0]?.model.trim()}, ${availableParallelism()} threads, ${inGb(totalmem())} of memory with ${inGb(freemem())} free`,
].join('. ');

// ---- What he does, and what the page says then
/** Something he did, with what he typed or pasted. */
export function didLine(what, given = {}) {
  const { text, ...rest } = given;
  const typed = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : '';
  const pasted = text === undefined ? '' : ITEM.test(text) ? `\n${text.trim()}` : ` ${String(text).length} letters that aren't an item`;
  return `> ${what}${typed}${pasted}`;
}

const money = (m) => m && `${m.n} ${m.unit}`;
const cardOf = (c) => c && (c.finished ? 'finished' : [c.lead, c.name, c.plus, c.note, `${c.results?.length} results`, `${money(c.toGo)} to go`].filter(Boolean).join(', '));
/** What a page says, in short: enough to see what he saw, and which of its parts is wrong. */
function gistOf({ view, foot, craft, versions: v, move: m, resume: r, market, vaal }) {
  return {
    page: view, prices: foot?.at && new Date(foot.at).toISOString(), marks: foot?.amber, newer: foot?.planner?.line ?? foot?.planner?.error,
    craft: craft && { item: craft.item?.name, error: craft.error, needs: craft.needs, asks: craft.asks?.length },
    plan: v && { working: Boolean(v.since), error: v.error, avg: money(v.avg), most: money(v.most), bound: v.bound, marks: v.marks, unpriced: v.unpriced, old: v.past?.day, times: v.times?.filter((t) => t.avg).map((t) => [t.name, money(t.avg), t.takes, t.bases, t.on && 'picked'].filter(Boolean).join(', ')) },
    move: m && { working: Boolean(m.since), number: m.number, card: cardOf(m.card), spent: money(m.spent), finished: m.finished, waiting: m.waiting, outdated: m.outdated, error: m.error, asks: m.asks?.length },
    from: r && { working: Boolean(r.since), item: r.item?.name, error: r.error, needs: r.needs, ways: r.route?.ways?.map((w) => `${cardOf(w.card)}: ${money(w.avg)}`), asks: r.asks?.length },
    market: market && { marks: market.marks, rows: market.rows.length }, vaal: vaal && { item: vaal.item?.name, error: vaal.error },
  };
}
/** Something that's told what each page says and writes down what changed since the last, and after a solve how long that took and what memory it left. */
export function watcher(say = write, clock = Date.now) {
  let last = {};
  const began = {};
  return (shown) => {
    const now = gistOf(shown);
    const news = Object.fromEntries(Object.entries(now).filter(([name, part]) => part !== undefined && !isDeepStrictEqual(part, last[name])));
    const took = ['plan', 'move', 'from'].flatMap((name) => {
      if (now[name]?.working) { began[name] ??= clock(); return []; }
      const since = began[name];
      delete began[name];
      return since === undefined ? [] : [`${name} took ${((clock() - since) / 1000).toFixed(1)} s`];
    });
    last = now;
    if (Object.keys(news).length) say(JSON.stringify(news));
    if (took.length) say(`${took.join(', ')}. ${inGb(process.availableMemory())} free, ${inGb(process.resourceUsage().maxRSS * 1024)} used at most since it opened`);
  };
}

// ---- The report
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const asPath = (path) => path.split(/[\\/]/).map(escaped).join('[\\\\/]+'); // with either slash, and two of them in JSON
/** That text without his Windows name and where his folders are, also where a fault's trace has them as an address, with %20 for a space. */
export function withoutHim(text, { planner = dirname(process.env.POE2_CRAFTER_START ?? import.meta.filename), home = homedir(), name = userInfo().username } = {}) {
  const without = (so, [what, as]) => [what, ...(as === '<name>' ? [encodeURI(what)] : [pathToFileURL(what, { windows: /^[a-z]:/i.test(what) }).href.replace(/^file:\/\/\/(?=[a-z]:)|^file:\/\//i, '')])].reduce((t, way) => t.replace(new RegExp(as === '<name>' ? `(?<![\\p{L}\\p{N}])${escaped(way)}(?![\\p{L}\\p{N}])` : asPath(way), 'giu'), as), so);
  const folders = [[planner, '<planner>'], [home, '<home>']].reduce(without, text).replace(/\b[a-z]:[\\/]+Users[\\/]+[^\\/"'\r\n:]+/gi, '<home>'); // the last for whatever way is left, like a short one (JANEDO~1)
  return name.length > 2 ? without(folders, [name, '<name>']) : folders;
}
const textOf = (file) => { try { return readFileSync(cached(file), 'utf8'); } catch (e) { return e.code === 'ENOENT' ? 'None.' : `Can't be read: ${e.message}`; } };
function craftsIn() {
  try {
    const files = readdirSync(saved()).filter((f) => f.endsWith('.json')).map((f) => join(saved(), f));
    return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs).slice(0, CRAFTS).map((f) => readFileSync(f, 'utf8')).join('\n') || 'None.';
  } catch (e) { return e.code === 'ENOENT' ? 'None.' : `Can't be read: ${e.message}`; }
}
/** The whole report as text. `why` is what went wrong, if the planner knows. */
export const reportOf = (why) => withoutHim([
  `Crafting planner report, ${new Date().toISOString()}`,
  "This is what the planner did and what it ran into: what was pasted and clicked, what the page said, this hour's prices and the last crafts.\nYour Windows name and folders are taken out. It hasn't been sent anywhere. Send it to whoever gave you the planner, and say what you expected to happen.",
  ...(why ? [`What went wrong: ${why}`] : []), about(),
  `==== app.log\n${textOf(LOG)}`, `==== the log before that\n${textOf(BEFORE)}`, `==== the last crafts\n${craftsIn()}`,
].join('\n\n')) + `\n\n==== prices.json\n${textOf('prices.json')}\n`; // nothing of his is in those, and one called Divine would lose a price
/** Writes that in this folder, and gives back where. */
export function writeReport(folder, why) {
  const file = join(folder, `Planner report ${new Date().toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.')}.txt`);
  writeFileSync(file, reportOf(why));
  return file;
}
