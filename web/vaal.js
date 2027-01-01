// The Vaal Orb page: what one could do to a finished item, and whether it pays.
import { el, icon, itemBox, money, warning } from './draw.js';
import { askBox, blank, orb, pasteButton, priceBox, row, title, wrong } from './pages.js';

const PASTE = 'Press Ctrl+Alt+C on the finished item in game, then click here or press Ctrl+V.';
const UP = 'up wide'; // the last row, so there's no room under it
const ALL = 'It rerolls junk too, so I need everything on the item.';

const line = ({ chance, text, keeps, good, tip }) => el('li', { tip, tabindex: 0 }, el('strong', {}, chance), el('span', { class: good === undefined ? 'amber' : good ? 'gain' : 'loss' }, text), keeps && el('span', { class: good ? 'dim' : 'loss' }, keeps));

/** His two prices and what they come to, or nothing where no price could say. */
function prices({ worth, worthIn, good, goodIn, goodName, isLess, breaksEven, profit }, box) {
  return [
    row('Sells now', 'What it sells for as it is.', box('worth', 'Sells now', { n: worth, unit: worthIn })),
    row(goodName, `What the same item sells for ${goodName.toLowerCase()}.`, el('span', { class: 'beside' }, box('good', goodName, { n: good, unit: goodIn }, isLess),
      breaksEven && el('span', { tip: breaksEven.tip, class: breaksEven.ifOne ? 'amber' : 'dim' }, 'needs over ', money(breaksEven.over), breaksEven.ifOne && ', if it adds one'))),
    profit && el('div', { class: 'set' }, el('span', { tip: profit.tip, side: UP }, 'Profit'), el('span', { class: 'beside', tip: profit.tip, side: UP }, verdictOf(profit))),
  ];
}
function verdictOf({ n, unit, sign, verdict, atBest }) {
  if (verdict === 'maybe') return el('span', { class: 'amber' }, 'Only if it adds one often enough');
  const sum = money({ n, unit, sign }, verdict === 'close' ? 'amber' : sign === '−' ? 'loss' : 'gain');
  if (atBest) return [el('span', { class: 'dim' }, 'at best'), sum];
  return verdict === 'close' ? [sum, el('span', { class: 'amber' }, 'too close')] : sum;
}

export function vaalPage({ vaal }, tools) {
  const { send, field, paste } = tools;
  const { page, item, asks, error, isCorrupted, keeps, marks, lines, orb: cost, needsOrb, typed, noPrices } = vaal;
  const put = (name) => (price) => { send('vaalPrice', { name, price }); };
  const box = (name, label, value, asking) => priceBox(`vaal ${name}`, value, { label, asking, enter: put(name), leave: put(name), atOnce: true }, tools);
  const back = page && el('button', { type: 'button', class: 'plain', side: 'up', tip: page === 'move' ? 'To the craft.' : 'To Continue.', on: { click: () => send('see', { view: page }) } }, 'Back');
  return [title('Vaal Orb'), el('div', { class: 'columns' },
    el('div', { class: 'stack tight', 'data-wide': '1' }, item ? itemBox(item, (affix) => send('vaalCounts', { affix })) : !asks && blank(paste, `${ALL}\n${PASTE}`, 'Ctrl+Alt+C'), asks && askBox(asks, 'vaal', tools), wrong(error),
      el('div', { class: 'acts' }, (item || asks) && pasteButton(paste, PASTE), back)),
    el('div', { class: 'stack', 'data-wide': '2' },
      el('div', { class: 'move' }, el('span', { class: 'icons' }, icon('vaal-orb.png', 60)), el('div', { tip: 'It works once. A Corrupted item takes no more crafting.' }, el('h2', {}, 'Vaal Orb'), el('div', { class: 'plus' }, 'Do this last')), cost && el('span', { tip: 'What one costs.', side: 'r' }, money(cost))),
      isCorrupted && el('p', { class: 'dim', tip: 'A Corrupted item takes no more crafting.' }, 'Corrupted. Nothing more to do.'),
      item && [
        el('ul', { class: 'figures' }, el('li', { tip: keeps.tip }, el('span', {}, 'Keeps all'), el('span', { class: 'money' }, keeps.says), el('span', { class: 'mark', tabindex: 0, tip: marks.join('\n\n'), side: 'r wide' }, warning()))),
        el('ul', { class: 'four' }, lines.map(line)),
        !noPrices && el('div', { class: 'pays' }, needsOrb && row('Vaal Orb', "There's no price for it right now.", el('label', { class: `box${typed ? '' : ' asking'}` }, field('vaal orb', { value: typed, label: 'Vaal Orb, in chaos', enter: put('orb'), leave: put('orb') }), orb('chaos'))), prices(vaal, box))]))];
}
