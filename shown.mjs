// Everything the pages draw, from where he is on the desk (desk.mjs). It reads and decides nothing: how each piece looks in words is in views.mjs.
import { COPY } from './update.mjs';
import { HOUR } from './feeds.mjs';
import { isOutdated, stamp } from './packed.mjs';
import { isPlan, nameOf, typedFor } from './plans.mjs';
import { FRESH } from './prices.mjs';
import { levelsLike } from './read.mjs';
import { brokenCopies, brokenCrafts, copyTrouble, lostCrafts } from './saves.mjs';
import { isJewel } from './solve.mjs';
import { canGoBack, trailView } from './trail.mjs';
import { whiteLink } from './trade.mjs';
import { amountOf, saleShown } from './typed.mjs';
import { isSingle, stagesShown } from './whole.mjs';
import { ageOf, cardView, finishedRows, heldRows, dayOf, missingFrom, moneyIn, namesOf, outlineOf, pastedRows, pricesView, routesView, savedView, stepsView, targetsOf, unpricedIn, versionView, wantsOf, worthShown } from './views.mjs';

/** `state` is the desk's, `data` the game's, `crafts` are the ones he keeps, `kept` is the one of those that has the plan on Versions, `alike` one of the same item from before, `trends` what Market trends knows, `vaal` the Vaal Orb page, `look` which of the two pages of a move he uses, `isNew` whether this planner got itself a newer version just now, and `farOf` how far along a solve is, in percent. */
export function shownOf(state, { data, crafts, kept, alike, trends, vaal, look, isNew, farOf }) {
  const { view, craft, solved, move, resume } = state;
  const facts = { versions: solved?.facts, move: move?.job.facts, materials: move?.list?.facts, continue: resume.solved?.facts }[view];
  const { target } = { continue: resume.solved?.job, move: move?.job.job, materials: move?.list?.job }[view] ?? solved?.job ?? {};
  const more = { data, crafts, kept, alike, farOf, look };
  return {
    view, outline: outlineOf(target?.base ?? craft.item?.baseId ?? ''), foot: { ...footShown(state, facts), isNew, copy: COPY?.made }, acts: actsShown(state, more), craft: craftShown(craft, state.market, data), versions: solved && versionsShown(state, more), move: move && moveShown(move, state, more),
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

/** The bottom line: which hour the prices on screen are from, and in amber whatever is newer than the planner. */
function footShown({ market, news, noPrices }, facts) {
  const on = facts?.market ?? market;
  if (!on) return { wait: !noPrices, amber: noPrices ? [noPrices] : [] };
  const { chaos, divine } = on.sheet.prices;
  const warnings = facts ? facts.warnings.filter((w) => w !== on.stale) : [news?.patch.warning, ...(news?.moved ?? [])].filter(Boolean);
  const { late } = (facts ?? news)?.patch ?? {};
  return { at: on.at, old: Date.now() - on.at > FRESH ? Math.round((Date.now() - on.at) / HOUR) : undefined, league: on.league, rate: (divine / chaos).toFixed(1), amber: [...warnings, ...(late ? [`The game text of ${late} isn't checked yet.`] : []), ...(facts?.unsure ?? news?.unsure ?? [])] };
}

const itemShown = (item, data, craft, ...his) => ({ name: item.itsName ?? item.baseName, base: item.baseName, rarity: item.rarity, about: `Item level ${item.level}${item.corrupted ? '\nCorrupted. The plan makes it before that.' : ''}`, rows: pastedRows(item, data, craft, ...his) });

/** Which white base to buy for it: the item levels that will do, and the search for one. An item from before its text was kept only knows its kind of base. */
function whiteShown({ baseId, baseName, level }, market, data) {
  const base = data.bases.get(baseId);
  const { low, high } = levelsLike(baseId, level, data);
  const levels = high === low ? `${low}` : high ? `${low}–${high}` : low > 1 ? `${low}+` : undefined; // none where every level will do
  return { levels, link: market && base.bases.includes(baseName) ? whiteLink(baseName, { low, high }, market.league) : undefined };
}
function craftShown({ item, asks, error, settings, locks, any, base, baseDay, budget, needs }, market, data) {
  const [paid, most] = [base, budget].map(amountOf);
  return { settings, base: paid.n, baseIn: paid.unit, baseAge: base && ageOf(baseDay), budget: most.n, budgetIn: most.unit, error, asks, needs: needs && needs !== 'base' ? [needs] : [], white: item && whiteShown(item, market, data), item: item && { ...itemShown(item, data, undefined, settings.how === 'exact' ? 'all' : locks, any), name: item.baseName } };
}

function versionsShown({ solved, move, market, craft }, { crafts, kept: its, alike, data, farOf }) {
  const { facts, since, stop, weighing, error, job, climb, key, old } = solved;
  const far = farOf(solved);
  const kept = old ? crafts.find((s) => s.id === job.id) : its;
  const begun = kept?.underWay && move?.id !== kept.id ? kept.id : undefined; // what he's holding can go on from Continue
  if (old) return { past: { ...old, day: dayOf(old.at) }, item: { ...itemShown(craft.item, data, undefined, 'all', job.asked.any), name: craft.item.baseName }, begun };
  if (!facts) return { since: stop && since, far, error };
  if (facts.solved.plan.finished) return { error: 'That item already has everything on it.' };
  const steps = climb && stepsView(climb, key, stop && !weighing);
  const unsure = climb?.made[key].unsure;
  const view = { ...versionView(facts, data, job.target.name, climb && { choices: climb.choices, version: climb.made[key].version, lacks: climb.lacks }), ...steps, ...(stop && { since, far, weighing }) };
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
    look, stages, toGo: isOn ? inDiv(card.toGo) : undefined, mixed: Boolean(card?.mixed), single: Boolean(card && isSingle(card)),
    name: job.target.name, outdated: isOutdated(by), number: cards, rarity: card?.item.rarity, rows: card && (turned && finished ? finishedRows(craft, data) : heldRows({ item: card.item, craft, data, known, finished, rolled, all: !finished })), waiting: Boolean(card?.waiting), card: now, finished, error, asks, since: solved?.stop && solved.since, far: farOf(solved), anew: solved?.anew, old: isOld(facts, market),
    spent: inDiv(spent.div * facts.div), spentDiv: spent.div, atLeast: spent.atLeast, ...saleShown({ sold, soldAs }), profit: finished && sold !== undefined ? { ...inDiv((sold - spent.div) * facts.div), sign: sold < spent.div ? '−' : '+' } : undefined, allowed: Boolean(job.allowed), planned: Boolean(list), whole, back: !solved?.stop && sold === undefined && canGoBack({ ...more, job: by }),
    trail: trailView({ ...more, job: by, card, known, spent, sold, solved }),
  };
}

function resumeShown({ target, item, asks, error, solved, cards, open }, { crafts, data, farOf }) {
  const chosen = crafts.find((c) => c.id === target) ?? crafts[0];
  const { facts, job } = solved ?? {};
  const about = crafts.map((c) => ({ base: c.target.name ?? c.target.base, wants: wantsOf(c.target, data), at: c.at }));
  const names = namesOf(about);
  const done = facts?.solved.plan.finished;
  return {
    crafts: crafts.map((c, i) => ({ id: c.id, name: names[i], wants: about[i].wants })), target: chosen?.id, prices: chosen ? pricesView(chosen) : [], needs: [chosen && !chosen.prices.base && 'base', solved?.needs].filter(Boolean), asks, error: error ?? solved?.error, since: solved?.stop || (facts && !done && !cards) ? solved.since : undefined, // its first move takes a moment more than the plan
    far: solved?.stop ? farOf(solved) : 99,
    item: item && itemShown(item, data, facts?.craft ?? { targets: targetsOf(chosen?.target, data) }),
    missing: item && facts ? missingFrom(item, facts.craft, data) : [], route: done ? { finished: true } : cards && { ...routesView(facts, cards, open, job.allowed, pastedRows(item, data, facts.craft)), unpriced: unpricedIn(facts), buy: facts.trade.link }, allowed: Boolean(job?.allowed),
  };
}
