// Market trends: what he can do on that page, and what it shows. What sells and what the materials did come from market.mjs.
import { digits } from './answer.mjs';
import { tradeUrl } from './engine/engine.mjs';
import { BANDS, KIND_NAMES, loadDays, loadSales, movers, salesRows } from './market.mjs';
import { FRESH, saying } from './prices.mjs';
import { save } from './saves.mjs';
import { amountFrom, amountOf, divOf, oneOf, sellsFrom, today, written } from './typed.mjs';
import { dayOf, namesOf, outlineOf, wantsOf, worthShown } from './views.mjs';
import { iconOf } from './web/icons.mjs';

const OLD = 2 * 86_400_000; // ms. Their day is over before it's all counted, so yesterday's is as new as it gets
const HOUR = 3_600_000;
const BYS = ['hot', 'fast', 'profit'];
const div = (n) => ({ n: digits(Math.abs(n)), unit: 'div' });
const bandOf = (i) => (i === BANDS.length - 1 ? `Over ${BANDS[i] - 1}` : `${BANDS[i]} to ${BANDS[i + 1] - 1}`);
const perDay = (n) => (n >= 10 ? String(Math.round(n)) : digits(n));

export class Trends {
  #asked = { by: 'hot', kind: 'all', budget: undefined, on: undefined };
  #got = {};
  #looking;
  #known;

  /** `data` and `items` are the game's, `changed` is called when something came in, and the check passes its own `sales` and `days`. */
  constructor({ data, items, changed, log, sales = loadSales, days = loadDays }) { Object.assign(this, { data, changed, log, sales, days }); this.#known = new Map(items.flatMap((i) => i.bases.map((name) => [name, i.id]))); }

  /** Reads what sells and what the materials did, only once he looks and no oftener than market.mjs lets it. Each is shown when it's there. `priced` gives the prices, once they're in. */
  async look(priced) {
    if (this.#looking) return;
    this.#looking = true;
    this.changed();
    const got = (part) => { this.#got = { ...this.#got, ...part }; this.changed(); };
    const said = (e) => { this.log(e); return { error: saying(e) }; };
    try { await Promise.all([this.sales().catch(said).then(({ sales, error, notHere }) => got({ sales, error, notHere })), this.#week(priced).catch((e) => ({ noWeek: `GGG's older prices ${said(e).error}.` })).then(({ moved, noWeek }) => got({ moved, noWeek }))]); } finally { this.#looking = false; this.changed(); }
  }

  /** What the materials did in a week, against prices of this league that are no older than any he crafts by, or why there's nothing to say. */
  async #week(priced) {
    const { market, feed, names, currency } = await priced();
    if (!market) return { noWeek: "There are no prices, so what the materials did isn't here." };
    if (feed?.league !== market.league || Date.now() - feed.hour - HOUR > FRESH) return { noWeek: "GGG's newest prices are too old, so what the materials did isn't here." };
    return { moved: movers({ days: await this.days({ league: market.league, currency }), rates: feed.rates, names: names.values(), currency }) };
  }

  /** What he looks at: the order, the kind of item, his budget, and the base he clicked. */
  set({ by = this.#asked.by, kind = this.#asked.kind, budget = this.#asked.budget, on = this.#asked.on }, market) {
    const most = budget === '' || budget === undefined ? undefined : amountFrom(budget, 'Your budget');
    if (most) divOf(most, market); // says so if there's no telling what it comes to
    this.#asked = { by: oneOf(by, BYS, 'order'), kind: oneOf(kind, ['all', ...KIND_NAMES], 'kind of item'), budget: most && written(most), on: on === undefined ? on : oneOf(on, [...this.#known.keys()], 'base') };
    this.changed();
  }

  /** What he thinks one of his saved crafts sells for. It keeps its place in the list, because he hasn't worked on it. */
  sells(craft, typed, market) {
    save({ ...craft, sells: sellsFrom(typed, market) }, new Date(craft.at));
    this.changed();
  }

  /** His saved crafts of this league, with what each makes where he's typed what it sells for or has sold one. */
  #his(crafts, league) {
    const ours = crafts.filter((c) => c.saved && (c.cost?.league ?? c.league) === league && c.cost?.avg?.unit === 'div');
    const names = namesOf(ours.map((c) => ({ base: c.target.name ?? c.target.base, wants: wantsOf(c.target, this.data), level: c.target.level, at: c.at, settings: c.settings })));
    return ours.map((c, i) => {
      const costs = Number(c.cost.avg.n.replace(/,/g, ''));
      const isOld = dayOf(c.cost.at) !== dayOf(Date.parse(today()));
      const { by: profit, profit: makes, ...his } = worthShown(c, { costs, bound: c.cost.bound, old: isOld });
      return { id: c.id, name: c.target.name, says: names[i], day: dayOf(c.cost.at), bound: c.cost.bound, costs, isOld, ...his, profit, makes };
    });
  }

  shown(crafts, { market } = {}) {
    const { sales, moved } = this.#got;
    const { kind, on, budget: asked } = this.#asked;
    const most = amountOf(asked);
    const budget = asked && divOf(most, market);
    const his = this.#his(crafts, market?.league);
    const canProfit = his.some((c) => c.profit !== undefined);
    const by = canProfit || this.#asked.by !== 'profit' ? this.#asked.by : 'hot';
    const all = salesRows(sales ?? { bases: [] }, { budget, kind, by, crafts: his, known: this.#known });
    const day = sales && dayOf(Date.parse(sales.day));
    const chosen = all.find((r) => r.name === on) ?? all[0];
    return {
      by, kind, budget: most.n, budgetIn: most.unit, canProfit, waiting: Boolean(this.#looking && !sales && !this.#got.error), notHere: this.#got.notHere, day, marks: this.#marks(market?.league),
      rows: all.map((r) => ({ name: r.name, on: r === chosen, outline: outlineOf(this.#known.get(r.name)), sold: r.sold ? perDay(r.sold) : undefined, median: r.median === undefined ? undefined : div(r.median), most: r.most === undefined ? undefined : bandOf(r.most), profit: r.best?.makes, about: this.#aboutRow(r) })),
      chosen: chosen && this.#chosenShown(chosen, his, { sales, day, league: market?.league, budget }), moved: moved?.map((m) => ({ ...m, icon: iconOf(m.name), chaos: digits(m.chaos), up: m.by > 0, by: perDay(Math.abs(m.by) * 100), since: dayOf(m.since) })),
    };
  }

  #aboutRow({ unlisted, days, best }) {
    const counted = unlisted ? "poe2fun.com doesn't list it." : days > 1 ? `Average of the last ${days} days they have.` : 'They have one day so far.';
    return best ? `${counted}\nProfit by the prices of ${best.day}. ${best.typed.says}` : counted;
  }

  #chosenShown({ name, bands, total, unlisted, perDay: all }, his, { sales, day, league, budget = Infinity }) {
    const top = Math.max(...bands, 1);
    const often = sales?.often[name];
    return {
      name, about: unlisted ? "poe2fun.com doesn't list it." : `${perDay(all)} sold a day, at every price.`, outline: outlineOf(this.#known.get(name)), bands: unlisted ? [] : bands.map((n, i) => ({ says: bandOf(i), n, share: (100 * n) / top, over: BANDS[i] > budget, tip: `${n} of ${total} on ${day}.` })),
      often: often?.map(([what, n]) => ({ what, n })), trade: tradeUrl({ league, baseName: name, rarity: 'rare', stats: [] }),
      crafts: his.filter((c) => c.name === name).map(({ id, says, costs, bound, isOld, day: from, sells, sellsIn, typed, makes }) => ({ id, name: says, bound, costs: div(costs), old: isOld, day: from, sells, sellsIn, typed, profit: makes })),
    };
  }

  /** What he has to know about these numbers before he goes by them. */
  #marks(league) {
    const { sales, error, noWeek } = this.#got;
    const isOld = sales && (sales.stale || Date.now() - Date.parse(sales.day) > OLD);
    return [
      error && `poe2fun.com ${error}.`, sales && (error || isOld) && `What sells is from ${dayOf(Date.parse(sales.day))}.`, sales && league && sales.league !== league && `What sells is for ${sales.league}, and your prices are for ${league}.`,
      noWeek,
    ].filter(Boolean);
  }
}
