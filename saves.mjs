// His crafts, in saved/, which git leaves alone. Each has one JSON file: what he's making, how he asked for it, his own prices with their day, what it came
// to and when, what he's spent, whether he saved or deleted it, and each one he finished: when, what it cost and what it sold for. `sells` is what he thinks one goes for, with the day he typed it. `at` is when he last worked on it and `wrote` when the file was. A craft he saved has up to three more beside it, each
// squeezed (packed.mjs): its `plan`, the plan from an item he `held` where he's following another one, and where he is `now`. The program names the files, never the item.
// Each JSON file is copied to his own Windows folder too, so that losing the planner's folder doesn't lose his library. Nothing is ever taken away there.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CHEAPEST } from './pace.mjs';
import { COPY } from './update.mjs';
import { squeeze, unsqueeze } from './packed.mjs';
import { saleOver } from './typed.mjs';

const folderNow = () => process.env.POE2_CRAFTER_SAVED ?? join(import.meta.dirname, 'saved');
/** Where the copy goes. Crafts kept anywhere but in the planner's own folder are the check's, so they get none unless it says where. A copy someone was given has a folder of its own, so that trying one here can't mix its crafts with his. */
const copyNow = () => process.env.POE2_CRAFTER_COPY ?? (process.env.POE2_CRAFTER_SAVED || !process.env.APPDATA ? undefined : join(process.env.APPDATA, COPY ? 'PoE2 crafting planner' : 'POE2-Crafter', 'saved'));
const NAMED = /^[0-9a-f-]{36}\.json$/;
const PARTS = ['plan', 'held', 'other', 'now'];
const isSave = (s) => typeof s?.id === 'string' && NAMED.test(`${s.id}.json`) && typeof s.target?.base === 'string' && !Number.isNaN(Date.parse(s.at)) && Boolean(s.settings && s.prices) && Array.isArray(s.made ?? []);
const fileOf = (id, kind) => join(folderNow(), `${id}.${kind}`);
const none = (e) => { if (e.code !== 'ENOENT') throw e; };

/** The craft in that file, or nothing where it isn't there or can't be read. One from before there was a Save button counts as saved. */
function readOne(path) {
  try { const craft = JSON.parse(readFileSync(path, 'utf8')); return isSave(craft) ? { saved: true, ...craft, made: craft.made ?? [] } : undefined; } catch { return undefined; }
}
/** Every craft's file in that folder, `[name, craft]`, with no craft where it can't be read. */
function readAll(folder = folderNow()) {
  let files = [];
  try { files = readdirSync(folder).filter((f) => NAMED.test(f)); } catch (e) { none(e); }
  return files.map((f) => [f, readOne(join(folder, f))]);
}
/** All of them, the last one he worked on first. One that can't be read is left out, and left alone. */
export const savedCrafts = () => readAll().flatMap(([, craft]) => craft ?? []).sort((a, b) => b.at.localeCompare(a.at));
/** The files of those that can't be read. */
export const brokenCrafts = () => readAll().filter(([, craft]) => !craft).map(([file]) => file);

/** Writes a file whole or not at all. */
function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, content);
  renameSync(`${file}.new`, file);
}

/** When a craft was written down, to tell which of two is the newer. From before that was kept it's when he last worked on it. */
const writtenAt = (craft) => craft?.wrote ?? craft?.at ?? '';
/** Writes one, and gives it back. */
export function save(craft, now = new Date()) {
  const file = fileOf(craft.id, 'json');
  const before = [writtenAt(readOne(file)), writtenAt(craft)].sort().at(-1); // one he brings back has no file here
  const wrote = new Date(Math.max(Date.now(), (Date.parse(before) || 0) + 1)).toISOString(); // later than before, whatever the clock did
  const kept = { ...craft, at: now.toISOString(), wrote };
  write(file, asText(kept));
  copy(kept, before);
  return kept;
}

// ---- The copy
const asText = (craft) => `${JSON.stringify(craft, null, 2)}\n`;
const waiting = new Map(); // by file, what couldn't be copied. It's tried again with the next one
let [unwritten, unread, isBehind] = [undefined, undefined, false]; // why it couldn't be written or looked at, and whether it may lack something because of that
/** Why something of his isn't in the copy, if anything isn't. */
export const copyTrouble = () => unwritten ?? unread;
/** Keeps what's in a file beside it, under the time it was written, because something else takes its place. */
const setBeside = (path, craft) => renameSync(path, `${path}.${Date.parse(writtenAt(craft)) || 'broken'}`);
/** Puts this one in the copy. `over` is when what it takes the place of was written: a newer one there is from another planner's folder, and stays beside it. */
function copy(craft, over = writtenAt(craft)) {
  const folder = copyNow();
  if (!folder) return;
  const mine = join(folder, `${craft.id}.json`);
  waiting.set(mine, { text: asText(craft), over: waiting.get(mine)?.over ?? over });
  unwritten = undefined;
  for (const [file, one] of waiting) {
    try {
      const there = readOne(file);
      if (writtenAt(there) > one.over) setBeside(file, there);
      write(file, one.text);
      waiting.delete(file);
    } catch (e) { unwritten = `${dirname(file)}\n${e.message}`; }
  }
  if (isBehind && !unwritten) copyAll();
}
/** What's in the copy, like `readAll`, or undefined where that can't be read. */
function copied() {
  if (!copyNow()) return [];
  try { const all = readAll(copyNow()); unread = undefined; return all; } catch (e) { unread = `${copyNow()}\n${e.message}`; return undefined; }
}
/** Copies what isn't in the copy as it is here, but nothing over a newer one: what he kept before there was a copy, or while it couldn't be written. */
function copyAll() {
  const all = copied();
  isBehind = !all;
  if (!all) return;
  const there = new Map(all);
  for (const [file, craft] of readAll()) if (craft && writtenAt(there.get(file)) <= writtenAt(craft) && (!there.get(file) || asText(there.get(file)) !== asText(craft))) copy(craft, ''); // whatever it takes the place of stays beside it
}
/**
 * Before anything is on the desk: where the two differ, the one written last is right. An older one here stays beside it, with how far he was in that. One he
 * deleted since takes nothing away. A file something else holds open stays as it is until the next time, and the planner opens all the same.
 */
export function catchUp() {
  const there = new Map(copied() ?? []);
  let held;
  for (const [file, craft] of readAll()) {
    const newer = there.get(file);
    if (!craft || !newer || newer.unwanted || writtenAt(newer) <= writtenAt(craft)) continue;
    const [mine, now] = ['json', 'now'].map((kind) => fileOf(craft.id, kind));
    try {
      if (existsSync(now)) setBeside(now, craft);
      setBeside(mine, craft);
      write(mine, asText(newer));
    } catch (e) { held = `${mine}\n${e.message}`; }
  }
  copyAll();
  unwritten ??= held;
}
/** The crafts he kept that the copy has and the planner's folder hasn't, or can't read: saved, or part of the way through. Not one he deleted, even where the copy doesn't know that yet. */
export function lostCrafts() {
  if (isBehind) copyAll();
  const here = new Map(readAll());
  return (copied() ?? []).flatMap(([file, craft]) => (craft && !here.get(file) && !waiting.has(join(copyNow(), file)) && !craft.unwanted && (craft.saved || craft.underWay) ? craft : []));
}
/** The files in the copy that can't be read, of crafts the planner's folder hasn't got either. */
export function brokenCopies() {
  const here = new Map(readAll());
  return (copied() ?? []).flatMap(([file, craft]) => (craft || here.has(file) ? [] : join(copyNow(), file)));
}
/** Puts those back, with everything but their plans. One that couldn't be read stays beside it. */
export function bringBack() {
  const broken = brokenCrafts();
  for (const craft of lostCrafts()) {
    if (broken.includes(`${craft.id}.json`)) setBeside(fileOf(craft.id, 'json'));
    save({ ...craft, saved: true }, new Date(craft.at));
  }
}

/** Whether these are for the same item: in the same league, with the same affixes crossed off, however long he let it think. */
export const isSameItem = (...both) => both.map(({ target, league, any, given }) => JSON.stringify([target, league, any?.length ? [any, given] : []])).every((one, _, [first]) => one === first);
/** Whether they're the same craft: that, and at the same time setting. */
export const isSame = (a, b) => isSameItem(a, b) && (a.settings.time ?? CHEAPEST) === (b.settings.time ?? CHEAPEST);
/** The one of these `crafts` that's the same as this. With none of those it's one at another time setting, for what has nothing to do with time, like what it sells for. */
export const likest = (crafts, about) => crafts.find((s) => isSame(s, about)) ?? crafts.find((s) => isSameItem(s, about));
/** Writes down this craft, over `old` where it's one he has already. */
export const saveOver = (old, craft, now) => save({ id: randomUUID(), made: [], saved: false, ...old, ...craft }, now);

/** What's kept beside a craft: `part` is its plan, held, other or now, and nothing takes one away. */
export function keepPart(id, part, content) { if (content) write(fileOf(id, part), content); else rmSync(fileOf(id, part), { force: true }); }
export function partOf(id, part) { try { return readFileSync(fileOf(id, part)); } catch (e) { none(e); return undefined; } }
/** A new plan for a craft he's part of the way through: the one he's following stays, for the item in his hand. */
export function setAside(id) { if (partOf(id, 'now') && !partOf(id, 'held') && partOf(id, 'plan')) renameSync(fileOf(id, 'plan'), fileOf(id, 'held')); }

/** What the last one he finished of a craft went for. The craft keeps its place in the list, because he hasn't worked on it. */
export function keepSale(craft, sale) {
  const last = craft.made.at(-1);
  const its = saleOver(last, sale);
  save({ ...craft, ...(last.sold === undefined && { sells: undefined }), made: [...craft.made.slice(0, -1), { ...last, ...its }] }, new Date(craft.at)); // it goes by a new sale from then on
  const now = partOf(craft.id, 'now');
  if (now) keepPart(craft.id, 'now', squeeze({ ...unsqueeze(now), ...(craft.done && its) }));
}

/** Takes a craft away, and gives back what `putBack` needs to undo that. */
export function remove(id) {
  const files = ['json', ...PARTS].map((kind) => [kind, partOf(id, kind)]).filter(([, content]) => content);
  const craft = savedCrafts().find((s) => s.id === id);
  if (craft) copy({ ...craft, saved: false, unwanted: true }); // it stays there, and doesn't come back by itself
  for (const [kind] of files) rmSync(fileOf(id, kind), { force: true });
  return { id, files };
}
export function putBack({ id, files }) {
  for (const [kind, content] of files) write(fileOf(id, kind), content);
  const craft = savedCrafts().find((s) => s.id === id);
  if (craft) copy(craft);
}
