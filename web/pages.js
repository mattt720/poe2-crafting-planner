// The pages, each drawn from what the program says is on the desk. `send` asks it for something, and `field` is a box that keeps what's typed in it.
import { PASTE } from './clip.js';
import { wholePlan } from './whole.js';
import { base, clock, cross, el, farBar, fold, icon, itemBox, money, moveLine, stepNext, tick, warning } from './draw.js';

const COPY = 'Copy an item in game or on poe.ninja, then click here or press Ctrl+V.';
export const title = (text) => el('h1', { class: 'hidden' }, text);
const picks = (chosen, choices, pick, more = '') => el('div', { class: `picks ${more}` }, choices.map(([value, name, tip, side]) => el('button', { type: 'button', 'aria-pressed': String(value === chosen), tip, side, on: { click: () => pick(value) } }, name)));
export const row = (name, tip, ...rest) => el('div', { class: 'set' }, el('span', { tip }, name), ...rest);
export const orb = (unit) => el('img', { src: unit === 'chaos' ? '/chaos.png' : '/divine.png', alt: unit === 'chaos' ? 'chaos' : 'div', width: 22, height: 22 });

const OTHER = { div: 'chaos', chaos: 'div' };
/** Which one a box is in: what he clicked, for as long as the price under it is the one he clicked it on. */
const unitOf = (name, { n, unit = 'div' }, { local }) => { const his = local.get(`in ${name}`); return his?.on === `${n} ${unit}` ? his.unit : unit; };
const inUnit = (value, unit) => (value !== '' && unit === 'chaos' ? `${value}c` : value);
/**
 * A box for what he pays or gets, in div or in chaos: a click on the orb beside it says which. `typed` is what he gave before, `{ n, unit }`. What it gives back
 * is a number of div, or "130c". `atOnce` is for one that's kept as soon as he leaves it: then a click on the orb keeps it too.
 */
export function priceBox(name, { n, unit } = {}, { lead, tip, side, asking, old, label, enter, leave, atOnce, ...how }, tools) {
  const { field, local } = tools;
  const now = unitOf(name, { n, unit }, tools);
  const box = field(name, { value: n, label: `${label} in ${now}`, enter: enter && ((value) => enter(inUnit(value, now))), leave: leave && ((value) => leave(inUnit(value, now))), ...how });
  const flip = () => {
    local.set(`in ${name}`, { on: `${n} ${unit ?? 'div'}`, unit: OTHER[now] });
    if (atOnce && box.value !== '') { enter(inUnit(box.value, OTHER[now])); field.clear(name); }
    document.getElementById(box.id)?.focus();
  };
  const isOther = now !== (unit ?? 'div') && n !== undefined && !atOnce;
  return el('label', { class: `box${asking || isOther ? ' asking' : ''}${old ? ' old' : ''}`, tip, side }, lead, box, el('button', { type: 'button', class: 'orb', 'aria-label': `In ${now}. Change to ${OTHER[now]}`, tip: `In ${now}. Click for ${OTHER[now]}.`, side: 'r', on: { click: flip } }, orb(now)));
}
/** What's in it now, typed or not, the same way. */
priceBox.of = (name, typed = {}, tools) => inUnit(tools.field.of(name, typed.n), unitOf(name, typed, tools));

/** What a line could be, or which level the item is, where the text doesn't say. And whether a `lower` tier will do, where his item can't roll what he wants. */
export function askBox({ lines, noLevel, lower }, place, { send, field }) {
  const choose = (what) => send('choose', { place, ...what });
  if (lower) return el('div', { class: 'asks' }, el('span', { class: 'words', tip: 'Your target needs a better tier than this base can roll.' }, `Item level ${lower.level} can't roll all you want.`), el('button', { type: 'button', class: 'plain asked', tip: `Plans this one for the best it can roll. Your saved craft stays as it is.\nUsing bases like this every time? Set Item level on Craft to ${lower.level} and it won't ask.`, on: { click: () => choose({ lower: true }) } }, `Take ${lower.says.join(' and ')}`));
  return el('div', { class: 'asks' },
    lines.map(({ key, line, options }) => [el('span', { class: 'words', tip: 'This line could be more than one thing. Hold Alt on the item in game to see which.' }, line), el('div', { class: 'picks' }, options.map(({ says }, option) => el('button', { type: 'button', tip: 'Reads that line as this one.', on: { click: () => choose({ line: key, option }) } }, says)))]),
    noLevel && row('Item level', "The text doesn't say. 82 lets every tier roll.", el('span', { class: 'box asking' }, field('level', { value: 82, label: 'Item level', enter: (value) => choose({ level: value }) }), el('button', { type: 'button', class: 'plain', tip: 'Reads the item at that level.', on: { click: () => choose({ level: field.of('level', 82) }) } }, 'OK'))));
}
export const wrong = (text) => text && el('p', { class: 'problem', role: 'alert' }, text);
export const blank = (paste, tip, from, name = 'Paste your item') => el('button', { type: 'button', class: 'blank', tip, on: { click: paste } }, el('strong', {}, name), el('span', { class: 'dim' }, el('kbd', {}, from), ' in game, ', el('kbd', {}, 'Ctrl+V'), ' here'));
export const pasteButton = (paste, tip, name = 'Paste item', kind = 'plain') => el('button', { type: 'button', class: kind, tip, side: 'up', on: { click: paste } }, name);

/** What's at the end of the bar on every page of a craft: Save, and Reset or its Undo. */
export const bar = ({ save, reset, undo }, send) => [el('span', { class: 'bar' },
  save && el('button', { type: 'button', disabled: save === 'saved', side: 'r', tip: save === 'saved' ? "It's under Saved, and kept up to date." : 'Keeps this craft and its plan under Saved.', on: { click: () => send('save') } }, save === 'saved' ? 'Saved' : 'Save'),
  undo ? el('button', { type: 'button', side: 'r', tip: 'Puts back what you just reset.', on: { click: () => send('undo') } }, 'Undo')
    : reset && el('button', { type: 'button', side: 'r', tip: 'Stops, and clears this for the next item. Your settings stay.', on: { click: () => send('reset') } }, 'Reset'))];
/** For a plan whose prices are old. */
const anewButton = (send, kind = 'plain old') => el('button', { type: 'button', class: kind, tip: "At today's prices. It takes as long as the first time.", side: 'up', on: { click: () => send('anew') } }, 'Work it out again');

// ---- Craft
const TIMES = [['cheapest', 'Cheapest', 'Every base it takes, for crafting to sell.'], ['quicker', 'Quicker', 'Pays a little more where that saves time.\nAt most 1% of the cost for every 3% of the time.\nIt makes two plans, so the answer takes twice as long.', 'r'], ['few', 'Few bases', 'Usually fewer bases, often for a lot more.\nNot a surer craft: the luck moves from the base to the item.\nIt makes two plans, so the answer takes twice as long.', 'r']];
const BUDGET = 'The most you want to spend, bad luck included.\n80% of crafts finish under it.';
const LEVEL = 'The item level of the bases you use.\nOn a lower one the best tiers can\'t roll, and the sliders follow.';
/** The item levels where a white base is as good or better, which looks for one. */
const whiteLevel = ({ levels, link }, send) => { const [name, says] = levels ? [`Find ${levels}`, 'On these, what you want is as easy to get as on yours, or easier.'] : ['Find one', 'The same can roll at every item level.']; return link ? el('button', { type: 'button', class: 'edit level', tip: `${says}\nClick to look for a white one on trade.`, on: { click: () => send('buy') } }, name) : el('small', { class: 'level', tip: says }, name); };
export function craftPage({ craft }, tools) {
  const { send, field, paste } = tools;
  const { item, asks, error, settings, white, hasSocket, lower, base, baseIn = 'chaos', baseAge, budget, budgetIn, needs } = craft;
  const [paid, most] = [{ n: base, unit: baseIn }, { n: budget, unit: budgetIn }];
  const setLevel = (level) => send('level', { level });
  const isOld = baseAge?.old && field.of('base', base) === base;
  const [close, isExact] = ['close', 'exact'].map((how) => settings.how === how);
  const priced = () => ready && send('solve', { base: priceBox.of('base', paid, tools), budget: close ? priceBox.of('budget', most, tools) : undefined, prices: Object.fromEntries(needs.map((name) => [name, field.of(`price ${name}`)])) });
  const each = isExact ? '' : '\nThat is for one version, and this prices several.';
  const ready = item && Number(field.of('base', base)) > 0 && (!close || Number(field.of('budget', budget)) > 0) && needs.every((name) => Number(field.of(`price ${name}`)) > 0);
  return [title('Craft'), el('div', { class: 'craft' },
    el('div', { class: 'stack tight' }, item ? itemBox(item, (name) => send('lock', { name }), (name) => send('any', { name }), undefined, (name, tier) => send('tier', { name, tier })) : !asks && blank(paste, COPY, 'Ctrl+C'), asks && askBox(asks, 'craft', tools), wrong(error), lower && picks(lower.now, [isExact ? ['copied', 'As copied', 'Puts every slider back.'] : ['copied', 'Up to 2 lower', 'Puts every slider back: two tiers under what you copied.\nA locked one stays as copied.'], ['lower', 'T2 at worst', 'Takes T2 of everything you copied at T1.\nT1 still counts when it lands.', 'r']], (to) => send('tiers', { tier: to === 'lower' ? 2 : undefined }), 'wide'), (item || asks || error) && pasteButton(paste, COPY)),
    el('div', { class: 'stack' },
      picks(settings.how, [['exact', '1:1', 'Everything you pasted, at your tiers or better, less what you crossed off.'], ['close', 'Closest match', 'The closest item I can find under your budget.'], ['value', 'Cost / value', 'The most item for the least money.', 'r']], (how) => send('settings', { how }), 'wide'),
      close && row('Budget', BUDGET, priceBox('budget', most, { tip: BUDGET, asking: item && !(field.of('budget', budget) > 0), label: 'Budget', live: true, enter: priced }, tools)),
      white && row('Item level', LEVEL, el('div', { class: 'beside' }, el('span', { class: 'box', tip: LEVEL }, field('item level', { value: white.level, label: 'Item level of your bases', enter: setLevel, leave: setLevel })), whiteLevel(white, send))), // that isn't in the box, or a click on it would leave what he typed unsaid
      white?.easier && el('div', { class: 'set below' }, el('span', { tip: 'From there on better tiers of what you want can land too, and they count.\nIt can cost a lot less to craft. Plan both if you\'re not sure.' }, `Easier from item level ${white.easier}`)),
      row('White base', ['What one clean base costs you.', isOld && baseAge.says].filter(Boolean).join('\n'), priceBox('base', paid, { asking: item && (isOld || !(field.of('base', base) > 0)), label: 'White base', live: true, enter: priced }, tools)),
      needs.map((name) => row(name, "The plan needs this and there's no price for it right now.", el('label', { class: 'box asking' }, field(`price ${name}`, { label: `${name} in chaos`, live: true, enter: priced }), orb('chaos')))),
      row('Dead fractures', "A fractured affix you didn't want, stuck on the item for good. Often cheaper.", el('div', { class: 'half' }, picks(settings.dead, [['ok', 'OK', 'Fine. Take the cheapest route.'], ['no', 'No', 'Never. The item has to be clean.']], (dead) => send('settings', { dead })))),
      hasSocket && row('Rune socket', "Astrid's Creativity: two crafted affixes on one item. It stays in, so that socket is gone.", el('div', { class: 'half' }, picks(settings.rune ?? 'use', [['use', 'Can use', 'Only where it saves enough.'], ['keep', 'Keep free', 'Never. The socket is for something else.']], (rune) => send('settings', { rune })))),
      row('Your time', 'What it\'s worth, on top of what it costs.', picks(settings.time, TIMES, (time) => send('settings', { time }), 'snug')),
      row('Speed', 'How long the planner thinks.', picks(settings.speed, [['quick', 'Quick', `Steps and cost only.\nAbout 30 seconds for 4 affixes, minutes for 6.${each}`], ['normal', 'Normal', `Adds how far off the cost could be.\n1 to 2 minutes for 4 affixes.${each}`, 'r'], ['full', 'Full', 'Tries every guess, with no time limit.\nMany minutes for 5 or 6 affixes.', 'r']], (speed) => send('settings', { speed }))),
      el('button', { type: 'button', class: 'main', disabled: !ready, tip: ready ? (isExact ? `Works out the ${settings.time === 'cheapest' ? 'cheapest' : 'best'} way to make it.` : 'Prices this item and the lesser versions of it.') : item ? 'Fill in the prices first.' : 'Paste an item first.', side: 'up', on: { click: priced } }, 'Craft'),
      item && el('button', { type: 'button', class: 'plain', tip: 'Skips the plan for a new one.\nPaste the one you have next, and it finds the way on from there.', side: 'up', on: { click: () => send('halfway', { base: priceBox.of('base', paid, tools) }) } }, "I've already started one")))];
}

// ---- Versions
const figure = (name, tip, ...rest) => el('li', { tip }, el('span', {}, name), ...rest);
/** What one makes: in amber where a price it rests on is old. */
export const makes = ({ bound, old, ...sum }) => [bound && el('small', { class: 'dim' }, bound), money(sum, old ? 'amber' : sum.sign === '+' ? 'gain' : 'loss')];
export const SELLS = (typed) => `What you get for one. Only you know that.${typed ? `\n${typed.says}` : ''}`;
function figures({ avg, most, bound, tip, marks, bases, takes, dead, socket, of, sells, sellsIn, typed, profit }, tools) {
  const keep = (div) => tools.send('sells', { of, div }); // the page may be on another version by then
  return el('ul', { class: 'figures' },
    figure('Avg', tip, bound && el('span', { class: 'dim' }, bound), money(avg), marks.length > 0 && el('span', { class: 'mark', tabindex: 0, tip: marks.join('\n\n'), side: 'wide' }, warning())),
    figure('80% of crafts', '4 in 5 crafts finish under this.\nThe rest cost more.', el('span', { class: 'dim' }, 'under'), money(most)),
    bases && figure('Bases', bases.tip, el('span', {}, bases.n)),
    takes && figure('Time', takes.tip, el('span', { class: 'dim' }, 'about'), el('span', {}, takes.says)),
    dead && figure('Dead fracture', 'How many finished ones have a fractured affix you didn\'t want, stuck for good.\nTo never get one, pick No under Dead fractures.', el('span', {}, dead)),
    socket && figure('Uses a rune socket', socket.tip, socket.often && el('span', {}, socket.often)),
    figure('Sells', SELLS(typed), priceBox(`sells ${of}`, { n: sells, unit: sellsIn }, { old: typed?.old, label: 'Sells for,', atOnce: true, enter: keep, leave: keep }, tools)),
    profit && figure('Profit', 'What it sells for, less the average cost.', makes(profit)));
}
const buyButton = ({ avg, asGood }, send) => el('button', { type: 'button', class: 'plain', side: 'up', tip: `${asGood ? `Looks for this version, or another mix that's as good: ${asGood.locked ? `what you locked, and any ${asGood.least} of the other ${asGood.of}` : `any ${asGood.least} of the ${asGood.of} you want`}.` : 'Looks for one on the trade site.'} If it's listed under ${avg.n} ${avg.unit}, buy it instead.`, on: { click: () => send('buy') } }, asGood ? 'Look for one as good on trade' : 'Look for one on trade');
/** What one item takes. Without a `craft` to plan again, nothing in it can be changed. */
const FROM_THERE = 'What it takes on average from the item you pasted on Continue, in whole ones.';
function materials({ materials: { rows, seldom = [], total }, unpriced, own = [], whole = true }, craft, { send, field, local }) {
  const close = () => local.set('pricing', undefined);
  const again = (name, value) => { close(); return send('reprice', { prices: { [name]: value } }); };
  const cost = (m) => {
    if (m.cost === undefined) return el('span', {});
    const sum = money({ n: m.cost, unit: 'chaos' }, m.own?.old ? 'amber' : undefined);
    if (!craft || !m.each) return sum;
    if (local.get('pricing') !== m.name) return el('button', { type: 'button', class: 'edit', on: { click: () => local.set('pricing', m.name) } }, sum);
    return el('label', { class: 'box', tip: 'Your price for one, in chaos. Enter plans it again, and Esc leaves it as it was.', side: 'r up' }, field(`price ${m.name}`, { value: m.own?.price ?? m.each, label: `One ${m.name}, in chaos`, focus: true, drop: close, leave: close, enter: (value) => (m.own || (value && value !== String(m.each)) ? again(m.name, value) : close()) }));
  };
  const about = (m) => [m.tip, m.own?.old && m.own.says, craft && m.each && (m.own ? 'Click the cost to change your price for one. Empty it to go by the market.' : 'Click the cost to type your own price for one.')].filter(Boolean).join('\n');
  const line = (m) => el('li', { tip: about(m), side: 'r up' }, el('span', {}, icon(m.icon, 26)), el('span', { class: m.maybe && 'dim' }, m.count), el('span', {}, m.name), cost(m));
  const [sure, maybe] = [false, true].map((is) => rows.filter((m) => Boolean(m.maybe) === is));
  return el('section', { class: 'panel', 'aria-label': 'Materials' }, el('h2', { tip: `${whole ? 'What it takes on average, in whole ones.' : FROM_THERE}\nEach price is for one.`, class: 'sides' }, 'Materials', el('span', { class: 'dim' }, 'each')),
    el('ul', { class: 'materials' }, sure.map(line),
      craft && unpriced.map((name) => el('li', { tip: "Left out, because it has no price right now. Type one and it's planned again.", side: 'r up' }, el('span', {}), el('span', {}), el('span', { class: 'dim' }, name), el('label', { class: 'box asking' }, field(`price ${name}`, { label: `${name} in chaos`, enter: (value) => value && again(name, value) })))),
      own.map(({ name, price, old, tip }) => el('li', { tip, side: 'r up' }, el('span', {}), el('span', {}), el('span', {}, `Your ${name}`), el('label', { class: `box${old ? ' asking' : ''}` }, field(`price ${name}`, { value: price, label: `${name} in chaos`, enter: (value) => again(name, value) }))))),
    maybe.length + seldom.length > 0 && el('h3', { tip: `What fewer than half of all crafts need, and how often.${seldom.length ? `\n\nRare or cheap, so not in the list: ${seldom.join(', ')}.` : ''}`, side: 'r up' }, 'Maybe'),
    el('ul', { class: 'materials maybe' }, maybe.map(line)),
    el('div', { class: 'total', tip: 'The average total, in chaos.', side: 'r up' }, 'Avg total', money({ n: total, unit: 'chaos' })));
}
const ROUGH = '\nThe bar is rough. It goes by how much of the work is done, not by time.';
const working = (place, { since, far }, stop, tip = 'How long it has been working on it.', back = 'Stops, and goes back to your item.') => el('div', { class: 'stack' }, el('div', { tip: `${tip}${ROUGH}` }, clock(since), farBar(place, far)), el('button', { type: 'button', class: 'plain', tip: back, on: { click: stop } }, 'Stop'));

/** The version on the page at each time setting, side by side. */
const timesOf = (times, send) => el('div', { class: 'picks wide times', role: 'group', 'aria-label': 'Time' }, times.map(({ time, name, on, avg, takes, bases, isTiming, amber, tip }, i) => el('button', { type: 'button', 'aria-pressed': String(on), class: amber ? 'amber' : undefined, tip, side: i > 1 ? 'up r' : 'up', on: { click: () => send('time', { time }) } },
  el('small', {}, name), avg ? [money(avg), el('small', {}, [takes, bases].filter(Boolean).join(' · '))] : el('small', { class: 'dim' }, isTiming ? '…' : amber ? 'No answer' : 'Not yet'))));
const tabsOf = (tabs, send) => el('div', { class: 'picks wide tabs', role: 'group', 'aria-label': 'Versions by average cost' }, tabs.map(({ key, on, avg, tip }, i) => el('button', { type: 'button', 'aria-pressed': String(on), tip, side: i > 2 ? 'r' : undefined, on: { click: () => send('version', { key }) } }, money(avg))));
const stepOf = (step, tip, send) => step && el('li', {}, el('button', { type: 'button', class: 'by', tip, on: { click: () => send('version', { key: step.key }) } }, money(step.by), el('span', { class: 'dim', 'aria-hidden': 'true' }, '='), el('span', {}, step.lines.map((l) => el('span', { class: l.good ? 'gain' : 'loss', 'data-line': '1' }, l.text)))));
/** The same item with the rune socket kept free. */
const socketStep = ({ free } = {}, send) => free && el('ul', { class: 'bys' }, el('li', {}, el('button', { type: 'button', class: 'by', tip: 'Spend more, keep the rune socket free. Click to switch.', on: { click: () => send('keepSocket') } }, free.rough && el('span', { class: 'dim' }, 'about'), money(free), el('span', { class: 'dim', 'aria-hidden': 'true' }, '='), el('span', {}, el('span', { class: 'gain', 'data-line': '1' }, '+ rune socket')))));
/** The versions side by side, and what the next one down loses and the next one up gains. */
const stepsOf = ({ tabs, down, up }, send) => [tabs.length > 1 && tabsOf(tabs, send), (down || up) && el('ul', { class: 'bys' }, stepOf(down, 'Spend less, lose this. Click to switch.', send), stepOf(up, 'Spend more, gain this. Click to switch.', send))];
/** While there's something to show already: how long it's been at the rest. */
const STILL = { time: "Working it out at your time setting. It takes its place here when it's done.", odds: "Trying what it costs if the odds are off. That goes on hover over Avg.\nYou don't have to wait for it.", steps: 'Working out its steps. It starts by itself.' };
const still = ({ since, far, weighing, timing, looking }, send) => since && el('div', { class: 'coming', tip: `${STILL[weighing] ?? (looking ? 'Pricing more versions, so the pick can still change.\nClick a tab to stay on it.' : "Pricing more versions. You don't have to wait for them.")}${ROUGH}`, side: 'up' }, clock(since), (looking || ['steps', 'time'].includes(weighing)) && el('span', { class: 'dim' }, weighing === 'steps' ? 'Getting the steps' : timing ?? 'Best so far'), el('button', { type: 'button', class: 'plain', 'data-short': '1', side: 'up', tip: 'Stops, and keeps what there is so far.', on: { click: () => send('stop') } }, 'Stop'), farBar('versions', far));

/** What a saved craft came to, where its plan can't be trusted any more. */
const pastFigures = ({ avg, bound, day }) => el('ul', { class: 'figures' }, figure('Avg', `What it came to by the prices of ${day}.\nIts plan is from another planner or league, or was never finished.`, bound && el('span', { class: 'dim' }, bound), money(avg, 'amber'), el('span', { class: 'dim' }, day)));
const goOn = (id, send) => el('button', { type: 'button', class: 'plain', tip: 'You were halfway through this one. Paste your item and go on from there.', side: 'up', on: { click: async () => { await send('target', { id }); send('see', { view: 'continue' }); } } }, 'Continue');

export function versionsPage({ versions, craft }, tools) {
  const { send } = tools;
  const { since, error, avg, tabs, times, over, rest, old, past, begun } = versions;
  const [picker, steps] = tabs ? stepsOf(versions, send) : [];
  const change = el('button', { type: 'button', class: 'plain push', tip: 'Back to your item and settings.', side: 'up', on: { click: () => send('see', { view: 'craft' }) } }, 'Change');
  return [title('Versions'), el('div', { class: 'columns' },
    el('div', { class: 'stack tight', 'data-wide': '1' }, itemBox(avg ? versions : versions.item ?? craft.item), change),
    el('div', { class: 'stack', 'data-wide': '1' }, !avg && since && working('versions', versions, () => send('stop')), wrong(error), past && [past.avg && pastFigures(past), begun && goOn(begun, send), anewButton(send, 'main push')], avg && [picker, over && el('div', { class: 'amber', tip: over }, 'Over budget'), figures(versions, tools), times && timesOf(times, send), steps, socketStep(versions.socket, send), rest && el('div', { class: rest.amber ? 'amber' : 'dim', tip: rest.tip }, rest.text), still(versions, send), old && !since && anewButton(send), begun && goOn(begun, send), buyButton(versions, send), el('button', { type: 'button', class: 'main push', tip: 'Start this, one move at a time.', side: 'up', on: { click: () => send('start') } }, 'Craft')]),
    avg && el('div', { 'data-wide': '1' }, materials(versions, craft, tools)))];
}

/** The same list for the item he's making, and back to his move. */
export function materialsPage({ materials: plan }, tools) {
  return [title('Materials'), el('div', { class: 'columns' },
    el('div', { class: 'stack tight', 'data-wide': '1' }, itemBox(plan)),
    el('div', { class: 'stack', 'data-wide': '1' }, plan.outdated && el('div', { class: 'amber', tip: OLD_PLAN }, 'Old plan'), materials(plan, undefined, tools), el('button', { type: 'button', class: 'main push', tip: 'Back to the move you were on.', side: 'up', on: { click: () => tools.send('see', { view: 'move' }) } }, 'Craft')))];
}

// ---- One move at a time
const colourOf = ({ good }) => (good ? 'gain' : good === false ? 'loss' : undefined);
/** What can come of a move. Each says what's next in words, so he can get it ready. */
function result({ chance, share, brings, tell, about, good, finished, vague, change, changeTip, next }, pick) {
  const tip = vague ? 'More than one thing looks like this. Click it, then paste the item.' : `Click it if this is what you got.${finished ? '\nThen it\'s finished.' : ''}`;
  return el('button', { type: 'button', class: `result${good ? ' good' : ''}`, share, tip, on: { click: pick } }, el('span', { class: 'chance' }, chance),
    el('span', { class: 'words' }, brings.map((b) => el('span', { class: colourOf(b), 'data-line': '1', tip: b.tip }, b.text)), tell && el('small', { tip: about }, tell)),
    el('span', { tip: changeTip, side: 'r' }, change && money(change, change.sign === '−' ? 'gain' : 'loss')), stepNext(finished ? undefined : next));
}
function card({ number, lead, asks, name, plus, note, about, icons, cost, repeats, lines, results, rest }, { send, field, paste }) {
  const used = () => field.of('used');
  const all = results.map((r, i) => [r, i]);
  const inOrder = [...all.filter(([r]) => r.good), ...all.filter(([r]) => !r.good)]; // what he wants first
  return el('div', { class: 'stack' },
    el('div', { class: 'move' }, el('span', { class: 'icons', tip: about }, icons.map((i) => icon(i, 60))), el('div', { tip: about }, lead && el('div', { class: 'lead' }, lead), el('h2', {}, name), plus && el('div', { class: 'plus' }, plus), note && el('div', { class: 'plus' }, note)), el('span', { class: 'end' }, repeats && el('label', { class: 'box', tip: `It takes about ${repeats}.\nHow many did you use? Leave it empty if you didn't count.`, side: 'r' }, el('span', { class: 'dim' }, 'Used'), field('used', { label: 'How many you used' })), cost && el('span', { tip: `What ${repeats ? 'each' : 'this move'} costs.`, side: 'r' }, money({ ...cost, sign: '−' })))),
    lines.length > 0 && el('ul', { class: 'counts' }, lines.map((l) => el('li', { tip: l.tip, tabindex: 0 }, l.text))),
    asks && el('h3', { tip: repeats ? 'Use it again until one of these happens. Then click it.' : 'Click it, and the next move is there.' }, asks),
    el('div', { class: 'results' }, inOrder.map(([r, i]) => result(r, () => { send('pick', { result: i, card: number, used: used() }); field.clear('used'); }))),
    rest && el('button', { type: 'button', class: 'rest', tip: `Rarer results. Paste the item to go on from one.\n${PASTE}`, side: 'up', on: { click: paste } }, `${rest} something else: `, el('u', {}, 'paste it')));
}
/** After a click on Whole plan more than one move can be right: which it is hangs on what else is on the item. */
function whichPart({ stages, number }, { send, paste }) {
  const ways = stages?.fresh ? stages.rows[0].columns.filter((c) => c.could).sort((a, b) => b.likely - a.likely) : [];
  if (stages?.fresh && !ways.length) return blank(paste, `Which move is right hangs on what else is on it. ${PASTE}`, 'Ctrl+Alt+C');
  return el('div', { class: 'stack' }, el('h2', { tip: 'The next move hangs on it. Pasting the item says it too.' }, 'What are you holding?'), el('div', { class: 'results' }, ways.map((c) => el('button', { type: 'button', class: 'result', tip: `Next: ${c.main.name}`, on: { click: () => send('whole', { does: 'narrow', column: c.column, card: number }) } },
    el('span', { class: 'chance' }, c.could), el('span', {}, [c.rarity, c.rest].filter(Boolean).join(', ')), el('span', {}), stepNext({ ...c.main, short: c.main.name })))));
}
const sum = (name, tip, ...value) => el('div', { tip, side: 'up' }, el('span', { class: 'dim' }, name), ...value);

function sums({ toGo, finished, spent, spentDiv, atLeast, profit }, { send, field, local }) {
  const save = (div) => { local.set('spending', false); send('spent', { div }); };
  const shown = local.get('spending') ? el('label', { class: 'box' }, field('spent', { value: Number(spentDiv.toFixed(2)), label: 'Spent, in div', enter: save, leave: save, drop: () => local.set('spending', false), focus: true }), orb('divine'))
    : el('button', { type: 'button', class: 'edit', on: { click: () => local.set('spending', true) } }, atLeast && el('span', { class: 'dim' }, 'at least '), money(spent));
  return el('div', { class: 'sums' }, sum('Spent', `What this item has cost you so far, base included.${atLeast ? "\nThere's something you didn't count." : ''}\nClick to put it right.`, shown),
    toGo && sum('To go', `What it still takes to finish, on average.${toGo.takes ? `\nAbout ${toGo.takes}, at ${toGo.at}.` : ''}`, money(toGo)), profit && sum('Profit', 'What it sold for, less what you spent.', money(profit, profit.sign === '−' ? 'loss' : 'gain')));
}
/** The way to the Vaal Orb page, from wherever an item is finished. */
const vaalButton = (page, send) => el('button', { type: 'button', class: 'plain', 'data-short': '1', tip: 'What one could do to it, and whether it pays.', on: { click: () => send('vaal', { page }) } }, 'Vaal Orb');
const done = ({ sold, soldIn }, tools) => { const { send, field } = tools; return el('div', { class: 'stack' }, el('h2', { class: 'finished', tip: 'Everything you wanted is on it.' }, 'Finished'),
  priceBox('sold', { n: sold, unit: soldIn }, { tip: 'What it sold for. It stays with this craft.', lead: el('span', { class: 'dim' }, 'Sold for'), label: 'Sold for,', atOnce: true, enter: (div) => send('sold', { div }), leave: (div) => div !== '' && send('sold', { div }) }, tools),
  el('button', { type: 'button', class: 'main', 'data-short': '1', tip: 'Start again on a new base.', on: { click: () => { field.clear('sold'); send('again'); } } }, 'Craft another'), vaalButton('move', send)); };

/** The steps he took, oldest first, on one line. The page keeps the one he's on in view (page.js). */
const trailLine = (trail, number, { send, field }) => el('ol', { class: 'trail', 'aria-label': 'Steps so far', 'data-card': number }, trail.map((s) => el('li', {}, s.more ? el('span', { class: 'dim', tip: `${s.more} more that landed nothing you want.` }, '…')
  : el('button', { type: 'button', class: [s.landed && 'landed', s.now && 'now', s.ahead && 'ahead'].filter(Boolean).join(' '), 'aria-label': [s.name, ...s.words.map((w) => w.text)].join(', '), 'aria-current': s.now && 'step', 'aria-disabled': s.shut && 'true', tip: s.tip, on: s.shut ? {} : { click: () => { field.clear('used'); send('step', { to: s.to, card: number }); } } },
    s.icons.map((i) => icon(i, 24)), s.words.map((w) => el('span', { class: colourOf(w) }, w.text))))));

const OLD_PLAN = 'The planner has changed since it made this one, so its odds and costs may be off.\nYou can go on with it, or work it out again from where you are.';
const LOOKS = [['step', 'One step', 'One move at a time, with everything that can come of it.'], ['plan', 'Whole plan', 'Every stage at once. Click what landed, or paste your item.']];
export function movePage({ move }, tools) {
  const { paste, send, field } = tools;
  const { name, rarity, rows, card: now, finished, waiting, error, asks, since, anew, old, outdated, allowed, planned, whole, back, number, trail, look, single, mixed, level } = move;
  const isPlan = look === 'plan' && !finished && !waiting && !since && !single;
  const why = anew ? "It's being worked out again at today's prices." : level ? 'Your item has another item level, so other tiers can roll. The rest of the craft is planned again for it.' : "The plan never meets an item like this one, so it's being planned again from here.";
  const about = `The item in your hand.${allowed ? '\nIt has a dead fracture already, so this plan allows them.' : ''}`;
  const all = sums({ ...move, toGo: since ? undefined : move.toGo }, tools);
  const landed = (is, on) => { field.clear('used'); send('whole', { does: 'affix', is, on, card: number }); };
  return [title('Crafting'), el('div', { class: 'top' }, picks(look, LOOKS, (to) => send('whole', { does: 'look', look: to })), trailLine(trail, number, tools)), el('div', { class: 'columns making' },
    el('div', { class: 'stack tight', 'data-wide': '1' }, rows && itemBox({ name, rarity, about, rows }, undefined, undefined, isPlan ? landed : undefined), el('div', { class: 'acts' }, !waiting && !now?.closed && pasteButton(paste, `${PASTE} Or just click what you got.`, undefined, 'main'),
      back && el('button', { type: 'button', class: 'plain', tip: 'Takes back your last click, and what it added to Spent.', side: 'up', on: { click: () => { tools.field.clear('used'); send('back', { card: number }); } } }, 'Back'),
      planned && el('button', { type: 'button', class: 'plain', tip: whole ? 'What the whole craft uses on average.' : FROM_THERE, side: 'up', on: { click: () => send('see', { view: 'materials' }) } }, 'Materials')), outdated && !finished && el('div', { class: 'amber', tip: OLD_PLAN }, 'Old plan'), (old || outdated) && !finished && !since && anewButton(send), all),
    el('div', { class: 'stack', 'data-wide': '2' }, wrong(error), asks && !since && askBox(asks, 'move', tools), since ? [level && el('div', { class: 'dim', tip: why }, `Planning it for item level ${level}`), working('move', move, () => send('stop'), why, 'Stops, and goes back to the move you were on.')] : finished ? done(move, tools) : waiting ? !asks && blank(paste, `What comes next hangs on what landed. ${PASTE}`, 'Ctrl+Alt+C') : isPlan ? wholePlan(move, tools) : mixed ? whichPart(move, tools) : now && card(now, tools)))];
}

// ---- Continue
const HEADS = [['Route', 'The next move. Click one to see what can come of it.'], ['Next hit', 'Chance that using the next move once lands an affix you\'re missing, or a resistance a Flux makes into it.\nEmpty for one that only clears the way.'], ['Avg', 'Average cost from here, and how much more than the first.'], ['80% under', '4 in 5 finish under this.']];
/** What can come of a route's first move, and what's next after each. One where that hangs on what else is on it pastes. */
const landings = ({ results, repeats }, paste) => results.map((r) => el(r.vague ? 'button' : 'div', { ...(r.vague && { type: 'button', on: { click: paste } }), class: 'step', tip: `${repeats ? `Do it again until one of these happens, about ${repeats} times.\n` : ''}How often this lands${r.finished ? '. Then it\'s finished.' : r.vague ? `. What's next hangs on what else is on it.\n${PASTE}` : ', and the move after it.'}` }, el('span', {}, r.chance),
  el('span', { class: 'words' }, r.brings.map((b, i) => [i ? ', ' : '', el('span', { class: colourOf(b), tip: b.tip }, b.text)]), r.tell && el('small', { tip: r.about }, r.tell)), stepNext(r.finished ? undefined : r.next)));

/** One way on: a line, and under the one that's open its steps and the button. */
function way({ card: now, hit, avg, most, more, bound, marks, note, fresh, tip }, at, isOpen, { send, paste }) {
  const name = fresh ? { name: 'New base', icons: ['base'] } : now;
  const amber = marks.length > 0 && el('span', { class: 'mark', tabindex: 0, tip: marks.join('\n\n'), side: 'r wide' }, warning());
  return el('div', { class: isOpen ? 'way open' : 'way' },
    el('button', { type: 'button', class: 'route', tip, 'aria-expanded': String(isOpen), on: { click: () => send('route', { route: at }) } }, el('span', { class: 'name' }, moveLine(name, name.icons.length > 2 ? 28 : 36, note)), el('span', { class: 'money' }, !fresh && hit),
      el('span', { class: 'money' }, bound && el('small', { class: 'dim' }, bound), more && el('small', { class: more.sign === '−' ? 'gain' : 'loss' }, `${more.sign}${more.n}`), amber, money(avg)), money(most, 'dim')),
    isOpen && el('div', { class: 'steps' }, !fresh && landings(now, paste),
      el('button', { type: 'button', class: 'main', tip: fresh ? 'Start from a new white base.' : 'Start from the item you pasted.', side: 'up', on: { click: () => send('resume') } }, 'Craft')));
}

function routes({ ways, open, finished }, { send, paste }) {
  if (finished) return el('div', { class: 'stack' }, el('h2', { class: 'finished', tip: 'That item already has everything on it.' }, 'Finished'), vaalButton('continue', send));
  return el('div', { class: 'stack tight' }, el('div', { class: 'route heads' }, HEADS.map(([name, tip], i) => el('span', { tip, side: i > 1 && 'r' }, name))), ways.map((w, i) => way(w, i, i === open, { send, paste })));
}

/** A price his saved craft goes by. Enter plans again with it. */
const priceRow = ({ name, price, unit, old, tip, isAsked }, tools) => {
  const { send, field } = tools;
  const enter = (value) => send('price', { name, price: value });
  const leave = isAsked && enter; // nothing's solved without it, so there's nothing to wait with
  return el('div', { class: 'low' }, name === 'base' ? row('White base', tip, priceBox('his base', { n: price, unit: unit ?? 'chaos' }, { asking: old, label: 'White base', enter, leave }, tools))
    : row(name, tip, el('label', { class: `box${old ? ' asking' : ''}` }, field(`his ${name}`, { value: price, label: `${name} in chaos`, enter, leave }), orb(unit))));
};

/** What it's working for: the page that will have the answer. */
export function workingFor({ versions, move, resume }) {
  if (versions?.since && (!versions.avg || versions.looking || ['steps', 'time'].includes(versions.weighing))) return 'versions';
  return move?.since ? 'move' : resume.since ? 'resume' : undefined;
}
/** What the taskbar says once that's done. */
export function outcomeOf({ versions, move, resume, craft }, place) {
  const [cheapest] = resume.route?.ways ?? [];
  const [avg, error, needs, asks, bound] = { versions: [versions?.avg, versions?.error, craft.needs.length, false, versions?.bound], move: [move?.card?.toGo, move?.error, 0, move?.waiting], resume: [cheapest?.avg, resume.error, resume.needs.length, false, cheapest?.bound] }[place];
  return needs ? 'Needs a price' : error ? 'No answer' : asks ? 'Paste your item' : avg ? `Done: ${bound ? `${bound.toLowerCase()} ` : ''}${avg.n} ${avg.unit}` : 'Done'; // the last number can still be there after an error
}

export function continuePage({ resume }, tools) {
  const { send, paste } = tools;
  const { crafts, target, item, prices, needs, asks, error, since, missing, route: found, allowed } = resume;
  if (!crafts.length) return [title('Continue a craft'), el('div', { class: 'craft' }, el('div', { class: 'stack tight' }, blank(paste, `First the item you want to end up with.\nThen press "I've already started one" and paste the one you have.\n${COPY}`, 'Ctrl+C', 'Paste what you want'), wrong(error)))];
  const chosen = crafts.find((c) => c.id === target);
  const select = el('select', { 'aria-label': 'Target', on: { change: (e) => send('target', { id: e.target.value }) } }, crafts.map((c) => el('option', { value: c.id, selected: c.id === target }, c.name)));
  return [title('Continue a craft'), el('div', { class: 'columns' },
    el('div', { class: 'stack tight', 'data-wide': '1' }, el('div', { class: 'target' }, el('span', { class: 'dim', tip: 'The item you’re aiming for.' }, 'Target'), el('span', { class: 'fill', tip: chosen?.wants.join('\n') }, select)),
      item ? itemBox({ ...item, about: `What you pasted. ${item.about}.${allowed ? '\nIt has a dead fracture already, so the route allows them.' : ''}` }) : !asks && blank(paste, PASTE, 'Ctrl+Alt+C'),
      asks && askBox(asks, 'resume', tools), wrong(error),
      missing.length > 0 && el('div', { class: 'missing', tip: 'On your target, not on your item yet.' }, el('span', { class: 'dim' }, 'Missing'), el('span', { class: 'words loss' }, missing.map((m) => el('span', { 'data-line': '1' }, m)))),
      item && prices.map((p) => priceRow(p, tools)), needs.map((name) => priceRow({ name, unit: name === 'base' ? undefined : 'chaos', old: true, isAsked: true, tip: name === 'base' ? 'What one clean base costs you.' : "The plan needs this and there's no price for it right now." }, tools)),
      item && found?.unpriced?.map((name) => priceRow({ name, unit: 'chaos', tip: "Left out, because it has no price right now. Type one and it's planned again." }, tools)),
      item && el('button', { type: 'button', class: 'plain', tip: `${PASTE}\nIt takes the place of this one.`, side: 'up', on: { click: paste } }, 'Paste another')),
    (since || found) && el('div', { 'data-wide': '3' }, since ? working('resume', resume, () => send('clear')) : routes(found, { send, paste })))];
}

// ---- Saved
/** One craft on a line: click it to open it. `sold` is a box once there's something to sell. */
function savedRow({ id, name, wants, outline, avg, bound, day, old, about, spent, finished, sold, soldIn, made, gone }, opening, tools) {
  const { send } = tools;
  const spentTip = finished ? ['What the last one you finished cost you.', ...made].join('\n') : 'What the item in your hand has cost you so far.';
  return el('li', { class: `kept${gone ? ' gone' : ''}` },
    el('button', { type: 'button', class: 'name', disabled: gone, tip: wants.join('\n'), on: { click: () => send('open', { id }) } }, base(30, outline), el('span', {}, name), opening === id && el('small', { class: 'dim', tip: "Waiting for this hour's prices." }, 'Opening…')),
    el('span', { tip: about, side: 'r' }, avg && [bound && el('small', { class: 'dim' }, bound), money(avg, old ? 'amber' : undefined), el('small', { class: 'dim' }, day)]),
    el('span', { tip: spent && spentTip, side: 'r' }, spent && [spent.atLeast && el('small', { class: 'dim' }, 'at least'), money(spent)]),
    finished && !gone ? priceBox(`sold ${id}`, { n: sold, unit: soldIn }, { tip: ['What it sold for.', ...(made.length > 1 ? made : [])].join('\n'), side: 'r', label: `${name} sold for,`, atOnce: true, enter: (div) => send('soldFor', { id, div }), leave: (div) => div !== '' && send('soldFor', { id, div }) }, tools) : el('span', {}),
    gone ? el('button', { type: 'button', class: 'undo', tip: 'Puts it back. After you leave this page it\'s gone for good.', side: 'r', on: { click: () => send('restore', { id }) } }, 'Undo') : el('button', { type: 'button', class: 'cross', 'aria-label': `Delete ${name}`, tip: 'Delete', side: 'r', on: { click: () => send('delete', { id }) } }, cross()));
}
export function savedPage({ saved: { leagues: saved, broken, lost: inCopy, noCopy, opening } }, tools) {
  const { local, send } = tools;
  const alone = noCopy && el('p', { class: 'amber', tip: `Your crafts are also copied to a folder outside the planner's. The last one couldn't be:\n${noCopy}` }, 'No backup');
  const lost = broken.length > 0 && el('p', { class: 'amber', tip: `Left as they are. A name alone is in the planner's saved folder:\n${broken.join('\n')}` }, `${broken.length} can't be read`);
  const back = inCopy > 0 && el('button', { type: 'button', class: 'plain short', tip: "The copy in your Windows folder has these, and the planner's own folder has lost them.\nTheir costs, spending and sales come back. Their plans are worked out again.", on: { click: () => send('bringBack') } }, `Bring back ${inCopy} craft${inCopy > 1 ? 's' : ''}`);
  if (!saved.length) return [title('Saved'), alone, lost, back, !lost && !back && el('p', { class: 'dim', tip: 'Save is at the top right once a craft has its plan.\nIt opens here where you left it.' }, 'Nothing saved yet. Press Save on a craft.')];
  return [title('Saved'), el('div', { class: 'library' }, alone, lost, back,
    el('div', { class: 'kept heads' }, el('span', { tip: 'Click one to open it where you left it.' }, 'Craft'), el('span', { tip: 'Average cost, and the day its prices are from.', side: 'r' }, 'Avg'), el('span', { tip: 'On the item in your hand, or on the last one you finished.', side: 'r' }, 'Spent'), el('span', { tip: 'What the last one you finished went for.', side: 'r' }, 'Sold'), el('span', {})),
    saved.map(({ league, isNow, rows }, i) => {
      const isOpen = local.get(`league ${league}`) ?? (isNow || (i === 0 && saved.length === 1));
      return el('section', { 'aria-label': league }, el('button', { type: 'button', class: 'league', 'aria-expanded': String(isOpen), tip: isNow ? 'The league your prices are from now.' : 'An older league, so what these came to is old too.', on: { click: () => local.set(`league ${league}`, !isOpen) } }, fold(isOpen), league, el('small', { class: 'dim' }, String(rows.length))),
        isOpen && el('ul', {}, rows.map((r) => savedRow(r, opening, tools))));
    }))];
}

const clockOf = (at) => at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** Which planner this is, and whether it's the newest. */
function plannerShown({ n, at, line, error, isAlone, isNew }) {
  if (n === undefined) return undefined;
  const state = line ? ': update available' : error ? ": can't check for updates" : at && !isAlone ? ': up to date' : '';
  const looked = !at ? 'Looking for a newer one…' : isAlone ? "This one doesn't look for newer ones. Get them where you got it." : `${line ?? error ?? 'There is no newer one.'}\nLooked at ${clockOf(new Date(at))}, and looks again every 10 minutes.`;
  return el('span', { class: line ? 'amber' : undefined, tabindex: line || error ? 0 : undefined, side: 'up wide', tip: `${isNew ? 'The planner got this version by itself as it opened.\n' : ''}${looked}` }, `${isNew ? 'Updated to version' : 'Version'} ${n}${state}`);
}
/** The bottom line: which hour the prices are from, and which planner this is. A mark says there's something newer than what it knows, and hovering it says what. */
export function footer({ at, old, league, rate, wait, amber, planner = {}, copy }, send) {
  const day = new Date(at);
  const time = clockOf(day);
  const when = day.toDateString() === new Date().toDateString() ? time : `${day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
  return [at ? el('span', { class: old ? 'amber' : undefined, side: 'up', tip: `${old ? `${old} hours old.\n` : ''}1 div = ${rate} chaos.\n${league}.\nFetched again every hour.` }, `Prices fetched from: ${when}`) : wait && el('span', { tip: "GGG's exchange prices, for this hour." }, 'Fetching prices…'),
    amber.length > 0 && (at ? el('span', { class: 'mark', tabindex: 0, side: 'up wide', tip: amber.join('\n\n') }, warning()) : el('span', { class: 'amber' }, amber.join(' '))),
    plannerShown(planner),
    copy && el('button', { type: 'button', class: 'report', side: 'up wide', tip: `Writes down what you did and what the planner made of it, in a file in its folder.\nNothing is sent by itself. You send it to whoever sent you the planner.\n\nThis copy is from ${copy}. Free software under the AGPL-3.0, with no warranty: see the licences folder.`, on: { click: () => send('report') } }, 'Report a problem')];
}
