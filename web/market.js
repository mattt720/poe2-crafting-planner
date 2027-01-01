// Market trends: what sells, what his own crafts make, and what the materials did in a week.
import { base, el, icon, money, warning } from './draw.js';
import { makes, priceBox, SELLS } from './pages.js';

const FEW = 10; // rows until he asks for more
const SVG = 'http://www.w3.org/2000/svg';
const picks = (chosen, choices, pick) => el('div', { class: 'picks' }, choices.map(([value, name, tip, side]) => el('button', { type: 'button', 'aria-pressed': String(value === chosen), tip, side, on: { click: () => pick(value) } }, name)));

/** A line through these numbers, as wide as its box. */
function trace(points) {
  const [low, high] = [Math.min(...points), Math.max(...points)];
  const svg = document.createElementNS(SVG, 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
  const line = document.createElementNS(SVG, 'polyline');
  line.setAttribute('points', points.map((p, i) => `${(100 * i) / (points.length - 1)},${high === low ? 15 : 27 - (24 * (p - low)) / (high - low)}`).join(' '));
  svg.append(line);
  return svg;
}

const BUDGET = 'What you have to spend. Hides everything that sells for more.\nEmpty it to see it all.';
function asks({ by, kind, budget, budgetIn, canProfit }, tools) {
  const { send } = tools;
  const spend = (value) => send('trend', { budget: value });
  return el('div', { class: 'market-asks' },
    priceBox('trend budget', { n: budget, unit: budgetIn }, { tip: BUDGET, lead: el('span', { class: 'dim' }, 'Budget'), label: 'Budget', atOnce: true, enter: (value) => { spend(value); return false; }, leave: spend }, tools),
    picks(by, [['hot', 'Hot', 'Speed and price together: the div that changes hands in a day.'], ['fast', 'Fast', 'Most sold in a day.'], ...(canProfit ? [['profit', 'Profit', 'Your saved crafts, the one that makes most first.']] : [])], (to) => send('trend', { by: to })),
    picks(kind, [['all', 'All', 'Every kind of item.'], ['armour', 'Armour', 'Boots, gloves, helmets, body armours and shields.'], ['jewellery', 'Jewellery', 'Rings, amulets and belts.', 'r'], ['jewels', 'Jewels', 'Rubies, emeralds and sapphires.', 'r'], ['weapons', 'Weapons', 'Every weapon, quiver and focus.', 'r']], (to) => send('trend', { kind: to })));
}

const heads = ({ canProfit, day }) => el('div', { class: 'sale heads' }, el('span', { tip: 'The base. Click one for more.' }, 'Item'), el('span', { tip: `How many left the market in a day, on average.\n${day ? `poe2fun.com's guess of ${day}` : 'A guess'}, from listings that vanish.`, side: 'r' }, 'Sold / day'),
  el('span', { tip: 'The middle asking price of the ones that went.\nEmpty where they have none, or it\'s over your budget.', side: 'r' }, 'Sells'), el('span', { class: 'most', tip: 'The price band with the most sales, in div.', side: 'r' }, 'Most at'), canProfit && el('span', { tip: 'What your best saved craft of it makes.', side: 'r' }, 'Profit'));
const none = () => el('span', { class: 'dim' }, '–');
const sale = (r, canProfit, send) => el('li', {}, el('button', { type: 'button', id: `sale ${r.name}`, class: 'sale', 'aria-pressed': String(r.on), tip: r.about, on: { click: () => send('trend', { on: r.name }) } },
  el('span', { class: 'name' }, base(26, r.outline), r.name), r.sold ? el('strong', {}, r.sold) : none(), r.median ? money(r.median) : none(), el('span', { class: 'dim most' }, r.most ?? '–'), canProfit && el('span', { class: 'makes' }, r.profit && makes(r.profit))));

/** The base he clicked: at which prices it sells, what's on it, and his own crafts of it. */
function chosenBox({ name, about, outline, bands, often, crafts }, tools) {
  const { send } = tools;
  return el('section', { class: 'stack stays', 'data-wide': '1', 'aria-label': name },
    el('div', { class: 'item' }, el('div', { class: 'title rare', tip: about }, name), often && el('ul', { class: 'affixes', tip: 'The affixes seen most on ones sold for 1 to 5 div, and on how many.' }, often.map(({ what, n }) => el('li', { class: 'affix' }, el('span', {}, what), el('small', { class: 'dim' }, String(n)))))),
    bands.length > 0 && el('ul', { class: 'panel bands' }, bands.map((b) => el('li', { class: b.over ? 'over' : undefined, tip: b.tip, side: 'r' }, el('span', { class: 'dim' }, b.says), el('span', { class: 'bar-of', share: b.share }), el('strong', {}, String(b.n))))),
    crafts.length > 0 && el('ul', { class: 'panel his' }, crafts.map((c) => el('li', {},
      el('button', { type: 'button', class: 'name', tip: 'Open it.', on: { click: () => send('open', { id: c.id }) } }, base(22, outline), el('span', {}, c.name)),
      el('span', { tip: `What it costs you on average.\nBy the prices of ${c.day}.`, side: 'up' }, el('small', { class: 'dim' }, c.bound ? `Costs ${c.bound.toLowerCase()}` : 'Costs'), money(c.costs, c.old ? 'amber' : undefined)),
      priceBox(`sells ${c.id}`, { n: c.sells, unit: c.sellsIn }, { old: c.typed?.old, tip: SELLS(c.typed), side: 'up', lead: el('small', { class: 'dim' }, 'Sells'), label: `${c.name} sells for,`, atOnce: true, enter: (div) => send('sellsFor', { id: c.id, div }), leave: (div) => send('sellsFor', { id: c.id, div }) }, tools),
      c.profit && el('span', { tip: 'What it sells for, less what it costs.', side: 'up r' }, makes(c.profit))))),
    el('button', { type: 'button', class: 'plain', side: 'up', tip: 'Opens the trade site on these. Copy one you like and paste it here to craft it.', on: { click: () => send('buy') } }, 'Look at them on trade'));
}

const moveOf = (m) => el('li', { class: 'mover', side: 'up', tip: `${m.chaos} chaos now.\n${m.up ? 'Up' : 'Down'} ${m.by}% since ${m.since}, counted in div.` }, icon(m.icon, 34), el('span', {}, m.name, money({ n: m.chaos, unit: 'chaos' })), el('span', {}, trace(m.line), el('small', { class: m.up ? 'loss' : 'gain' }, `${m.up ? '▲' : '▼'} ${m.by}%`)));

export function marketPage({ market }, tools) {
  const { rows, chosen, moved, waiting, marks, canProfit, notHere } = market;
  const { local, send } = tools;
  const isLong = local.get('every sale');
  const more = rows.length - FEW;
  const said = marks.length > 0 && el('span', { class: 'mark', tabindex: 0, side: 'wide', tip: marks.join('\n\n') }, warning());
  const nothing = notHere ? el('p', { class: 'dim', tip: notHere }, "What sells isn't in this copy") : !rows.length && el('p', { class: 'dim', tip: waiting ? 'Read once a day, when you open this page.' : 'Raise the budget, or pick another kind.' }, waiting ? 'Reading what sells…' : marks.length ? 'Nothing to show' : 'Nothing sells for that');
  return [el('h1', { class: 'hidden' }, 'Market trends'), (rows.length > 0 || !notHere) && asks(market, tools),
    el('div', { class: 'columns' }, el('div', { class: 'sales', 'data-wide': '2' }, (rows.length > 0 || !notHere) && heads(market), said, nothing, el('ul', {}, (isLong ? rows : rows.slice(0, FEW)).map((r) => sale(r, canProfit, send))), more > 0 && el('button', { type: 'button', class: 'sale more', tip: isLong ? 'Only the first ones.' : 'The ones that come after these.', side: 'up', on: { click: () => local.set('every sale', !isLong) } }, isLong ? 'Fewer' : `${more} more`)), chosen && chosenBox(chosen, tools)),
    ...(moved?.length ? [el('h2', { class: 'under', tip: 'The crafting materials that moved most in a week.' }, 'Materials'), el('ul', { class: 'movers' }, moved.map(moveOf))] : [])];
}
