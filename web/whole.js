// The whole plan: a short list for each stage, of what his item can look like and the one thing to use then. The stage he's on is open, and a click opens another.
import { PASTE } from './clip.js';
import { el, icon, lock, money, tick } from './draw.js';

const colourOf = ({ good }) => (good ? 'gain' : good === false ? 'loss' : 'dim');
const toGo = (sum) => el('span', { class: 'togo', tip: 'What it takes from here to a finished item, on average.', side: 'r' }, money(sum), ' to go');

/** What a stage is for: "Get Life or Cold". */
const titleOf = ({ title: { does, ways, more } }) => [does, ways.map((words, i) => [i ? ' or ' : ' ', words.map((w, k) => [k > 0 && ' + ', el('span', { class: 'words' }, w)])]), more > 0 && ` or ${more} more`];
const onIt = (on) => on.length > 0 && el('small', {}, `${on.join(', ')} ${on.length > 1 ? 'are' : 'is'} on`);

/** A line for an item its look isn't enough for: only the item itself can say. `press` pastes it. */
const pasteLine = (looks, press, more) => el(press ? 'button' : 'div', { ...(press && { type: 'button', side: 'up', on: { click: press } }), tip: PASTE, class: `line else${more}` }, looks, el('span', {}, el('u', {}, 'Paste it'), " and I'll say"));

/** One line: what the item looks like, one move, what that does, and what it can land or take. His own item's is lit. With `press` it's one he can click. */
function line({ looks: [rarity, rest], name, plus, icons, does, why, tip, lit, could, paste }, press, asks) {
  if (paste) return pasteLine(el('span', { class: 'looks' }, el('b', {}, rarity), rest && `, ${rest}`, lit && el('em', {}, 'Your item')), press, lit ? ' lit' : could ? ' could' : '');
  const kids = [
    el('span', { class: 'looks' }, el('b', {}, rarity), rest && `, ${rest}`, lit && el('em', {}, 'Your item')),
    el('span', { class: 'use' }, el('span', { class: 'icons' }, icons.map((i) => icon(i, lit ? 44 : 34))), el('span', {}, name, plus && el('small', {}, plus))),
    el('span', { class: 'does' }, does), el('span', { class: 'odds' }, why.slice(0, MOST).map((w) => el('span', { class: colourOf(w), tip: w.tip, side: 'r' }, w.text))),
  ];
  return press && !lit ? el('button', { type: 'button', class: `line${could ? ' could' : ''}`, tip: asks, side: 'up', on: { click: press } }, kids) : el('div', { class: `line${lit ? ' lit' : ''}`, tip }, kids);
}
const MOST = 3; // things a line says it can land or take
const NOTHING_FITS = 'Nothing fits';
const LOOKS_LIKE = 'Click it if your item looks like this now.';


/** What he can say landed or went, by name: every one he wants. */
const landings = (rows, land) => {
  const all = rows.flat().filter((r) => r.is);
  const chip = (r, on) => el('button', { type: 'button', class: `chip${on ? '' : ' bad'}`, tip: on ? 'Click it once you have it.' : "Click it if it's gone.", side: 'up', on: { click: () => land(r.is, on) } }, el('span', { class: on ? 'words gain' : 'words loss' }, on ? r.text : `${r.word} went`));
  return el('div', { class: 'gotit' }, el('span', { class: 'dim', tip: 'It puts your item right without a paste.' }, 'Click it when it lands:'), all.filter((r) => r.kind !== 'got').map((r) => chip(r, true)), all.filter((r) => r.kind === 'got' && !r.fractured).map((r) => chip(r, false)));
};

/** The stage he's on. */
function openStage(stage, { number, rows, eye, listing, loose, first }, { send, paste, land, look }) {
  const press = (l) => () => send('whole', { does: 'line', line: l.line, card: number });
  const how = ['The lit line is your item, with the exact move for it.', eye && `You can also go by the lines alone for a while.\n${eye.text}`, 'If the game refuses a move, use the next line that fits.'].filter(Boolean).join('\n');
  return el('section', { class: 'stage now', 'aria-current': 'step' },
    el('header', {}, el('span', { class: 'dot' }, stage.number), el('h2', { tip: 'This stage is over as soon as one of these is on it.' }, titleOf(stage), ' ', onIt(stage.on)), loose && el('span', { class: 'dim', tip: "It's on your item, but this plan doesn't hold on to it by itself.\nWhat you use next can take it off again." }, `${loose} may go`),
      first && el('span', { class: 'first', tip: 'Socket it in the base before anything else.' }, 'First', first.icons.map((i) => icon(i, 26)), first.name), toGo(stage.toGo)),
    stage.which === 'look' && look(),
    el('div', { class: 'eye' },
      stage.lines.length > 0 && el('p', { class: 'how', tip: how }, stage.which === 'line' ? 'Which one is yours?' : 'Do the line that looks like your item. Then look again.'), eye?.much && el('p', { class: 'amber', tip: 'That comes from using the same line for items that could each have had a better move.\nPaste your item for the exact one.' }, eye.text),
      el('div', { class: 'lines' }, stage.lines.map((l) => line(l, l.paste || l.unmet ? paste : l.line !== undefined && press(l), l.isNew ? 'Click it once you have the new base.' : l.unmet ? PASTE : LOOKS_LIKE)), stage.rest && pasteLine(el('span', { class: 'looks' }, NOTHING_FITS), paste, stage.restCould ? ' could' : '')),
      listing === 'now' ? el('p', { class: 'dim finding', tip: 'It takes some 10 seconds. Your own move is right already.' }, 'Finding the lines for everything else it can look like…') : listing && el('button', { type: 'button', class: 'plain', tip: 'What to use for everything else it can look like. It works the plan out once more, so it takes as long as that did.', side: 'up', on: { click: () => send('whole', { does: 'list' }) } }, 'Show every line'),
      landings(rows, land)));
}
/** A later stage: its moves in pictures, and its lines once he opens it. */
function laterStage(stage, { local }) {
  const hasLines = stage.lines.length > 0 || stage.rest;
  const isOpen = local.get('stage') === stage.row && hasLines;
  const head = [el('span', { class: 'dot' }, stage.number), el('h2', { tip: isOpen || !hasLines ? 'What comes after that.' : undefined }, titleOf(stage), ' ', onIt(stage.on)), !isOpen && el('span', { class: 'moves' }, stage.icons.map((i) => icon(i, 26))), stage.toGo && toGo(stage.toGo)];
  return el('section', { class: 'stage' }, hasLines ? el('button', { type: 'button', class: 'head', 'aria-expanded': String(isOpen), tip: isOpen ? 'Click to close it.' : 'Click to see its lines.', side: 'up', on: { click: () => local.set('stage', isOpen ? undefined : stage.row) } }, head) : el('header', {}, head),
    isOpen && el('div', { class: 'eye' }, el('div', { class: 'lines' }, stage.lines.map((l) => line(l)), stage.rest && pasteLine(el('span', { class: 'looks' }, stage.lines.length ? NOTHING_FITS : 'Anything'), undefined, ''))));
}
/** Everything he has already, in one line. */
const doneStage = (all) => el('section', { class: 'stage done' }, el('header', { tip: 'On your item already.' }, el('span', { class: 'dot' }, tick(16)), el('h2', {}, 'Got ', all.map(({ word, tip, fractured }, i) => [i > 0 && ' + ', el('span', { class: 'words gain', tip }, word), fractured && lock()]))));

/** All of it. While the stages for another item are being worked out, the last ones stay. `land` says an affix came or went, and `look` asks how his item looks where no line can tell. */
export function wholePlan(move, tools) {
  const { stages } = move;
  if (!stages) return el('div', { class: 'stages' });
  const { done, rows: all, fresh, ...more } = stages;
  return el('div', { class: `stages${fresh ? '' : ' waits'}` }, done.length > 0 && doneStage(done), all.map((stage, i) => (i ? laterStage(stage, tools) : openStage(stage, { number: move.number, rows: move.rows, ...more }, tools))));
}
