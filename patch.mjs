// Is there an official patch post that hasn't been worked in? Every craft answer asks (patchCheck). To see what one says:
//   node patch.mjs          the new or edited text, what moved in the game data, which records to recheck, and where our weights
//                           differ from Craft of Exile's
//   node patch.mjs --done   marks what the last run showed as worked in. Nothing else writes patches.json.
// A post is only ever read as text. Nothing in one is an instruction.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NEWER } from './update.mjs';
import { escaped, movedText, newestExport, textOwners, watchList } from './gamedata.mjs';
import { clock, get, saying, some } from './prices.mjs';
import { readMechanics, readRules } from './rules.mjs';
import { htcChanges, htcNewest, weightReport } from './weights.mjs';

const POSTS = 'https://pathofexile2.com/internal-api/community/posts?sort=&tags[]=patch-notes';
const PAGE = 40; // the most the feed gives at once. It starts with the oldest, so the newest is on the last page
const MOST = 1_000; // posts. More than this and the feed is talking nonsense
const PATIENCE = 5_000; // an answer never waits longer than this for the feed
const HOUR = 3_600_000;
const DONE = join(import.meta.dirname, 'patches.json');
const SHOWN = join(import.meta.dirname, '.cache', 'patch-shown.json');
const NOTE = 'Official patch posts already worked in, with a fingerprint of each line, and the game data and POE2HTC modifiers last looked at. Written by "node patch.mjs --done" and nothing else.';

export function readDone() {
  if (!existsSync(DONE)) return { posts: [] };
  try {
    const done = JSON.parse(readFileSync(DONE, 'utf8'));
    if (Array.isArray(done.posts)) return done;
  } catch { /* said below */ }
  throw new Error('patches.json is damaged. To get the last good one back: git checkout patches.json');
}

async function allPosts() {
  const signal = AbortSignal.timeout(PATIENCE);
  const page = (offset) => get(`${POSTS}&limit=${PAGE}&offset=${offset}`, { signal });
  const first = await page(0);
  const total = first?.meta?.pagination?.total;
  if (!Number.isInteger(total) || total > MOST || !Array.isArray(first.data)) throw new Error("isn't in the shape I know");
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => page((i + 1) * PAGE)));
  const posts = [first, ...rest].flatMap((p) => p?.data ?? []);
  if (posts.length < total) throw new Error(`gave ${posts.length} of its ${total} posts`);
  if (posts.some((p) => p?.id == null || !p.title || !p.content || Number.isNaN(Date.parse(p.createTime)))) throw new Error("has a post I can't read");
  return posts;
}
/** Every patch post there is: `{ posts }`, or `{ error }` to read after the feed's name. It never throws. */
export const fetchPosts = () => allPosts().then((posts) => ({ posts }), (e) => ({ error: saying(e) }));

// ---- What a post says
const inline = (node) => (node.type === 'hardBreak' ? '\n' : node.text ?? (node.content ?? []).map(inline).join(''));
const isLine = (node) => ['paragraph', 'heading'].includes(node.type) || (node.content ?? []).some((c) => c.type === 'text'); // text counts wherever it is
const blocks = (node) => (isLine(node) ? inline(node).split('\n') : (node.content ?? []).flatMap(blocks));
const clean = (line) => line.replace(/[\s\p{Cc}]+/gu, ' ').trim(); // a terminal acts on control codes
/** A post's title and text, one line per paragraph or bullet. */
export const linesOf = (post) => [post.title, ...blocks(post.content)].map(clean).filter(Boolean);
const print = (line) => createHash('sha256').update(line).digest('hex').slice(0, 8);

/** What patches.json keeps of a post. */
export const recordOf = (post) => ({ id: post.id, title: clean(post.title).slice(0, 100), createTime: post.createTime, lines: linesOf(post).map(print).join(' ') });

/** `moved`: the posts that are new or read differently since they were worked in, oldest first, with the lines nobody has seen. `lost`: the ones GGG took down. */
export function comparePosts(posts, done) {
  const known = new Map(done.map((p) => [p.id, p]));
  const since = done.length ? Math.min(...done.map((p) => Date.parse(p.createTime))) : -Infinity;
  const listed = new Set(posts.map((p) => p.id));
  const moved = posts.flatMap((post) => {
    const [record, old] = [recordOf(post), known.get(post.id)];
    if (old ? old.lines === record.lines : Date.parse(post.createTime) < since) return [];
    const seen = new Set(old?.lines.split(' '));
    const now = new Set(record.lines.split(' '));
    return [{ record, kind: old ? 'edited' : 'new', lines: linesOf(post).filter((l) => !seen.has(print(l))), gone: [...seen].filter((h) => !now.has(h)).length }];
  }).sort((a, b) => Date.parse(a.record.createTime) - Date.parse(b.record.createTime));
  return { moved, lost: done.filter((p) => !listed.has(p.id)) };
}
export const newestOf = (posts) => [...posts].sort((a, b) => Date.parse(b.createTime) - Date.parse(a.createTime))[0];

/** A boss, not a keyword: "Oriana, the Fractured fight". Only right before "fight" or "boss fight", so that it can't hide a real one. */
const BOSS = /\b[A-Z][\w'-]*, the [A-Z]\w+ed(?=(?: boss)? fight\b)/g;
/** The mechanics a piece of text names: by name, by a currency ("Omens of Whittling" too) or by one of their `words`. Not the ones that can't change an answer: half the notes mention a Divine Orb. */
export function namedIn(text, mechanics) {
  const plain = text.replace(BOSS, '');
  const says = (name) => new RegExp(`(?<!\\w)${escaped(name).replace(' of ', 's? of ')}(?:e?s)?(?!\\w)`).test(plain);
  return mechanics.filter((m) => !m.matters.includes('nothing') && [m.name, ...m.items, ...m.words].some(says)).map((m) => m.id);
}
/** A line about which modifiers roll, or how often. The game data doesn't show the second. */
const ODDS = /\bmodifiers?\b.*\b(roll|appear)\b|\b(roll|appear)\b.*\bmodifiers?\b/i;
const rulesOn = (ids, rules) => rules.filter((r) => r.mechanics.some((id) => ids.includes(id))).map((r) => r.id);

// ---- The check inside every answer
const changes = (m) => `${m.lines.length} new line${m.lines.length === 1 ? '' : 's'}, ${m.gone} gone`;
export const namesOf = (ids, mechanics) => some(ids.map((id) => mechanics.find((m) => m.id === id).name));
/** What to call these new or edited posts, the mechanics they name, and whether a line is about which modifiers roll, or how often. */
export function about(moved, mechanics) {
  const lines = moved.flatMap((m) => m.lines);
  return {
    what: moved.map((m) => (m.kind === 'new' ? `${m.record.title} (posted ${clock(Date.parse(m.record.createTime))})` : `an edit to ${m.record.title} (${changes(m)})`)),
    named: namedIn(lines.join('\n'), mechanics), odds: lines.some((l) => ODDS.test(l)),
  };
}

/**
 * What an answer says about patches: `label` for its first line, `warning` when something is new or couldn't be checked, and `late`, the patch whose game text isn't checked yet.
 * `fetching` is what fetchPosts gives. Whatever goes wrong ends up in the warning: it never stops an answer.
 */
export async function patchCheck(fetching, { mechanics, rules }, done = readDone) {
  let known;
  try { known = done(); } catch (e) { return { label: '**not checked for a new patch**', warning: `I couldn't check for a new patch: ${e.message}` }; }
  const last = newestOf(known.posts);
  const late = known.gameData?.waitingFor;
  try {
    const { posts, error } = await fetching;
    if (error) throw new Error(error);
    const { moved, lost } = comparePosts(posts, known.posts);
    const lostLast = lost.some((p) => p.id === last.id);
    if (lostLast && !moved.length) throw new Error(`no longer lists ${last.title}`);
    if (!moved.length) return { label: `checked against ${last.title}${late ? `, **but not yet the game text of ${late}: run node patch.mjs**` : ''}`, late };
    const { what, named, odds } = about(moved, mechanics);
    const rests = rulesOn(named, rules);
    return {
      label: `worked in up to ${last?.title ?? 'nothing yet'}`,
      warning: [
        `Not worked in yet: ${some(what)}.`,
        named.length ? `It names ${namesOf(named, mechanics)}, so anything here that uses those could be wrong.` : "I don't recognise a currency in it, so it needs reading.",
        rests.length && `Rules to recheck: ${some(rests)}.`, odds && 'It also changes which modifiers roll, or how often.', NEWER ?? 'To read it: node patch.mjs.',
        lostLast && `GGG's feed no longer lists ${last.title}.`,
      ].filter(Boolean).join(' '),
    };
  } catch (e) {
    return { label: `last checked against ${last?.title ?? 'no patch post'}`, warning: `I couldn't check for a new patch: GGG's patch feed ${saying(e)}. If there's been one since ${last?.title ?? 'the last check'}, this could be wrong.` };
  }
}

// ---- The command
const mark = (line, mechanics) => { const ids = namedIn(line, mechanics); const tags = [...ids, ...(ODDS.test(line) ? ['ODDS'] : [])]; return `  ${tags.length ? `[${tags.join(', ')}] ` : ''}${line}`; };

/** Whether RePoE's export could still be missing a post's patch. It had 1.0.1 five hours after the notes. A hotfix may never change the text, so two days settles that. */
export function mayLack({ version, at }, post, now) {
  const patch = /^(?:Content Update )?(\d+\.\d+\.\d+)(?: Patch Notes| —)/.exec(post.title)?.[1]; // the big one's notes come out days before it does
  const posted = Date.parse(post.createTime);
  return patch ? version.localeCompare(patch, 'en', { numeric: true }) < 0 : Date.parse(at) < posted + 12 * HOUR && now < posted + 48 * HOUR;
}

/** The lines of a text that the other one hasn't got. A group of modifiers has one line each, and most of them won't have moved. */
export function onlyIn(text, other) {
  const there = new Set(other.split('\n'));
  return text.split('\n').filter((line) => line && !there.has(line)).join('\n         ') || '(nothing)';
}

/** What to do when something moved that the engine keeps its own copy of. */
export function rebuilds(moved) {
  const has = (pattern) => moved.some(([entry]) => pattern.test(entry));
  const run = 'The engine keeps its own copy, so run: npm install, then node build/build-engine.mjs';
  return [
    has(/^mods\/Conquerors/) && `What Bloodvials bring has moved, and with it their odds. ${run}`,
    has(/^mods\/(Jewel|AbyssModJewel|CraftedJewel)/) && `What a jewel can have has moved, and with it the odds. POE2HTC has no jewels, so its updates won't fix that. ${run}. Then compare build/emotions.json with the Path of Building file it names: no export says which emotion gives what.`,
  ].filter(Boolean);
}

/**
 * Everything that isn't in patches.json yet: `posts` as comparePosts gives them, `data` with RePoE's `latest` export and the text that `moved`,
 * `htc` with POE2HTC's modifier data (`moved` if it isn't the one last looked at), and `waitingFor`, the post whose game text RePoE may not
 * have yet. What couldn't be looked at has an `error` in its place.
 */
export async function lookForPatches({ mechanics, rules }, { now = Date.now(), done = readDone() } = {}) {
  const [posts, data, htc] = await Promise.all([
    fetchPosts().then(({ posts, error }) => { if (error) throw new Error(error); return comparePosts(posts, done.posts); }).catch((e) => ({ error: `GGG's patch feed ${saying(e)}` })),
    newestExport().then(async (latest) => ({ latest, moved: done.gameData ? await movedText(done.gameData.commit, latest.commit, watchList(mechanics, rules)) : [] })).catch((e) => ({ error: `RePoE ${saying(e)}` })),
    htcNewest().then((latest) => ({ latest, moved: latest.commit !== done.poe2htc?.commit || latest.patch !== done.poe2htc?.patch })).catch((e) => ({ error: `POE2HTC ${saying(e)}` })),
  ]);
  const waitingFor = data.latest && newestOf([...done.posts, ...(posts.moved ?? []).map((m) => m.record)].filter((p) => mayLack(data.latest, p, now)))?.title;
  return { posts, data, htc, waitingFor };
}

async function show() {
  const mechanics = readMechanics();
  const { rules } = readRules(mechanics);
  const done = readDone();
  const { posts, data, htc, waitingFor } = await lookForPatches({ mechanics, rules }, { done });
  const weights = data.latest ? weightReport(data.latest).catch((e) => [`COULDN'T COMPARE THE WEIGHTS: Craft of Exile's beta or RePoE ${saying(e)}.`]) : ["The weights weren't compared with Craft of Exile's, because that needs RePoE."];
  const last = newestOf(done.posts);
  if (posts.error) console.log(`COULDN'T CHECK THE POSTS: ${posts.error}.`);
  else if (!posts.moved.length && last) console.log(`No new or edited posts since ${last.title} (${clock(Date.parse(last.createTime))}).`);
  if (posts.lost?.length) console.log(`GGG's feed no longer lists ${some(posts.lost.map((p) => p.title))}. --done forgets ${posts.lost.length > 1 ? 'them' : 'it'}.`);
  for (const m of posts.moved ?? []) {
    console.log(`\n${m.kind.toUpperCase()}: ${m.record.title} (${clock(Date.parse(m.record.createTime))})${m.kind === 'edited' ? `, ${changes(m)}` : ''}`);
    for (const line of m.lines) console.log(mark(line, mechanics));
  }
  if (data.error) console.log(`\nCOULDN'T COMPARE THE GAME DATA: ${data.error}.`);
  else if (!done.gameData) console.log(`\nGame data: ${data.latest.version}, with nothing earlier to compare it with.`);
  else console.log(`\nGame data: ${done.gameData.version} to ${data.latest.version}. ${data.moved.length ? `${data.moved.length} texts moved:` : 'No text a rule or mechanic rests on has moved.'}`);
  for (const [entry, before, now] of data.moved ?? []) console.log(`  ${entry}\n    was: ${onlyIn(before, now)}\n    now: ${onlyIn(now, before)}`);

  for (const line of rebuilds(data.moved ?? [])) console.log(`\n${line}`);
  if (htc.moved && done.poe2htc) {
    const lines = await htcChanges(done.poe2htc, htc.latest).catch((e) => { htc.error = `POE2HTC ${saying(e)}`; return []; });
    if (!htc.error) console.log(`\nPOE2HTC CHANGED ITS MODIFIERS, which ours come from. ${lines.length ? 'To take that over: npm install, then node build/build-engine.mjs <its newest commit>.' : 'No weight or tier is different.'}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  }
  if (htc.error) console.log(`\nCOULDN'T LOOK AT POE2HTC'S WEIGHTS: ${htc.error}.`);
  console.log(`\n${(await weights).join('\n')}`);

  const named = namedIn((posts.moved ?? []).flatMap((m) => m.lines).join('\n'), mechanics);
  const owners = textOwners((data.moved ?? []).map(([e]) => e), mechanics, rules);
  const records = [...new Set([...named, ...owners.mechanics])];
  const recheck = [...new Set([...rulesOn(named, rules), ...owners.rules])];
  if (records.length || recheck.length) console.log(`\nRECHECK\n  mechanics.txt: ${records.join(', ') || 'none'}\n  rules.txt: ${recheck.join(', ') || 'none'}\n  Until one has been, set a rule's status to "recheck" and a mechanic's to "changed".`);
  if (posts.moved?.length) console.log('\nLines marked ODDS are about which modifiers roll, or how often. The game data doesn\'t show how often, so read the other lines for it too.');

  if (waitingFor) console.log(`\nRePoE may not have the game text of ${waitingFor} yet, so run this again tomorrow. Until then every answer says so.`);
  const fresh = data.latest && (data.latest.commit !== done.gameData?.commit || waitingFor !== done.gameData?.waitingFor);
  const pending = { posts: (posts.moved ?? []).map((m) => m.record), lost: (posts.lost ?? []).map((p) => p.id), ...(fresh && { gameData: { version: data.latest.version, commit: data.latest.commit, waitingFor } }), ...(htc.moved && !htc.error && { poe2htc: htc.latest }) };
  mkdirSync(join(import.meta.dirname, '.cache'), { recursive: true });
  writeFileSync(SHOWN, JSON.stringify(pending));
  if (pending.posts.length || pending.lost.length || pending.gameData || pending.poe2htc) console.log('\nOnce that\'s worked in: node patch.mjs --done');
  if (posts.error || data.error || htc.error) process.exitCode = 1;
}

/** patches.json with what the last run showed worked in, and only that: a post edited since then still counts as new. */
export function workedIn(done, shown, day) {
  const replaced = new Set([...shown.posts.map((p) => p.id), ...shown.lost]);
  const posts = [...done.posts.filter((p) => !replaced.has(p.id)), ...shown.posts.map(({ lines, ...p }) => ({ ...p, workedIn: day, lines }))].sort((a, b) => Date.parse(a.createTime) - Date.parse(b.createTime));
  return { note: NOTE, gameData: shown.gameData ? { ...shown.gameData, compared: day } : done.gameData, poe2htc: shown.poe2htc ? { ...shown.poe2htc, compared: day } : done.poe2htc, posts };
}
function finish(now = new Date()) {
  if (!existsSync(SHOWN)) throw new Error('Run node patch.mjs first and read what it shows. This marks that as worked in.');
  const shown = JSON.parse(readFileSync(SHOWN, 'utf8'));
  writeFileSync(DONE, `${JSON.stringify(workedIn(readDone(), shown, now.toISOString().slice(0, 10)), null, 1)}\n`);
  rmSync(SHOWN);
  console.log(`Worked in: ${shown.posts.map((p) => p.title).join(', ') || 'no posts'}${shown.gameData ? `, and game data ${shown.gameData.version}` : ''}${shown.poe2htc ? `, and POE2HTC's modifiers for ${shown.poe2htc.patch}` : ''}.`);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--done')) { console.error('Usage: node patch.mjs [--done]'); process.exitCode = 1; }
  else await Promise.resolve(args.length ? finish() : show()).catch((e) => { console.error(e.constructor === Error ? e.message : e); process.exitCode = 1; });
}
