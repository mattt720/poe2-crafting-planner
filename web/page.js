// Keeps one connection to the program open, draws whatever it says is on the desk, and sends back what he clicks, types and pastes.
import { copiedFor } from './clip.js';
import { drawBasesAs, el, moveOn, timeFrom } from './draw.js';
import { marketPage } from './market.js';
import { vaalPage } from './vaal.js';
import { bar, continuePage, craftPage, footer, materialsPage, movePage, outcomeOf, savedPage, versionsPage, workingFor } from './pages.js';

const KEY = location.hash.slice(1);
const MINE = crypto.randomUUID(); // this window's name, so that the program knows which one says goodbye
const NAME = document.title;
const GONE = 5_000; // ms without the program before the page says it has stopped
const SETTLES = 400; // ms a new card has to be there before a click on it, on Back or on a step counts
const TABS = [
  ['craft', 'Craft', 'Paste an item you want. Get the cheapest way to make it.', ['craft', 'versions', 'move', 'materials', 'vaal']],
  ['continue', 'Continue', 'Stuck halfway? Paste what you have. Get the best route from there.', ['continue']],
  ['market', 'Market trends', 'What sells fast, and what your crafts make.', ['market']],
  ['saved', 'Saved', 'Every craft you saved, by league.', ['saved']]];
const PAGES = { craft: craftPage, versions: versionsPage, move: movePage, materials: materialsPage, vaal: vaalPage, continue: continuePage, market: marketPage, saved: savedPage };
const PASTES = { craft: 'read', versions: 'read', move: 'paste', materials: 'paste', vaal: 'vaalItem', continue: 'hold', market: 'read', saved: 'read' };
const AFRESH = ['reset', 'undo', 'open']; // another craft is on the desk after these, so what was typed for the last one goes
const OTHERS = [...AFRESH, 'again', 'target', 'halfway', 'version']; // and which orb he clicked, after these too: the boxes are for another item
const FINISHED = ['vaal', 'vaalItem']; // and after these another finished item
const [nav, main, foot] = ['nav', 'main', 'foot'].map((id) => document.getElementById(id));

let [state, problem, said, gone, cardFrom, barFrom] = [undefined, undefined, undefined, false, 0, -Infinity];
let [pressed, waits] = [false, false]; // while a button is held down, because a redraw would take it from under the mouse and lose the click
let drawing = false; // while the page is being replaced, which takes the focus from the box he's in
let acts = 0; // how many things he's done here, clicks on a paste too
let working; // which page it's working for, or was until he did something else
const typed = new Map(); // what's in each box, so that a redraw doesn't lose it
const kept = new Map();
const clearOrbs = () => { for (const name of [...kept.keys()]) if (name.startsWith('in ')) kept.delete(name); };
const local = { get: (name) => kept.get(name), set: (name, value) => { kept.set(name, value); draw(); } };

/** Asks the program for something, and gives back its answer. */
async function ask(what, given) {
  const answer = await fetch('/do', { method: 'POST', headers: { 'x-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ what, given }) });
  return answer.status === 403 ? { error: 'This window is from an earlier run. Close it and open the planner again.' } : answer.json();
}
/** The same for what changes the page. What's wrong with the asking goes above it. */
async function send(what, given = {}) {
  if ((['pick', 'look', 'back', 'step'].includes(what) || given.does === 'line' || given.does === 'affix') && performance.now() - cardFrom < SETTLES) return; // the second click of a double one lands on the next card
  if (what === 'reset' || what === 'undo') { if (performance.now() - barFrom < SETTLES) return; barFrom = performance.now(); } // and here on the button that takes its place
  acts += 1;
  document.body.classList.remove('reading'); // whatever it was reading is dropped
  working = undefined;
  if (AFRESH.includes(what)) { typed.clear(); for (const name of ['pricing', 'spending']) kept.delete(name); }
  if (OTHERS.includes(what)) clearOrbs();
  if (FINISHED.includes(what)) for (const name of ['worth', 'good', 'orb']) { typed.delete(`vaal ${name}`); kept.delete(`in vaal ${name}`); }
  try {
    const { error, said: news } = await ask(what, given);
    if (error || error !== problem || news !== said) { [problem, said] = [error, news]; draw(); } // the same one again too: what he typed is still in the box
  } catch { gone = true; draw(); }
}

const textIn = (box) => (box.validity.badInput ? 'no number' : box.value); // where he types something else the box itself says it's empty, and empty takes a price away
/** A box for a number. `enter` is called with what's in it on Enter, and keeps it there if that gives back false, `leave` when he clicks away after changing it, `drop` on Escape, and `live` redraws as he types. */
function field(name, { value, label, enter, leave, drop, live, focus }) {
  const now = typed.get(name) ?? value ?? '';
  const box = el('input', { id: `box ${name}`, type: 'number', min: 0, step: 'any', 'aria-label': label, autofocus: focus, on: {
    input: (e) => { typed.set(name, textIn(e.target)); if (live) draw(); },
    keydown: (e) => { if (e.key === 'Enter' && enter && enter(textIn(e.target)) !== false) typed.delete(name); if (e.key === 'Escape' && drop) { typed.delete(name); drop(); } }, // in that order, because it can read the other boxes too
    ...((leave || drop) && { blur: (e) => {
      if (drawing || document.activeElement === e.target) return; // a redraw, or he's gone to another window and will be back
      if (pressed && e.target.parentElement.contains(e.relatedTarget)) return; // he's clicking the orb beside it, so he isn't done
      if (typed.delete(name)) leave?.(textIn(e.target)); else drop?.();
    } }),
  } });
  box.value = now;
  return box;
}
field.of = (name, otherwise) => typed.get(name) ?? otherwise ?? '';
field.clear = (name) => typed.delete(name);

const isItem = (text) => /^\s*(Item Class|Rarity):/m.test(text);
const pasteText = (text) => { document.activeElement?.blur(); typed.delete('used'); if (state.craft.item) { typed.delete('base'); typed.delete('item level'); if (state.view !== 'continue') clearOrbs(); } return send(state.view === 'continue' && !state.resume.crafts.length ? 'read' : PASTES[state.view], { text }); }; // with no target yet, that's what it is
async function paste() {
  acts += 1;
  let got;
  document.body.classList.add('reading');
  try { got = await copiedFor(ask, () => acts); } catch { gone = true; draw(); return; } finally { document.body.classList.remove('reading'); }
  if (got.error) { problem = got.error; draw(); } else if (got.text !== undefined) await pasteText(got.text);
}
document.addEventListener('paste', (e) => {
  const text = e.clipboardData.getData('text');
  if (!state || (e.target.tagName === 'INPUT' && !isItem(text))) return;
  e.preventDefault();
  pasteText(text);
});

/** The window's name, which he sees on the taskbar from the game. */
function sayOnTaskbar() {
  const on = workingFor(state);
  working = on ?? working;
  document.title = gone ? 'Stopped' : on ? `Working… ${state[on].far ?? 0}%` : working ? outcomeOf(state, working) : NAME;
}
/** How far the line of steps has to be moved for the one he's on to be in the middle of it, or as near as it goes. */
function middleOf(trail) {
  const [on] = trail.querySelectorAll('.now');
  return on ? on.offsetLeft - trail.offsetLeft - (trail.clientWidth - on.offsetWidth) / 2 : trail.scrollWidth;
}
function draw() {
  if (pressed) { waits = true; return; }
  if (!state) { if (problem) main.replaceChildren(el('p', { class: 'problem', role: 'alert' }, problem)); return; }
  const active = document.activeElement?.id;
  drawBasesAs(state.outline);
  sayOnTaskbar();
  nav.replaceChildren(...TABS.map(([view, name, tip, over]) => el('button', { type: 'button', tip, 'aria-current': over.includes(state.view) ? 'page' : undefined, on: { click: () => send('see', { view: over.includes(state.view) && state.view !== 'craft' ? view : view === 'craft' ? lastCraft() : view }) } }, name)), ...bar(state.acts, send));
  const ended = gone && el('p', { class: 'problem', role: 'alert' }, 'The planner has stopped. Close this window and open it again from the icon.');
  const page = [ended, problem && el('p', { class: 'problem', role: 'alert' }, problem), said && el('p', { class: 'said', role: 'status' }, said), ...PAGES[state.view](state, { send, field, paste, local })].filter(Boolean);
  const before = main.querySelector('.trail');
  const [card, left] = [before?.dataset.card, before?.scrollLeft];
  drawing = true;
  main.replaceChildren(...page);
  drawing = false;
  const trail = main.querySelector('.trail');
  if (trail) trail.scrollLeft = trail.dataset.card === card ? left : middleOf(trail);
  foot.replaceChildren(...footer(state.foot, send).flat().filter(Boolean));
  const box = active ? document.getElementById(active) : main.querySelector('[autofocus]');
  if (box) { box.focus(); if (!active) box.select(); }
}
const released = () => { pressed = false; if (waits) { waits = false; draw(); } };
document.addEventListener('pointerdown', (e) => { pressed = Boolean(e.target.closest?.('button, [type=range]')); }, true);
window.addEventListener('click', released); // after whatever the button itself does
for (const [from, done] of [[document, 'pointerup'], [document, 'pointercancel'], [window, 'blur']]) from.addEventListener(done, () => setTimeout(released)); // let go of somewhere else, so there's no click. Not caught on the way down: a box losing focus is a blur too, and that comes with the button still held

// The line of steps goes sideways, and a mouse wheel only up and down.
document.addEventListener('wheel', (e) => { const trail = e.target.closest?.('.trail'); if (trail && !e.shiftKey && trail.scrollWidth > trail.clientWidth) { trail.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

// A click changes what's under the mouse, so whatever that says waits until he moves it.
let at;
document.addEventListener('click', (e) => { at = [e.clientX, e.clientY]; document.body.classList.add('clicked'); }, true);
document.addEventListener('pointermove', (e) => { if (at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 4) { at = undefined; document.body.classList.remove('clicked'); } });

/** Back to where the craft was: the move he's on, or the plan. */
const lastCraft = () => (state.move ? 'move' : state.versions ? 'versions' : 'craft');

setInterval(() => { for (const clock of document.querySelectorAll('[data-since]')) clock.textContent = timeFrom(Number(clock.dataset.since)); }, 1000);

const live = new EventSource(`/live?key=${encodeURIComponent(KEY)}&name=${MINE}`);
let quiet;
live.onmessage = (e) => {
  clearTimeout(quiet);
  const before = state?.move?.number;
  [gone, state] = [false, JSON.parse(e.data)];
  if (state.move?.number !== before) cardFrom = performance.now();
  draw();
};
live.addEventListener('far', (e) => {
  const { place, percent } = JSON.parse(e.data);
  if (!state?.[place]?.since) return;
  state = { ...state, [place]: { ...state[place], far: percent } };
  for (const bar of document.querySelectorAll(`[data-far="${place}"]`)) moveOn(bar, percent); // and nothing else, so what he's typing in stays as it is
  sayOnTaskbar();
});
live.addEventListener('broke', (e) => { clearTimeout(quiet); [gone, problem] = [false, JSON.parse(e.data)]; draw(); });
window.addEventListener('pagehide', () => navigator.sendBeacon(`/do?key=${encodeURIComponent(KEY)}`, JSON.stringify({ what: 'bye', given: { name: MINE } }))); // closed with the X, so the program can go too
live.addEventListener('elsewhere', () => { live.close(); window.close(); });
live.onerror = () => { clearTimeout(quiet); quiet = setTimeout(() => { gone = true; draw(); }, GONE); };

// What goes wrong in here nobody would hear of, so the log does. A few times, because one fault can come back with everything that's drawn.
let faults = 0;
const broke = (e) => { faults += 1; if (faults <= 5) fetch('/do', { method: 'POST', headers: { 'x-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify({ what: 'broke', given: { where: String((e.reason ?? e.error)?.stack ?? e.message).slice(0, 2000) } }) }).catch(() => {}); };
window.addEventListener('error', broke);
window.addEventListener('unhandledrejection', broke);
