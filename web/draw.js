// The pieces every page is made of. Text only ever goes on the page as text, never as HTML, because it comes from pasted items, price feeds and patch posts.
const SVG = 'http://www.w3.org/2000/svg';

/** An element. `props` are attributes, but for `on` (what to do on an event), `tip` (what hovering says), `side` (where that goes), `share` (how far a result is filled) and `vars` (numbers for the styles). */
export function el(tag, { on = {}, tip, side, share, vars = {}, ...props } = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) if (value !== undefined && value !== false) node.setAttribute(name, value === true ? '' : value);
  for (const [event, act] of Object.entries(on)) node.addEventListener(event, act);
  if (tip) node.dataset.tip = tip;
  if (side) node.dataset.side = side;
  if (share !== undefined) node.style.setProperty('--share', `${share}%`);
  for (const [name, value] of Object.entries(vars)) node.style.setProperty(`--${name}`, value);
  node.append(...kids.flat(Infinity).filter((kid) => kid !== undefined && kid !== false && kid !== ''));
  return node;
}

const drawn = (size, box, paths, label) => {
  const svg = document.createElementNS(SVG, 'svg');
  const all = { width: size, height: size, viewBox: box, fill: 'none', stroke: 'currentColor', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) };
  for (const [name, value] of Object.entries(all)) svg.setAttribute(name, value);
  for (const [d, width] of paths) { const path = document.createElementNS(SVG, 'path'); path.setAttribute('d', d); path.setAttribute('stroke-width', width); svg.append(path); }
  return svg;
};
export const tick = (size = 18) => { const svg = drawn(size, '0 0 18 18', [['M3.5 9.5l3.6 3.6 7.4-8', 2.2]], 'got it'); svg.style.color = 'var(--gain)'; return svg; };
const arrow = () => { const svg = drawn(14, '0 0 14 16', [['M4 2l6 6-6 6', 2]]); svg.style.color = 'var(--dim)'; return svg; };
/** What opens and folds a list. */
export const fold = (isOpen) => drawn(14, '0 0 16 16', [[isOpen ? 'M2 5l6 6 6-6' : 'M5 2l6 6-6 6', 2]]);
export const cross = () => drawn(16, '0 0 16 16', [['M3 3l10 10M13 3L3 13', 2]]);
const undo = () => drawn(16, '0 0 16 16', [['M6 2.500L2.500 6L6 9.500M3 6h6.500a3.800 3.800 0 0 1 0 7.500H6', 1.8]]);
export const lock = (label = 'fractured', size = 16, bow = 'M5.8 8V5.6a3.2 3.2 0 0 1 6.4 0V8') => drawn(size, '0 0 18 18', [['M3.5 8h11v7.5h-11z', 1.8], [bow, 1.8]], label);
const locks = { shut: () => lock('must have', 18), open: () => lock('can give way', 18, 'M5.8 8V4.6a3.2 3.2 0 0 1 6.2-1') };
/** What a white base is drawn as, by what it's for. */
const OUTLINES = {
  boots: 'M8 3h8v11l6 3.2c1 .6 1.5 1.4 1.5 2.6V22H8zM8 18h15', ring: 'M13 9a7 7 0 1 0 .01 0zM10 3h6l2 3-5 4-5-4z', amulet: 'M4 3c1 8 5 11 9 12 4-1 8-4 9-12M13 15l4 4-4 5-4-5z',
  jewel: 'M8 4h10l5 6-10 13L3 10zM3 10h20', armour: 'M8 3l5 3 5-3 5 4-3 5v11H6V12L3 7z', weapon: 'M20 3l3 3-12 12-3-3zM6 13l7 7M9.500 16.500L4 22',
};
let outline = 'armour';
export const drawBasesAs = (name) => { outline = name; };
export const base = (size, name = outline) => { const svg = drawn(size, '0 0 26 26', [[OUTLINES[name], 1.6]]); svg.style.color = 'var(--dim)'; return svg; };
const clipboard = (size) => { const svg = drawn(size, '0 0 26 26', [['M6 6h14v17H6z', 1.6], ['M10 3.500h6v5h-6z', 1.6], ['M10 13h6M10 17h6', 1.6]]); svg.style.color = 'var(--dim)'; return svg; };
export const warning = () => drawn(20, '0 0 20 20', [['M10 2.5l8 14.5H2z', 1.8], ['M10 8v4.2M10 14.2v.6', 1.8]], 'something to know');

/** The picture of a currency, of a base, or of what he copied. */
export const icon = (name, size) => (name === 'base' ? base(size) : name === 'paste' ? clipboard(size) : name ? el('img', { src: `/icons/${name}`, alt: '', width: size, height: size }) : undefined);

/** A sum with its orb: `{ n, unit, sign }`. */
export const money = ({ n, unit, sign = '' }, more) => el('span', { class: `money ${more ?? ''}` }, `${sign}${n}`, el('img', { src: unit === 'div' ? '/divine.png' : '/chaos.png', alt: unit === 'div' ? 'div' : 'chaos' }));

/**
 * The slider under an affix: a notch for each tier it has, the worst at the left. From where it stands to the best that can land is what he'll take, so that's what is lit. `at` is
 * where it stands, `copied` where the item he copied had it, and `tiers` what each notch is, `{ tier, says, far }`, where a `far` one can't land on a base like his. With
 * a `most` a plan may end up anywhere from there down to where it stands. The affix's `words` follow while he drags it, and `set` is called once he lets go.
 */
function slider({ name, at, most, copied, tiers }, words, set) {
  const end = tiers.length - 1;
  const says = el('span', { class: 'tier' });
  const notches = tiers.map((_, i) => el('i', { vars: { at: i / end } }));
  const box = el('input', { id: `tier ${name}`, type: 'range', min: 0, max: end, step: 1, value: at, 'aria-label': tiers[copied].says, on: { input: () => show(Number(box.value)), change: () => set(name, tiers[Number(box.value)].tier) } });
  const line = el('div', { class: 'slider', tip: `The worst tier you'll take. Better ones count too.${most > at ? `\nThe plan aims for anything from T${tiers[most].tier} down to that.` : ''}` }, el('span', { class: 'track' }, el('span', { class: 'notches', 'aria-hidden': 'true' }, notches), box), says);
  const last = tiers.findLastIndex((t) => !t.far);
  const show = (now) => {
    const best = Math.max(now, most ?? now);
    const to = Math.max(now, last);
    const [low, high] = [now, best].map((i) => `T${tiers[i].tier}`);
    words.textContent = tiers[best].says;
    says.textContent = low === high ? low : `${high}–${low}`;
    box.setAttribute('aria-valuetext', low === high ? `${low} or better` : `${high} to ${low}`);
    line.style.setProperty('--at', now / end);
    line.style.setProperty('--to', to / end);
    notches.forEach((notch, i) => notch.setAttribute('class', [tiers[i].far && 'far-off', i === copied && 'copied', i >= now && i <= to && 'on'].filter(Boolean).join(' ')));
  };
  show(at);
  return line;
}

/**
 * The item: its name over its prefixes and its suffixes. `under` is the base's name where the item has one of its own, `toggle` is called with an affix he clicks,
 * to lock it or to have it count, and `leave` with one he lets be anything, or asks for again. `land` is called with one that landed or went, and `set` with one and the lowest tier of it that will do.
 */
export function itemBox({ name, base: under, rarity = 'rare', about, rows }, toggle, leave, land, set) {
  const inside = ({ kind, text, tip, fractured, lock: held, name: key, about: does, counts, safe, was, is }, words) => {
    if (is && land) return el('button', { type: 'button', class: `affix ${kind}`, 'aria-pressed': String(kind === 'got'), tip: `${tip}\nClick it ${kind === 'got' ? "if it's gone" : 'once you have it'}.`, on: { click: () => land(is, kind !== 'got') } }, el('span', {}, text), kind === 'got' && tick());
    if (was && leave) return el('button', { type: 'button', class: 'affix any', 'aria-label': `Ask for ${was.text} again`, tip: `${tip}\nClick to ask for it again.`, on: { click: () => leave(was.name) } }, el('s', {}, was.text), el('span', { class: 'ends' }, text, undo()));
    if (counts !== undefined) return el('button', { type: 'button', class: `affix ${kind}`, 'aria-label': `Count ${text}`, 'aria-pressed': String(counts), tip, on: { click: () => toggle(key) } }, el('span', {}, text), el('span', { class: 'ends' }, safe && el('span', { class: 'gain' }, 'Safe'), fractured && lock(), counts && tick()));
    if (key && toggle) return el('button', { type: 'button', class: `affix ${kind} ${held}`, 'aria-label': `Lock ${text}`, 'aria-pressed': String(held === 'shut'), tip: [does, tip].filter(Boolean).join('\n'), on: { click: () => toggle(key) } }, words, locks[held]());
    return el('div', { class: `affix ${kind} ${held && !key ? held : ''}`, tip: [!key && does, tip].filter(Boolean).join('\n') }, words, held && !key ? locks[held]() : fractured && lock(), kind === 'got' && tick());
  };
  const line = (one) => { const words = el('span', {}, one.text); return el('li', {}, inside(one, words), one.drop && leave && el('button', { type: 'button', class: 'cross', 'aria-label': `Any instead of ${one.text}`, tip: one.drop.tip, side: 'r', on: { click: () => leave(one.drop.name) } }, cross()), one.slide && set && slider(one.slide, words, set)); };
  return el('div', { class: 'item' },
    el('div', { class: `title ${rarity}`, tip: about }, name, under && under !== name && el('small', {}, under)),
    el('div', { class: 'affixes' }, rows.map((side) => el('ul', {}, side.map(line)))));
}

/** What a move is: its pictures, its name and what goes with it. */
export const moveLine = ({ name, plus, icons }, size, note) => [el('span', { class: 'icons' }, icons.map((i) => icon(i, size))), el('span', {}, name, plus && el('small', {}, plus), note && el('small', {}, note))];
/** The next move: its pictures and its name. */
export const stepNext = (next) => el('span', { class: 'next', tip: next?.short && `Next: ${next.name}`, side: 'r' }, arrow(), next ? [next.icons.map((i) => icon(i, next.icons.length > 1 ? 24 : 28)), el('span', {}, next.short ?? next.name)] : 'Finished');

/** A time so far, counted on by the page: 1:05. */
export const clock = (since) => el('span', { class: 'clock', 'data-since': since }, timeFrom(since));
/** How far along the answer for a page is, `far` percent. It's moved on by `moveOn`, without the page being drawn again. */
export const farBar = (place, far = 0) => el('div', { class: 'far', role: 'progressbar', 'aria-label': 'Worked out so far', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': far, 'data-far': place, share: far });
export const moveOn = (bar, far) => { bar.style.setProperty('--share', `${far}%`); bar.setAttribute('aria-valuenow', far); };
export function timeFrom(since) { const s = Math.max(0, Math.round((Date.now() - since) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
