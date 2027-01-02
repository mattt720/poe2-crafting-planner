// Everything the pages draw, from where he is on the desk (desk.mjs). It reads and decides nothing: how each piece looks in words is in views.mjs.
import { isDeepStrictEqual } from 'node:util';
import { howLong, TIME_NAMES } from './answer.mjs';
import { COPY } from './update.mjs';
import { HOUR } from './feeds.mjs';
import { isOutdated, stamp } from './packed.mjs';
import { isPlan, nameOf, timeOf, typedFor } from './plans.mjs';
import { FRESH } from './prices.mjs';
import { socketsOn } from './read.mjs';
import { brokenCopies, brokenCrafts, copyTrouble, lostCrafts } from './saves.mjs';
import { isJewel, isSocketed } from './solve.mjs';
import { canGoBack, trailView } from './trail.mjs';
import { whiteLink } from './trade.mjs';
import { askedFor, easierFrom, levelFor, levelsFor, modsOn, tiersOf, withAll } from './tiers.mjs';
import { amountOf, saleShown } from './typed.mjs';
import { isSingle, stagesShown } from './whole.mjs';
import { ageOf, cardView, finishedRows, heldRows, dayOf, missingFrom, moneyIn, namesOf, outlineOf, pastedRows, pricesView, routesView, savedView, socketRow, stepsView, targetsOf, timesView, unpricedIn, versionView, wantsOf, worthShown } from './views.mjs';

/** `state` is the desk's, `data` the game's, `crafts` are the ones he keeps, `kept` is the one of those that has the plan on Versions, `alike` one of the same item from before, at any time setting, `trends` what Market trends knows, `vaal` the Vaal Orb page, `look` which of the two pages of a move he uses, `planner` which planner this is and whether there's a newer one, and `farOf` how far along a solve is, in percent. */
export function shownOf(state, { data, crafts, kept, alike, trends, vaal, look, planner, farOf }) {
  const { view, craft, solved, move, resume } = state;
  const facts = { versions: solved?.facts, move: move?.job.facts, materials: move?.list?.facts, continue: resume.solved?.facts }[view];
  const { target } = { continue: resume.solved?.job, move: move?.job.job, materials: move?.list?.job }[view] ?? solved?.job ?? {};
  const more = { data, crafts, kept, alike, farOf, look };
  return {
    view, outline: outlineOf(target?.base ?? craft.item?.baseId ?? ''), foot: { ...footShown(state, facts), planner, copy: COPY?.made }, acts: actsShown(state, more), craft: craftShown(craft, state.market, data), versions: solved && versionsShown(state, more), move: move && moveShown(move, state, more),
    materials: view === 'materials' ? { ...versionView(facts, data, target.name), whole: move.whole, outdated: isOutdated(move.list) } : undefined, resume: resumeShown(resume, more), saved: view === 'saved' ? savedShown(state, more) : undefined,
    market: view === 'market' ? trends.shown(crafts, state) : undefined, vaal: view === 'vaal' ? vaal.shown(state.market) : undefined,
  };
}

/** What's at the end of the bar on every page of a craft: whether there's something to `reset` or an `undo` of that, and whether this one can be saved or is. */
function actsShown({ view, craft, solved, move, undo }, { crafts, kept }) {
  if (['vaal', 'continue', 'market', 'saved'].includes(view)) return {};
  const isMove = view === 'move' || view === 'materials';
  const saved = (isMove ? crafts.find((s) => s.id === move.id) : kept)?.saved;
  return { undo: Boolean(undo), reset: Boolean(craft.text || craft.item || solved || move), save: isMove || (view === 'versions' && isPlan(solved)) ? (saved ? 'saved' : 'save') : undefined };
}
/** His saved crafts by league, with the ones he's just deleted still in their place. */
function savedShown({ deleted, market, opening }, { crafts, data }) {
  const all = [...crafts.filter((c) => c.saved), ...deleted.map((d) => ({ ...d.craft, gone: true }))].sort((a, b) => b.at.localeCompare(a.at));
  return { leagues: savedView(all.map((c) => ({ ...c, wants: wantsOf(c.target, data) })), { league: market?.league, stamp: stamp() }), broken: [...brokenCrafts(), ...brokenCopies()], lost: lostCrafts().length, noCopy: copyTrouble(), opening };
}
/** Whether those prices are from too long ago to go by, or from another league. */
const isOld = ({ market: { at, league } }, now) => Date.now() - at > FRESH || Boolean(now && now.league !== league);

/** The bottom line: which hour the prices on screen are from, and in amber whatever is newer than what the planner knows. */
function footShown({ market, news, noPrices }, facts) {
  const on = facts?.market ?? market;
  if (!on) return { wait: !noPrices, amber: noPrices ? [noPrices] : [] };
  const { chaos, divine } = on.sheet.prices;
  const warnings = facts ? facts.warnings.filter((w) => w !== on.stale) : [news?.patch.warning, ...(news?.moved ?? [])].filter(Boolean);
  const { late } = (facts ?? news)?.patch ?? {};
  return { at: on.at, old: Date.now() - on.at > FRESH ? Math.round((Date.now() - on.at) / HOUR) : undefined, league: on.league, rate: (divine / chaos).toFixed(1), amber: [...warnings, ...(late ? [`The game text of ${late} isn't checked yet.`] : []), ...(facts?.unsure ?? news?.unsure ?? [])] };
}

/** Those rows of an item he has, with Astrid's Creativity under them where that's in it. */
const withSocket = (rows, isIn) => (isIn ? [...rows, [socketRow()]] : rows);
const itemShown = (item, data, craft, ...his) => ({ name: item.itsName ?? item.baseName, base: item.baseName, rarity: item.rarity, about: `Item level ${item.level}${item.corrupted ? '\nCorrupted. The plan makes it before that.' : ''}`, rows: withSocket(pastedRows(item, data, craft, ...his), craft && isSocketed(item)) });

/** The tiers he'll take of each affix, and the item level of his base, for the lines of what he pasted. */
function askedOn({ given, level = given.level, ...craft }, data) {
  return { tiers: tiersOf({ given, level, ...craft }, modsOn(given.base, data)), level, isRange: craft.settings.how !== 'exact' };
}
/** The buttons for all of them at once, as he copied them or at T2: which of them it's at `now`, if either. Nothing where he copied no best tier that can go lower. */
function allLower({ given, any, worst = {}, level = given.level }, data) {
  const modOf = modsOn(given.base, data);
  const lower = withAll({ given }, 2, modOf).worst;
  const lands = (tiers) => level >= levelFor({ level: 1, want: Object.fromEntries(Object.entries({ ...given.want, ...tiers }).filter(([name]) => !any.includes(name))) }, modOf);
  const isBelow = Object.entries(lower).some(([name, tier]) => tier > given.want[name]);
  return isBelow ? { now: [['lower', lower], ['copied', {}]].find(([, tiers]) => isDeepStrictEqual(tiers, worst) && lands(tiers))?.[0] } : undefined;
}
/** Which white base to buy for it: the item levels that will do, the one it's `easier` from, and the search for one. An item from before its text was kept only knows its kind of base. */
function whiteShown({ item: { baseId, baseName }, any, ...craft }, market, data) {
  const base = data.bases.get(baseId);
  const modOf = modsOn(baseId, data);
  const { want, ...given } = askedFor(craft, modOf);
  const { level } = given;
  const wanted = { ...given, want: Object.fromEntries(Object.entries(want).filter(([name]) => !any.includes(name))) };
  const { low, high } = levelsFor(wanted, { data, modOf });
  const levels = high === low ? `${low}` : high ? `${low}–${high}` : low > 1 ? `${low}+` : undefined; // none where every level will do
  return { level, levels, easier: easierFrom(wanted, { data, modOf }), link: market && base.bases.includes(baseName) ? whiteLink(baseName, { low, high }, market.league) : undefined };
}
function craftShown({ base, baseDay, baseLevel, budget, needs, ...craft }, market, data) {
  const { item, asks, error, settings, locks, any } = craft;
  const [paid, most] = [base, budget].map(amountOf);
  const white = item && whiteShown(craft, market, data);
  const isOther = white && baseLevel !== undefined && baseLevel !== white.level; // a base of another level has another price
  return { settings, base: paid.n, baseIn: paid.unit, baseAge: base && (isOther ? { old: true, says: `You gave that for item level ${baseLevel}.` } : ageOf(baseDay)), budget: most.n, budgetIn: most.unit, error, asks, needs: needs && needs !== 'base' ? [needs] : [], white, hasSocket: Boolean(item) && socketsOn(data.bases.get(item.baseId)) > 0, lower: item && allLower(craft, data), item: item && { ...itemShown(item, data, undefined, settings.how === 'exact' ? 'all' : locks, any, askedOn(craft, data)), name: item.baseName } };
}

function versionsShown({ solved, move, market, craft }, { crafts, kept: its, alike, data, farOf }) {
  const { facts, since, stop, weighing, timing, error, job, climb, key, old } = solved;
  const far = farOf(solved);
  const kept = old ? crafts.find((s) => s.id === job.id) : its;
  const begun = kept?.underWay && move?.id !== kept.id ? kept.id : undefined; // what he's holding can go on from Continue
  if (old) return { past: { ...old, day: dayOf(old.at) }, item: { ...itemShown(craft.item, data, undefined, 'all', job.asked.any, askedOn({ ...job.asked, locks: [], settings: { how: 'exact' } }, data)), name: craft.item.baseName }, begun };
  if (!facts) return { since: stop && since, far, error };
  if (facts.solved.plan.finished) return { error: 'That item already has everything on it.' };
  const isSeveral = climb && !climb.isOne;
  const { dear, ...steps } = isSeveral ? stepsView(climb, key, stop && !weighing) : {};
  const unsure = climb?.made[key].unsure;
  const times = stop && !weighing ? undefined : timesView(climb?.made[key].times ?? { [timeOf(job)]: { facts } }, { on: timeOf(job), timing: weighing === 'time' ? timing : undefined, dear });
  const { link, ...asGood } = climb?.made[key].asGood ?? {};
  const view = { ...versionView(facts, data, job.target.name, isSeveral && { choices: climb.choices, version: climb.made[key].version, lacks: climb.lacks }), ...(link && { buy: link, asGood }), ...steps, times, ...(stop && { since, far, weighing, timing: weighing === 'time' && climb.pace.clicked ? TIME_NAMES[timing] : undefined }) };
  const { by, ...worth } = worthShown(kept ?? alike ?? { sells: typedFor(craft.sells, job.target) }, { costs: Number(view.avg.n.replace(/,/g, '')), bound: view.bound, old: isOld(facts, market) });
  const own = new Map(pricesView(job).map((p) => [p.name, p]));
  const rows = view.materials.rows.map((m) => (m.each ? { ...m, own: own.get(m.name) } : m.isBase && own.get('base').old ? { ...m, own: own.get('base') } : m));
  return { ...view, ...worth, of: nameOf(job.target), begun, ...(unsure && { marks: [...view.marks, `I couldn't try what it costs if the odds are off. ${unsure}`] }), old: isOld(facts, market), unpriced: [...new Set([...view.unpriced, ...(climb?.unpriced ?? [])])], materials: { ...view.materials, rows }, own: [...own.values()].filter((p) => p.name !== 'base' && !rows.some((m) => m.own === p)) };
}

function moveShown({ job: by, list, whole, card, cards, known, rolled, swap, spent, error, asks, solved, finished, turned, sold, soldAs, ...more }, { market }, { data, farOf, look }) {
  const { facts, job } = by;
  const { craft } = facts;
  const { inDiv } = moneyIn(facts);
  const isOn = card && !finished && !card.finished && !card.waiting;
  const now = isOn && !card.mixed ? { ...cardView(card, facts, swap, known), number: cards } : undefined;
  const stages = isOn && !isSingle(card) ? stagesShown({ ...more, job: by, card, cards }, missingFrom({ rows: [] }, craft, data).length, card.mixed || card.first ? undefined : now) : undefined;
  return {
    look, stages, toGo: isOn ? { ...inDiv(card.toGo), takes: card.secondsToGo === undefined ? undefined : howLong(card.secondsToGo), at: TIME_NAMES[timeOf(job)] } : undefined, mixed: Boolean(card?.mixed), single: Boolean(card && isSingle(card)),
    name: job.target.name, outdated: isOutdated(by), number: cards, rarity: card?.item.rarity, rows: card && withSocket(turned && finished ? finishedRows(craft, data) : heldRows({ item: card.item, craft, data, known, finished, rolled, all: !finished }), card.item.socketed), waiting: Boolean(card?.waiting), card: now, finished, error, asks, since: solved?.stop && solved.since, far: farOf(solved), anew: solved?.anew, level: solved?.stop && solved.job.target.level !== job.target.level ? solved.job.target.level : undefined, old: isOld(facts, market),
    spent: inDiv(spent.div * facts.div), spentDiv: spent.div, atLeast: spent.atLeast, ...saleShown({ sold, soldAs }), profit: finished && sold !== undefined ? { ...inDiv((sold - spent.div) * facts.div), sign: sold < spent.div ? '−' : '+' } : undefined, allowed: Boolean(job.allowed), planned: Boolean(list), whole, back: !solved?.stop && sold === undefined && canGoBack({ ...more, job: by }),
    trail: trailView({ ...more, job: by, card, known, spent, sold, solved }),
  };
}

/** Why the plan for the item he pasted isn't one for the craft he saved, if it isn't. */
const apartFrom = ({ target }, { allowed, target: { want } }) => [allowed && "This lets a dead fracture through, and your craft doesn't.", !isDeepStrictEqual(want, target.want) && 'This is for the lower tier you took, and your craft wants a better one.'].filter(Boolean);
function resumeShown({ target, item, asks, error, solved, cards, open }, { crafts, data, farOf }) {
  const chosen = crafts.find((c) => c.id === target) ?? crafts[0];
  const { facts, job } = solved ?? {};
  const about = crafts.map((c) => ({ base: c.target.name ?? c.target.base, wants: wantsOf(c.target, data), level: c.target.level, at: c.at, settings: c.settings }));
  const names = namesOf(about);
  const done = facts?.solved.plan.finished;
  return {
    crafts: crafts.map((c, i) => ({ id: c.id, name: names[i], wants: about[i].wants })), target: chosen?.id, prices: chosen ? pricesView(chosen) : [], needs: [chosen && !chosen.prices.base && 'base', solved?.needs].filter(Boolean), asks, error: error ?? solved?.error, since: solved?.stop || (facts && !done && !cards) ? solved.since : undefined, // its first move takes a moment more than the plan
    far: solved?.stop ? farOf(solved) : 99,
    item: item && itemShown(item, data, facts?.craft ?? { targets: targetsOf(chosen?.target, data) }),
    missing: item && facts ? missingFrom(item, facts.craft, data) : [], route: done ? { finished: true } : cards && { ...routesView(facts, cards, open, apartFrom(chosen, job), pastedRows(item, data, facts.craft)), unpriced: unpricedIn(facts), buy: facts.trade.link }, allowed: Boolean(job?.allowed),
  };
}
