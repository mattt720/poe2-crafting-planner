// The whole plan, a row for each stage: what he does by what he's holding, until something ends it. The row he's on is open, and the others are only pictures.
import { PASTE } from './clip.js';
import { el, icon, lock, money, tick } from './draw.js';

const ROWS = 4; // as many fit the window with two lines each
const colourOf = ({ good }) => (good ? 'gain' : good === false ? 'loss' : undefined);
const said = (words) => el('span', { class: 'said' }, words.map((w, i) => [i > 0 && (w.good && words[i - 1].good ? ' + ' : ' '), el('span', { class: [!w.plain && 'words', colourOf(w)].filter(Boolean).join(' ') }, w.text), w.fractured && lock()]));
const isBad = (e) => e.kind === 'loses' || e.kind === 'base';
const changed = ({ change }) => change && el('b', { class: change.sign === '−' ? 'gain' : 'loss' }, `${change.sign}${change.n}`);
const toGo = (sum) => el('span', { class: 'togo', tip: 'What it takes from here to a finished item, on average.', side: 'r' }, money(sum), ' to go');

/** What ends a row. On the row he's on a click says it happened, and on a later one it shows the way on from there. */
function chip(e, tip, press, more = {}) {
  return el('button', { type: 'button', class: `chip${isBad(e) ? ' bad' : ''}${e.followed ? ' on' : ''}`, tip: [e.about, tip].filter(Boolean).join('\n'), side: 'up', on: { click: press }, ...more }, more.box && el('i', { class: 'tickbox' }), said(e.words), el('small', {}, e.chance), changed(e));
}
const REST = `Something else landed? Paste the item, and the plan goes on from there.\n${PASTE}`;
const others = ({ left, rest }, paste) => (left || rest) && el('button', { type: 'button', class: 'pastes', tip: REST, side: 'up r', on: { click: paste } }, `${left ? `${left} something` : 'Anything'} else: `, el('u', {}, 'paste'));

function untilLine({ ends, ...row }, card, { send, local, field, paste }) {
  const land = (end, each) => { local.set('losing', undefined); field.clear('used'); send('whole', { does: 'land', end, each, card }); };
  const losing = local.get('losing') === card && ends.find((e) => e.each);
  return el('div', { class: 'until' }, el('span', { class: 'dim', tip: losing ? 'Click the one that isn\'t on it any more.' : 'This row goes on until one of these happens.' }, losing ? 'Which one went?' : 'Until'),
    losing ? [losing.each.map(({ each, words, chance }) => el('button', { type: 'button', class: 'chip bad', tip: 'Click it if this is what happened.', side: 'up', on: { click: () => land(losing.end, each) } }, said(words), el('small', {}, chance))), el('button', { type: 'button', class: 'chip', tip: 'Back to what can happen.', side: 'up', on: { click: () => local.set('losing', undefined) } }, 'None')]
      : [ends.map((e) => chip(e, [e.each ? 'Click to say which.' : 'Click it once you have it.', e.below].filter(Boolean).join('\n'), () => (e.each ? local.set('losing', card) : land(e.end, e.only)), { box: true })), others(row, paste)]);
}

const OWN = 14; // % in from each side, for a loop under one column
const loop = (from, to, words, isUnder) => el('div', { class: 'loop', vars: { from: to + 1, to: from + 2, line: isUnder ? 6 : 5, in: `${from === to ? OWN : 50 / (from - to + 1)}%` }, tip: words ? `Round again, about ${words} times.` : 'Round again until something below happens.', side: 'up' }, el('span', {}, '↻ ', words ? `about ${words}` : 'again'));
function column({ column: at, rarity, rest, main, others: more, another, sure, here, could, leads }, { holds, paste }) {
  const who = [el('b', {}, `${rarity}${rest && rarity !== 'White' ? ',' : ''}`), rest && ` ${rest}`];
  const holding = [here ? 'The item in your hand.' : 'When this is what you\'re holding, use what\'s under it.', rest.includes('dead') && 'Dead: taken by something you don\'t want.', rest.includes('closed') && 'Closed mark: desecrated, and not revealed yet.'].filter(Boolean).join('\n');
  return el('div', { class: ['col', here && 'here', leads && 'leads'].filter(Boolean).join(' ') },
    could ? el('button', { type: 'button', class: 'who could', tip: `Your item is one of these ${could} of the time.\nClick it if this is what you're holding.`, on: { click: () => holds(at) } }, who) : el('div', { class: 'who', tip: holding }, who),
    el('div', { class: 'does', tip: main.tip }, el('span', { class: 'icons' }, main.icons.map((i) => icon(i, 44))), el('span', {}, main.name), main.plus && el('small', {}, main.plus)),
    !sure && el('button', { type: 'button', class: 'or', on: { click: paste }, tip: `${more.length ? 'Which of these is right' : 'Another move can be right. Which'} hangs on what else is on it.\nPaste the item to see. ${PASTE}${another ? `\n\nOr ${another}` : ''}` }, more.length > 0 && ['or ', more.map((m) => el('span', { class: 'icons', tip: m.tip }, icon(m.icon, 26)))], !more.length && 'or ', el('u', {}, 'paste')));
}
/** The row he's on. */
function openRow(row, { number: card, first }, tools) {
  return el('section', { class: 'stage now', 'aria-current': 'step' },
    el('header', {}, el('span', { class: 'dot', tip: 'The row you\'re on.' }, row.number), el('h2', { tip: 'Keep going by what you\'re holding, until something below happens.' }, row.name, row.after.length > 0 && el('small', {}, ` after ${row.after.join(', ')}`)), row.loose && el('span', { class: 'dim', tip: 'It\'s on your item, but the plan doesn\'t hold on to it by itself.\nWhat you use next can take it off again.' }, `${row.loose} may go`), first && el('span', { class: 'first', tip: 'Socket it in the base before anything else.' }, 'First', first.icons.map((i) => icon(i, 26)), first.name), toGo(row.toGo)),
    el('div', { class: 'ways', vars: { columns: row.columns.length } }, row.columns.map((c) => column(c, { holds: (at) => tools.send('whole', { does: 'narrow', column: at, card }), paste: tools.paste })), row.columns.map((c) => c.rounds !== undefined && loop(c.column, c.column, c.rounds)), row.back && loop(row.back.from, row.back.to, row.back.rounds, row.columns.some((c) => c.rounds !== undefined && c.column >= row.back.to && c.column <= row.back.from))),
    untilLine(row, card, tools));
}
/** What can come of a later row. Where there are many rows, only what the next one goes on from, and how often it goes wrong, until he asks for the rest. */
function laterEnds(row, card, isBrief, { send, local }) {
  const one = (e) => (e.kind === 'lands' ? chip(e, e.below ?? 'Click to see the way on from this.', () => e.followed || send('whole', { does: 'follow', row: row.row, stage: e.stage, card }), { 'aria-pressed': String(Boolean(e.followed)) })
    : el('span', { class: `chip${isBad(e) ? ' bad' : ''}${e.followed ? ' on' : ''}`, tip: e.about, side: 'up' }, said(e.words), el('small', {}, e.chance), changed(e)));
  if (!isBrief) return row.ends.map(one);
  const more = row.ends.length - 1;
  return [row.ends.filter((e) => e.followed).map(one), more > 0 && el('button', { type: 'button', class: 'chip more', tip: `${row.ends.filter((e) => !e.followed).map((e) => `${e.words.map((w) => w.text).join(' ')} ${e.chance}`).join('\n')}\nClick to see them all.`, side: 'up r', on: { click: () => local.set('all of', row.row) } }, `+${more}`)];
}
/** A later row: its moves in pictures, and what can come of it. */
function closedRow(row, { number: card, isMany }, tools) {
  const isBrief = isMany && tools.local.get('all of') !== row.row;
  const after = row.after.length > 0 && `after ${row.after.join(', ')}`;
  const held = ({ rarity, rest, main, others: more }) => `${rarity}${rest && rarity !== 'White' ? ',' : ''} ${rest}\n${main.tip}${more.length ? `\nOr ${more.map((m) => m.name).join(', ')}.` : ''}`;
  const ends = laterEnds(row, card, isBrief, tools);
  return el('section', { class: 'stage' },
    el('header', { tip: 'What comes next, the way most finished ones go.' }, el('span', { class: 'dot' }, row.number), el('h2', { tip: `What comes next${after ? ` ${after}` : ''}, the way most finished ones go.` }, row.name, !isBrief && after && el('small', {}, ` ${after}`)),
      el('span', { class: 'moves' }, row.moves.map((m, i) => [i > 0 && el('i', {}, '›'), el('span', { class: 'icons', tip: m.of.map(held).join('\n\n') }, icon(m.icon, 28), m.loops && el('i', {}, '↻'))])), isBrief && el('span', { class: 'brief' }, ends), toGo(row.toGo)),
    !isBrief && el('div', { class: 'chips' }, ends));
}
/** Where there are many rows, all that's on the item already is one. */
const doneInOne = (all) => el('section', { class: 'stage done' }, el('header', { tip: 'On your item already.' }, el('span', { class: 'dot' }, tick(16)), el('h2', {}, all.map(({ word, tip }, i) => [i > 0 && ' + ', el('span', { class: 'words gain', tip }, word)]))));
const doneRow = ({ name, word, tip }) => el('section', { class: 'stage done' }, el('header', {}, el('span', { class: 'dot' }, tick(16)), el('h2', { tip }, name, ' ', el('span', { class: 'words gain' }, word))));

/** All of it. While the rows for another item are being worked out, the last ones stay. */
export function wholePlan(move, tools) {
  const { stages, card } = move;
  if (!stages) return el('div', { class: 'stages' });
  const { done, rows, fresh } = stages;
  const isMany = done.length + rows.length > ROWS;
  const now = { number: move.number, first: card?.note ? card : undefined, isMany };
  return el('div', { class: `stages${isMany ? ' many' : ''}${fresh ? '' : ' waits'}` }, isMany && done.length > 1 ? doneInOne(done) : done.map(doneRow), rows.map((row, i) => (i ? closedRow : openRow)(row, now, tools)));
}
