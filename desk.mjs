// What the windows can do: read an item, solve it, walk through it a move at a time, and pick one up again. It keeps one picture of where he is and
// every page is drawn from that (`shown`), so a window that's closed and opened again shows the same thing.
import { isDeepStrictEqual } from 'node:util';
import { choicesFor, climb, Costed, craftOf, withAny } from './climb.mjs';
import { cost, engineFile, readGiven, roomOn } from './craft.mjs';
import { inTurn, liveFeeds, readFeeds } from './feeds.mjs';
import { CHEAPEST, TIMES } from './pace.mjs';
import { aboutOf, askedAgain, asOne, atTime, craftOf as craftKept, ended, figuresOf, finishedItem, fitting, hisOwn, isBegun, isClosed, isCostAsIn, isForWhite, isPlan, isUncounted, jobAt, nameOf, onlyOn, isPlanFor, otherBase, planIn, planned, quickly, rated, startedOf, timeOf, unless, unplanned, walksOf, withSells, worthOf } from './plans.mjs';
import { heldItem, modNamed, readItem, readTarget, readWhite, socketsOn } from './read.mjs';
import { isOutdated, squeeze, stamp } from './packed.mjs';
import { bringBack, isSame, isSameItem, keepPart, keepSale, likest, partOf, putBack, remove, save, savedCrafts, saveOver, setAside } from './saves.mjs';
import { Shelf } from './shelf.mjs';
import { shownOf } from './shown.mjs';
import { gameData, isSocketed, modLabel } from './solve.mjs';
import { Followed, inClimb } from './progress.mjs';
import { SOON, solvedFor, SPEEDS, URGENT } from './speeds.mjs';
import { asGoodLink } from './trade.mjs';
import { askedFor, holdsAt, levelFor, loweredTo, modsOn, tiersOf, withAll, withLevel, withOpen, withTier } from './tiers.mjs';
import { canGoBack, clickedOn, doneAhead, fittedTo, isOldCard, isOurs, isShut, markOf, NEW_BASE, PASTED, placeOf, plainSteps, plansBeside, relisted, replanned, stepOn, stepsFrom, wentBack, wentTo } from './trail.mjs';
import { Trends } from './trends.mjs';
import { amountFrom, basePrice, divOf, isPlain, isText, moreChoices, numberFrom, oneOf, readAs, repriced, saleOf, saleOver, sellsFrom, sellsLike, today, typedPrice, written } from './typed.mjs';
import { VaalPage } from './vaal-view.mjs';
import { Whole } from './whole.mjs';
import { lastCard, missingFrom, openingCard, pastedRows, rolledOn } from './views.mjs';

const WHITE = /^Rarity: Normal\s*$/im;
const DEAD = ['ok', 'no'];
const RUNE = ['use', 'keep']; // the rune socket: whether Astrid's Creativity may go in, or it stays free
const AT_ONCE = ['see', 'stop']; // these never wait for a price
const HOW = ['exact', 'close', 'value']; // 1:1, the most a budget makes, or the most for the money
const VIEWS = ['craft', 'versions', 'move', 'materials', 'vaal', 'continue', 'market', 'saved'];
const PLACES = ['solved', 'move', 'resume']; // where something can be solved for

/** The planner behind the windows. `changed` is called whenever there's something new to draw, and `going` with how far along the answer for a page is, in percent. `time` is the time setting he starts with. The check passes its own `feeds` and `costing`. */
export class Desk {
  #data = gameData();
  #walks = new Set(); // the plans on the desk that can be walked through
  #fitting; // the plan his steps are being looked up in
  #closed = new WeakSet(); // and those that no longer can: a step of his may still name one
  #costed = new Costed(); // the versions of the item he asked about last
  #later = new Map(); // the plans being made for crafts he keeps, by the craft (#planLater)
  #turn = inTurn(() => this.open());
  #doing = new Set(); // what he asked for and isn't done
  #leaving = Promise.withResolvers();
  #isLeaving = false; // the program is stopping
  #shelf; #far; #trends;
  #vaal = new VaalPage({ data: this.#data, league: () => this.#state.market?.league, changed: () => this.changed() });
  #whole = new Whole({ move: () => this.#state.move, put: (part) => this.#in('move', part), turnTo: (at, how) => this.#turnTo(at, how), list: (job) => this.#list(job) });
  #state = { view: 'craft', craft: { choices: {}, locks: [], any: [], settings: { how: 'exact', speed: 'normal', dead: 'ok', rune: 'use' }, prices: {} }, resume: { choices: {} }, deleted: [] };

  constructor({ time = CHEAPEST, feeds = liveFeeds(), costing = cost, changed = () => {}, going = () => {}, log = console.error, market, planner = () => ({}) } = {}) { Object.assign(this, { feeds, costing, changed, log, planner }); this.#far = new Followed((place, percent) => going(place === 'solved' ? 'versions' : place, percent)); this.#shelf = new Shelf(log); this.#trends = new Trends({ data: this.#data, items: engineFile('base_items.json').items, log, changed: () => this.changed(), ...market }); this.#state = { ...this.#state, craft: { ...this.#state.craft, settings: { ...this.#state.craft.settings, time } } }; stamp(); }

  /** Changes what's on the desk, and lets go of the plans nothing on it needs any more. */
  #set(part) {
    this.#state = { ...this.#state, ...part, ...(part.view && { opening: undefined }), ...(part.view && part.view !== 'saved' && { deleted: [] }) }; // what he deleted can be put back until he leaves the page
    const { solved, move, resume } = this.#state;
    const needed = new Set([...walksOf(solved), ...plansBeside(move).map((p) => p.walk), move?.job.walk, move?.list?.walk, move?.solved?.walk, resume.solved?.walk].filter((walk) => walk && !this.#closed.has(walk)));
    for (const walk of this.#walks) if (!needed.has(walk)) { this.#closed.add(walk); walk.close(); }
    for (const walk of needed) if (!this.#walks.has(walk)) walk.listed?.then(() => this.#listed(walk)).catch((e) => { this.log(e); this.changed(); });
    this.#walks = needed;
    this.changed();
  }
  /** The lines of Whole plan are in, for that plan: they're drawn, and kept with it where it's on disk. A craft that's gone on to a newer plan since keeps that one. */
  #listed(walk) {
    if (!this.#walks.has(walk)) return;
    this.#shelf.grew({ walk });
    const { move, solved } = this.#state;
    if (move?.card && [move.job, move.list, ...plansBeside(move)].some((p) => p?.walk === walk) && savedCrafts().some((s) => s.id === move.id)) this.#keep(); // he can have deleted it meanwhile
    const kept = solved?.walk === walk && this.#keptCraft();
    if (kept && isCostAsIn(kept, this.#about(solved))) this.#keepPlan(solved, kept);
    this.changed();
  }
  /** Finds them again, for one from disk that has none. */
  async #list({ walk }) { const found = walk.relist(); this.changed(); try { await Promise.race([found, this.#leaving.promise]); } finally { this.#listed(walk); } }
  #in(place, part) { this.#set({ [place]: { ...this.#state[place], ...part } }); }

  /** Fetches what there is to know before anything is crafted: the prices, and what's newer than the planner's records. */
  async open() {
    try {
      const read = await readFeeds(await this.feeds(), this.#data);
      this.#set({ ...read, noPrices: undefined });
      for (const s of savedCrafts()) if (!s.league) save({ ...s, saved: true, league: read.market.league, underWay: !s.done }, new Date(s.at)); // from before they had one
    } catch (e) { if (!isPlain(e)) throw e; this.#set({ noPrices: e.message }); }
  }

  /**
   * Lets go of everything, for when the program stops. It's done once what he clicked last and what he saved is on disk: a step is only kept when its next card
   * is there, and that comes from a plan. Nothing is solved any more.
   */
  async close() {
    this.#isLeaving = true;
    this.#leaving.resolve();
    for (const place of PLACES) this.#solving(place)?.stop?.abort();
    for (const { stop } of this.#later.values()) stop.abort();
    while (this.#doing.size) await Promise.allSettled(this.#doing);
    for (const walk of this.#walks) { this.#closed.add(walk); walk.close(); }
    this.#walks = new Set();
    await this.#shelf.done();
  }
  /** What stops a solve. While the program is stopping that's stopped before it starts. */
  #stopper() { const stop = new AbortController(); if (this.#isLeaving) stop.abort(); return stop; }

  /** What's being solved for one of the places on the desk, or was. */
  #solving(place) { return place === 'solved' ? this.#state.solved : this.#state[place]?.solved; }

  /** The prices as they are now, for Market trends. */
  async #priced() {
    await this.open();
    const { market, names } = this.#state;
    return market ? { market, names, feed: (await this.feeds()).prices.feed, currency: engineFile('currency.json') } : {};
  }

  // ---- What he can do
  /** Does one of the things a page can ask for. An Error says what's wrong with the asking. */
  async do(what, given = {}) {
    const doing = this.#do(what, given);
    if (AT_ONCE.includes(what)) { await doing; return; } // nothing of his is lost with those
    this.#doing.add(doing);
    try { await doing; } finally { this.#doing.delete(doing); }
  }
  async #do(what, given) {
    if (!Object.hasOwn(Desk.CAN, what)) throw new Error("I don't know how to do that.");
    const turn = !AT_ONCE.includes(what) && this.#turn(Object.values(given).some((x) => /^[\d.]+c$/.test(x))); // chaos counts at the prices of now, and not of when he pasted
    if (turn) await turn;
    await Desk.CAN[what](this, given);
    if (!this.#isLeaving) await this.#whole.fill();
  }

  static CAN = {
    see: (desk, { view }) => { if (view === 'materials' && !desk.#state.move?.list) throw new Error('Nothing is being crafted.'); desk.#set({ view: oneOf(view, VIEWS, 'window') }); return view === 'market' ? desk.#trends.look(() => desk.#priced()) : undefined; },
    trend: (desk, given) => desk.#trends.set(given, desk.#state.market),
    sellsFor: (desk, { id, div }) => { desk.#trends.sells(desk.#saved(id), div, desk.#state.market); },
    read: (desk, { text }) => desk.#read(text, {}),
    choose: (desk, { place, ...what }) => desk.#choose(oneOf(place, ['craft', 'move', 'resume', 'vaal'], 'place'), what),
    settings: (desk, { how, speed, dead, rune, time }) => { const { settings, mine } = desk.#state.craft; const now = { how: oneOf(how ?? settings.how, HOW, 'way to ask'), speed: oneOf(speed ?? settings.speed, SPEEDS, 'speed'), dead: oneOf(dead ?? settings.dead, DEAD, 'setting'), rune: oneOf(rune ?? settings.rune ?? RUNE[0], RUNE, 'setting'), time: oneOf(time ?? settings.time, TIMES, 'time setting') }; desk.#in('craft', { settings: now, mine: mine && { ...mine, ...(how && { how }), ...(speed && { speed }), ...(dead && { dead }), ...(rune && { rune }), ...(time && { time }) } }); },
    lock: (desk, { name }) => { const { given, locks, any } = desk.#state.craft; oneOf(name, Object.keys(given?.want ?? {}).filter((n) => !any.includes(n)), 'affix'); desk.#in('craft', { locks: locks.includes(name) ? locks.filter((n) => n !== name) : [...locks, name] }); },
    any: (desk, { name }) => desk.#leaveOpen(name),
    tier: (desk, { name, tier }) => desk.#ask((craft, modOf) => withTier(craft, oneOf(name, Object.keys(craft.given.want), 'affix'), tier, modOf)),
    tiers: (desk, { tier }) => desk.#ask((craft, modOf) => withAll(craft, tier, modOf)),
    level: (desk, { level }) => desk.#ask((craft, modOf) => withLevel(craft, numberFrom(level, 'The item level', 1), modOf)),
    solve: (desk, { base, prices, budget }) => desk.#solve(base, prices, budget),
    sells: (desk, { of, div }) => desk.#sells(of, div),
    halfway: (desk, { base }) => desk.#halfway(base),
    reprice: (desk, { prices }) => { const { asked } = desk.#state.solved?.job ?? {}; if (!asked) throw new Error('There is no plan to change a price of yet.'); return desk.#solveOver(prices); },
    keepSocket: (desk) => { if (!desk.#state.solved?.facts?.socket) throw new Error("This plan doesn't use the rune socket."); const { settings, mine = settings } = desk.#state.craft; desk.#in('craft', { mine }); return desk.#solveOver({}, { rune: 'keep' }); }, // for this item, and his own setting comes back with the next
    version: (desk, { key }) => desk.#version(key),
    time: (desk, { time }) => desk.#time(oneOf(time, TIMES, 'time setting')),
    stop: (desk) => desk.#stop(),
    price: (desk, { name, price }) => desk.#price(name, price),
    start: (desk) => desk.#start(),
    pick: (desk, { result, used, card }) => desk.#pick(result, used, card),
    look: (desk, { look, card }) => desk.#look(look, card),
    back: (desk, { card }) => desk.#back(card),
    step: (desk, { to, card }) => desk.#goTo(to, card),
    paste: (desk, { text }) => desk.#paste(text, {}),
    spent: (desk, { div }) => desk.#spend(numberFrom(div, 'What you spent'), false),
    sold: (desk, { div }) => desk.#sold(div),
    again: (desk) => desk.#again(),
    anew: (desk) => desk.#anew(),
    reset: (desk) => desk.#reset(),
    undo: (desk) => desk.#undo(),
    save: (desk) => desk.#saveIt(),
    open: (desk, { id }) => desk.#openSaved(id),
    delete: (desk, { id }) => desk.#delete(id),
    restore: (desk, { id }) => desk.#restore(id),
    bringBack: (desk) => { bringBack(); desk.changed(); },
    soldFor: (desk, { id, div }) => desk.#soldFor(id, div),
    target: (desk, { id }) => { desk.#state.resume.solved?.stop?.abort(); desk.#set({ resume: { choices: {}, target: desk.#saved(id).id } }); },
    hold: (desk, { text }) => desk.#hold(text, {}),
    clear: (desk) => { desk.#state.resume.solved?.stop?.abort(); desk.#set({ resume: { choices: {}, target: desk.#state.resume.target } }); },
    route: (desk, { route }) => { oneOf(route, desk.#ways(), 'route'); desk.#in('resume', { open: route }); },
    resume: (desk) => desk.#resume(),
    whole: (desk, given) => desk.#whole.do(given),
    vaal: (desk, { page }) => desk.#vaalFrom(oneOf(page, ['move', 'continue'], 'page')),
    vaalItem: (desk, { text }) => desk.#vaal.read(text),
    vaalCounts: (desk, { affix }) => desk.#vaal.toggle(affix),
    vaalPrice: (desk, { name, price }) => desk.#vaal.price(name, price),
  };

  // ---- Craft
  async #read(text, choices) {
    if (!isText(text)) throw new Error("That isn't an item copied from the game.");
    this.#set({ opening: undefined }); // this is what he wants now
    await this.open(); // the hour may be over
    const { prices } = await this.feeds();
    const { value: item, asks, error } = readAs(() => readTarget(text, this.#data, choices));
    const { value: given, error: unfit } = item ? readAs(() => readGiven(text, prices, choices)) : {};
    const { craft } = this.#state;
    const wrong = error ?? unfit;
    if (wrong && craft.item) throw new Error(wrong); // what he had is still there
    this.#solving('solved')?.stop?.abort();
    const level = given && levelFor(given, this.#modsIn(given));
    const isAlike = item?.baseId === craft.item?.baseId && level === (craft.level ?? craft.given?.level);
    this.#set({ view: 'craft', solved: undefined, ...(given && { undo: undefined }), craft: { ...craft, ...hisOwn(craft), ids: [], text, choices, item: given && item, given, level, own: level, raised: [], worst: {}, locks: [], any: [], asks, error: wrong, needs: undefined, ...(!isAlike && { base: undefined, baseDay: undefined, prices: {}, since: undefined }) } }); // pasted over a plan, it's what he wants next
  }

  /** Lets one affix be anything, or asks for it again. */
  #leaveOpen(name) {
    const { given, any, locks } = this.#state.craft;
    const names = Object.keys(given?.want ?? {});
    oneOf(name, names, 'affix');
    const next = any.includes(name) ? any.filter((n) => n !== name) : [...any, name];
    if (next.length === names.length) throw new Error('At least one affix has to stay.');
    this.#in('craft', { locks: locks.filter((n) => n !== name), ...withOpen(this.#state.craft, next, this.#modsIn(given)) });
  }
  /** Changes the worst tiers he'll take, or the item level of his base. */
  #ask(change) {
    const { craft } = this.#state;
    if (!craft.given) throw new Error('Paste an item first.');
    this.#in('craft', change(craft, this.#modsIn(craft.given)));
  }
  /** The modifiers of a craft, by their names in it. The first says what's wrong with a name it doesn't know, and the other leaves it out. */
  #modIn({ base }) { return (name) => modNamed(this.#data, base, name); }
  #modsIn({ base }) { return modsOn(base, this.#data); }
  #runeOf = (mod) => this.#state.names?.get(`rune:${mod.rune}`);
  /** What he pasted at the tiers and the item level he asks for, without the affixes that may be anything, and that with his settings: what's to be made. */
  #wanted(craft = this.#state.craft) { const { given, any } = craft; return given && withAny(askedFor(craft, this.#modsIn(given)), any, this.#modIn(given), this.#runeOf); }
  #target(craft = this.#state.craft) {
    const wanted = this.#wanted(craft);
    const { dead, rune } = craft.settings;
    return wanted && { ...wanted, ...(dead === 'no' && { fracturedJunk: 'no' }), ...(rune === 'keep' && socketsOn(this.#data.bases.get(wanted.base)) && { astrid: 'no' }) };
  }

  /** Stops the solve on the page he's looking at. The versions there are so far stay, and otherwise it's what was there: the plan before this one too, with the prices that was made with. */
  #stop() {
    const { view, craft, solved } = this.#state;
    if (view === 'move') { this.#solving('move')?.stop?.abort(); this.#in('move', { solved: undefined }); return; }
    solved?.stop?.abort();
    const { before } = solved ?? {};
    if (solved?.facts) this.#set({ solved: ended(solved) });
    else if (before?.view === 'versions') this.#set({ view: 'versions', solved: before.solved, craft: { ...craft, ...before.paid } }); else this.#set({ view: 'craft', solved: before?.solved });
  }

  /** What he said a line is, or which level the item is, and the reading again with that. */
  #choose(place, what) {
    if (place === 'vaal') return this.#vaal.choose(what);
    const { text, choices, asks } = this.#state[place];
    const more = moreChoices(asks, choices, what);
    return { craft: () => this.#read(text, more), move: () => this.#paste(text, more), resume: () => this.#hold(text, more) }[place]();
  }

  /** Solves what he pasted. Without a `base` it's the one he gave before, which stays as old as it is. `chosen` is the version he clicked the last time, and `clicked` the time setting. The cheapest is always first, because the others go by it. */
  async #solve(base, prices = {}, typed = this.#state.craft.budget, chosen = undefined, clicked = undefined) {
    if (this.#state.craft.settings.how === 'close' && /c$/.test(typed)) await this.open(); // so does a budget he typed before
    const { view, solved: last, craft: { given, worst, level = given?.level, text, settings, locks, any, prices: earlier, since, base: had, baseDay, baseLevel } } = this.#state;
    if (!given) throw new Error('Paste an item first.');
    const plan = planIn(last);
    const before = plan && { solved: plan.stop ? ended(plan) : plan, view, paid: { base: had, baseDay, baseLevel, prices: earlier, since } };
    const [paid, day] = base === undefined && had ? [had, baseDay] : [basePrice(base), today()];
    const budget = settings.how === 'close' ? amountFrom(typed, 'Your budget') : undefined;
    const most = budget && divOf(budget, this.#state.market);
    const own = repriced({ prices: earlier, since }, Object.fromEntries(Object.entries(prices).map(([name, c]) => typedPrice(name, c, this.#state.names))));
    this.#in('craft', { base: paid, baseDay: day, baseLevel: level, budget: budget ? written(budget) : this.#state.craft.budget, ...own, needs: undefined });
    const all = repriced({ prices: { ...own.prices, base: paid }, since: { ...own.since, base: day } }, {});
    const job = { target: this.#target(), settings: atTime(settings), asked: { given, worst, level, settings, locks, any, budget: this.#state.craft.budget }, ...all, roomPasted: roomOn(text) };
    const pace = { time: clicked ?? settings.time, clicked: Boolean(clicked) };
    if (settings.how !== 'exact') await this.#climb(job, { locks, budget: most, chosen, before, pace });
    else if (await this.#work('solved', job, { view: 'versions' }, { before }, { feeds: this.feeds(), isQuick: pace.time !== CHEAPEST }) && pace.time !== CHEAPEST) await this.#toPace(pace);
    const { solved } = this.#state;
    if (solved?.needs) this.#set({ view: 'craft', solved: before?.solved, craft: { ...this.#state.craft, needs: solved.needs } });
    else this.#keepUp();
  }

  /** The plan on Versions again, asked the way it was but for `changed` settings, whatever Craft says by now, and on the version and the time setting he clicked. */
  #solveOver(prices, { time, ...changed } = {}) {
    const { job: { asked } = {}, climb } = this.#state.solved ?? {};
    if (asked) this.#in('craft', { ...asked, settings: { ...(asked.settings ?? this.#state.craft.settings), ...changed }, own: asked.level, raised: [], any: (asked.any ?? []).filter((name) => name in asked.given.want) }); // a lesser version of it is an item of its own
    const { budget } = this.#state.craft;
    return this.#solve(undefined, prices, budget, climb?.chosen, time ?? (climb?.pace?.clicked ? climb.pace.time : undefined));
  }

  /**
   * Solves this for one of the places on the desk instead of what was there, and says whether it got to the end. The desk shows how long it's been at it until
   * then, and `more`: whether it's the same craft `anew`, and the plan `before` it. `isQuick` is for only the plan and what it costs, whatever his speed, and `feeds` whose prices it goes by.
   */
  async #work(place, job, also = {}, more = {}, { feeds, isQuick } = {}) {
    this.#solving(place)?.stop?.abort();
    const stop = this.#stopper();
    const mine = { job, stop, since: Date.now(), ...more };
    const put = (solved, rest) => this.#set({ ...rest, ...(place === 'solved' ? { solved } : { [place]: { ...this.#state[place], solved } }) });
    put(mine, also); // only now: by the time it's done he may be looking at something else
    const done = await this.#solved(isQuick ? quickly(job) : job, stop.signal, { feeds, first: URGENT, said: this.#far.follow(place, stop) });
    if (this.#solving(place) !== mine) { done.walk?.close(); return false; } // he stopped it, or asked for something else
    put({ job: rated(job, done.facts), since: mine.since, feeds, isQuick, ...(done.error && { before: more.before }), ...done });
    return true;
  }

  /** The facts of a craft and its plan, by the desk's own prices and solver (solvedFor). */
  #solved(job, signal, how = {}) { return solvedFor(job, signal, { costing: this.costing, log: this.log, ...how, feeds: how.feeds ?? this.feeds() }); }

  // ---- Lesser versions of what he asked for
  /**
   * Costs lesser versions of a craft, each as Quick would, and shows the one his way of asking picks as soon as there is one. The one he clicks himself stays. Then it
   * goes on to the time setting he picked, and tries the guesses about what's on the page, if his speed has any. `made` has every version costed, by its `key`, and they're told apart at Cheapest.
   */
  async #climb(job, { locks, budget, chosen, before, pace }) {
    this.#solving('solved')?.stop?.abort();
    const feeds = this.feeds(); // one hour's prices for all of them, or they can't be told apart by cost
    feeds.catch(() => {}); // each solve says so itself
    const { target } = job;
    const modOf = this.#modIn(target);
    const worst = Object.fromEntries(Object.entries(tiersOf({ ...job.asked, given: job.asked.given }, modOf)).map(([name, tiers]) => [name, tiers.worst]));
    const choices = choicesFor(target, locks, modOf, worst);
    const stop = this.#stopper();
    const { signal } = stop;
    const far = inClimb(this.#far.follow('solved', stop));
    const unpriced = new Set();
    const lacks = {}; // why an affix can't be had as he asked for it, by its place in `choices`: a price it `needs`, or an `error`
    this.#set({ view: 'versions', solved: { job, stop, since: Date.now(), before, climb: { choices, made: {}, keys: [], unpriced: [], lacks, budget, asked: budget && job.asked.budget, feeds, chosen, pace } } });
    const as = (version) => ({ ...job, target: craftOf(target, choices, version, this.#runeOf) });
    const known = await this.#costed.at(job, feeds);
    if (signal.aborted) return;
    const priced = async (version, until, how) => {
      const mine = as(version);
      const want = JSON.stringify(mine.target.want);
      if (known.has(want)) return { facts: known.get(want) }; // costed before, for another budget: its plan is made again if he starts it
      const got = await this.#solved(quickly(mine), until, { ...how, feeds });
      if (got.facts) known.set(want, got.facts);
      return got;
    };
    const alone = async (version) => {
      const { facts, needs, error } = await priced(version, signal, { walks: false, first: SOON, far: { first: far.first } });
      const place = version.findIndex(Boolean);
      if (needs) unpriced.add(needs);
      if (!facts && version[place] === choices[place].tiers.length - 1) lacks[place] = { needs, error };
      return facts?.total ?? Infinity;
    };
    const solve = async (version, until, isNext) => {
      far.next();
      const { facts, walk, ...wrong } = await priced(version, until, { first: isNext ? SOON : 1, far: { first: far.rest } });
      if (wrong.needs) unpriced.add(wrong.needs);
      if (until.aborted || !facts) { walk?.close(); return { error: 'Stopped.', ...wrong }; }
      const key = version.join();
      const asGood = await asGoodLink(facts.craft, this.#data, { league: facts.market.league }, { choices, version });
      if (until.aborted) { walk?.close(); return { error: 'Stopped.' }; }
      this.#climbed({ made: { ...this.#state.solved.climb.made, [key]: planned({ version, asGood }, { job: as(version), facts, walk }) } });
      return { key, ...figuresOf(facts) };
    };
    const shown = ({ versions, pick, over, final, whole, failed }) => {
      const { chosen, made } = this.#state.solved.climb;
      const his = made[chosen] && !versions.some((v) => v.key === chosen) ? [{ key: chosen, avg: made[chosen].avg }] : []; // it keeps its tab, whatever comes in after
      this.#climbed({ keys: [...versions, ...his].toSorted((a, b) => a.avg - b.avg).map((v) => v.key), pick: pick?.key, over, final, whole, unpriced: [...unpriced] }, made[chosen] ? chosen : pick?.key, !pick && failed[0]);
    };
    await climb({ choices, solve, alone, budget, shown, signal, also: chosen?.split(',').map(Number) });
    if (signal.aborted) return;
    this.#set({ solved: ended(this.#state.solved) });
    await this.#toPace();
  }

  /** Changes what's known of the versions, and puts the one with this `key` on the page. `wrong` is why there's none. */
  #climbed(part, key = this.#state.solved.key, wrong = undefined) {
    const { solved } = this.#state;
    const climb = { ...solved.climb, ...part };
    const on = climb.made[key];
    this.#set({ solved: { ...solved, climb, key, ...(on && { job: on.job, facts: on.facts, walk: on.walk, before: undefined, error: undefined, needs: undefined }), ...(wrong && { error: wrong.error, needs: wrong.needs }) } });
  }

  /** The version he clicks. */
  async #version(key) {
    const { solved } = this.#state;
    if (!solved?.climb?.keys.includes(key)) throw new Error("I don't have that version.");
    if (key === solved.key) { this.#climbed({ chosen: key }); return; } // it's on the page already, and goes on with what it's at
    this.#leave();
    const { made } = solved.climb;
    this.#climbed({ chosen: key, ...(solved.key in made && { made: { ...made, [solved.key]: onlyOn(made[solved.key]) } }) }, key);
    if (!this.#state.solved.stop) { await this.#toPace(); this.#keepUp(); }
  }
  /** Stops what was still being worked out about the version on the page, because he's going on to something else there. */
  #leave() { const { solved } = this.#state; if (!solved.weighing) return; solved.stop?.abort(); this.#set({ solved: { ...solved, stop: undefined, weighing: false } }); }

  // ---- What his time is worth (pace.mjs)
  /** The time setting he clicks, for the version on the page. It stays, also on the other versions. A plan from disk has no prices beside it to work another out by, so that's all done again. */
  async #time(time) {
    const { solved } = this.#state;
    if (!isPlan(solved)) throw new Error('There is no plan yet.');
    if (solved.stop && !solved.weighing) return; // versions are still coming in, and there are no such tabs until then
    const pace = { time, clicked: true };
    if (time === (solved.weighing === 'time' ? solved.timing : timeOf(solved.job))) { if (solved.climb) this.#climbed({ pace }); return; } // it goes on with what it's at
    if (!solved.feeds && !solved.climb) { await this.#solveOver({}, { time }); return; }
    this.#leave();
    await this.#toPace(pace);
    this.#keepUp();
  }
  /** Puts the version on the page at the time setting he wants, worked out first where it isn't yet, and then tries the guesses about it. One that only the setting asks for stays off the page where it's over his budget. */
  async #toPace(pace = this.#state.solved?.climb?.pace ?? { time: CHEAPEST }) {
    if (!isPlan(this.#state.solved)) return;
    this.#set({ solved: asOne(this.#state.solved) });
    this.#climbed({ pace });
    const { solved: { key, climb: { made, budget } } } = this.#state;
    const fits = ({ facts }) => Boolean(facts) && (this.#state.solved.climb.pace.clicked || budget === undefined || figuresOf(facts).most <= budget);
    const there = made[key].times[pace.time];
    if (there?.facts) this.#planned(there, fits(there)); else if (!await this.#solveAgain(jobAt(made[key], pace.time), 'time', fits)) return;
    await this.#weigh();
  }
  /** Keeps this plan with the version on the page, and puts it there if it `isOn`. */
  #planned(plan, isOn) { const { key, climb: { made } } = this.#state.solved; this.#climbed({ made: { ...made, [key]: planned(made[key], plan, isOn) } }); }

  /** Tries the guesses about the version on the page, once, if his speed has any. */
  async #weigh() {
    const { solved } = this.#state;
    const on = solved.climb.made[solved.key];
    if (on && !on.weighed && on.job.settings.speed !== 'quick') await this.#solveAgain(on.job, 'odds');
  }

  /** Solves the version on the page again, for what a quick solve for its cost left out: the guesses about it (`odds`), a plan to walk through (`steps`), or one at another `time` setting, which goes on the page if it `fits`. Says whether it got to the end. */
  async #solveAgain(job, why, fits = () => true) {
    const { solved } = this.#state;
    const stop = this.#stopper();
    const isOdds = why === 'odds';
    this.#set({ solved: { ...solved, stop, since: Date.now(), weighing: why, timing: job.settings.time } });
    const { facts, walk, error } = await this.#solved(isOdds ? job : quickly(job), stop.signal, { feeds: solved.climb.feeds, first: isOdds ? undefined : URGENT, said: this.#far.follow('solved', stop) });
    if (stop.signal.aborted) { walk?.close(); return false; }
    this.#set({ solved: { ...this.#state.solved, stop: undefined, weighing: false } });
    this.#planned({ job, ...(facts && { facts, walk }), weighed: Boolean(isOdds && facts), ...(why === 'time' ? { error } : { unsure: isOdds && error }) }, why === 'time' && fits({ facts }));
    if (why === 'steps' && error) throw new Error(error);
    return true;
  }

  /** What's on Versions with a plan to walk through, made now if it was only costed. Nothing if he stops that, or looks at another version or time setting. */
  async #planOn() {
    const { solved } = this.#state;
    if (solved.climb && !solved.walk) { solved.stop?.abort(); await this.#solveAgain(solved.climb.made[solved.key].job, 'steps'); }
    const { facts, job, walk, key } = this.#state.solved ?? {};
    return key === solved.key && timeOf(job) === timeOf(solved.job) && (walk || !solved.climb) ? { facts, job, walk } : undefined;
  }

  // ---- One move at a time
  async #start() {
    const { solved, view } = this.#state;
    if (!solved?.facts) throw new Error('There is no plan to start yet.');
    solved.stop?.abort();
    const begun = await this.#planOn();
    if (!begun || this.#state.view !== view) return; // he's looking at something else by now, and it starts at once when he comes back
    const { facts } = begun;
    const about = this.#about(begun);
    const his = this.#keptCraft(undefined, begun);
    const old = [his, ...savedCrafts()].find((s) => s && isSame(s, about) && !s.underWay); // one he's part of the way through stays where it is
    const kept = this.#write(old, { ...about, spent: { div: facts.startCost / facts.div, atLeast: false }, done: false, underWay: false, unwanted: undefined, ...(his?.saved && { saved: true }) }); // he pressed Save on this plan
    this.#only(kept.id);
    this.#ours(kept.id);
    this.#noLater(kept.id);
    this.#set({ view: 'move', undo: undefined, solved: begun, move: { job: begun, list: begun, whole: true, id: kept.id, spent: kept.spent } });
    await this.#turnTo(undefined);
  }

  /**
   * Puts the card for this item on the desk. `known` are the lines he pasted and `rolled` those of them that count, which stay until they're lost. `swap` is
   * what to use where the game would refuse the plan's move on it. A white base that needs a rune gets that first, unless it's `socketed`. `paste` is that
   * item as he pasted it, for the Vaal Orb page once it's finished. `runeIn` says that had Astrid's Creativity in it, because to the plan every finished one is the same.
   */
  async #turnTo(at, { known, rolled = this.#state.move.rolled ?? {}, swap, item, socketed, paste, runeIn } = {}) {
    const { job } = this.#state.move;
    this.#in('move', { turning: true }); // so that a second click doesn't count the same move twice
    const { facts, walk } = job;
    const isGone = () => this.#state.move?.job !== job; // he's moved on
    const met = walk ? await unless(isGone, walk.card(at)) : { finished: true, item };
    if (isGone()) return;
    const card = met?.finished && runeIn ? { ...met, item: { ...met.item, socketed: true } } : met;
    if (!card) { this.#in('move', { card: { item: this.#state.move.card.item, waiting: true }, turning: false }); this.#keep(); return; } // a plan made again that doesn't know the item: only a paste can say
    const last = card.finished && facts.last && !this.#state.move.turned;
    const still = Object.fromEntries(Object.entries(rolled).filter(([text]) => card.item?.have.some((h) => h.text === text)));
    const cards = this.#state.move.cards + 1 || 1;
    this.#in('move', { card: last ? { ...lastCard(facts, card.item), last } : socketed ? card : openingCard(facts, card, at), at: card.at ?? at, cards, known, rolled: still, swap, paste, error: undefined, asks: undefined, turning: false });
    if (card.finished && !last) this.#finish(); else { this.#in('move', { finished: false }); this.#keep(); }
    await this.#fit();
  }

  async #pick(result, used, number) {
    const { move } = this.#state;
    const picked = move?.card?.results?.[result];
    if (!picked || move.solved || move.turning || (number ?? move.cards) !== move.cards) return; // a click on a card that's already gone
    const { card, known, spent, job: { facts } } = move;
    const count = used === undefined || used === '' ? 1 : numberFrom(used, 'How many you used', 1);
    const its = (count * card.cost) / facts.div;
    const paid = spent.div + its;
    const isCounted = !card.repeats || used > 0;
    this.#in('move', { ...stepOn(move, clickedOn(card, picked, { used: isCounted ? count : undefined, cost: its, paid }, facts, known)), spent: { div: paid, atLeast: Boolean(spent.atLeast || !isCounted) } }); // kept with what comes next
    if (card.last) { this.#in('move', { cards: move.cards + 1, turned: true, known: undefined, paste: undefined, card: { finished: true, item: card.item } }); this.#finish(); return; }
    await this.#turnTo(picked.at, { socketed: card.first, runeIn: card.item.socketed });
  }

  /** Which of the small items is his, where the next move hangs on how it looks. Nothing was done to it, so it's no step of its own. */
  async #look(look, number) {
    const { move } = this.#state;
    const picked = move?.card?.looks?.[look];
    if (isShut(move, number) || !picked || picked.vague) return;
    await this.#turnTo(picked.at, { known: move.known, socketed: true });
  }

  #back(number) {
    const { move } = this.#state;
    if (isShut(move, number) || !canGoBack(move)) return;
    this.#set({ move: wentBack(move) });
    this.#keep();
    return this.#afresh();
  }
  /** Makes the card he's on anew where an older planner made it. */
  async #afresh() {
    const { job, card, at, known, rolled, swap, paste } = this.#state.move;
    if (job.walk && isOldCard(card)) await this.#turnTo(at, { known, rolled, swap, paste, socketed: !card.first, runeIn: card.item.socketed });
  }
  /** To how it all was right after one of the steps he took. If the plan that one goes by is gone, this one has to have a place for its item. */
  async #goTo(to, number) {
    const { move } = this.#state;
    const step = move?.steps?.[to];
    if (isShut(move, number) || !step?.was || to === move.on) return;
    const { was } = step;
    const isIts = isOurs(move, step, this.#walks);
    if (isIts || was.card.waiting) { this.#set({ move: wentTo(move, to, isIts) }); this.#keep(); await this.#afresh(); return; }
    const isGone = () => isShut(this.#state.move, number) || this.#state.move.job !== move.job;
    const marked = await unless(isGone, fittedTo({ ...move, steps: [step], on: undefined }, this.#walks));
    if (isGone()) return;
    if ((marked?.(step) ?? step).gone) { this.#in('move', { steps: this.#state.move.steps.map(marked ?? ((s) => s)) }); return; }
    this.#in('move', wentTo(this.#state.move, to, false));
    await this.#turnTo(placeOf(was), { known: was.known, rolled: was.rolled, swap: was.swap, socketed: !was.card.first, paste: was.paste, runeIn: was.card.item.socketed });
  }
  /** Looks which of the steps by another plan this one has a place for, one look at a time however fast he clicks on. */
  async #fit() {
    const { job } = this.#state.move;
    const isGone = () => this.#isLeaving || this.#state.move?.job !== job;
    if (this.#fitting === job) return;
    this.#fitting = job;
    try {
      for (let marked; !isGone() && (marked = await unless(isGone, fittedTo(this.#state.move, this.#walks)));) if (!isGone()) this.#in('move', { steps: this.#state.move.steps.map(marked) });
    } finally { if (this.#fitting === job) this.#fitting = undefined; }
  }

  #finish() { const { move } = this.#state; this.#in('move', { finished: true, when: move.finished ? move.when : new Date().toISOString() }); this.#keep(); }

  #spend(div, atLeast) {
    if (!this.#state.move) throw new Error('Nothing is being crafted.');
    this.#in('move', { spent: { div, atLeast: Boolean(atLeast) } });
    this.#keep();
  }
  /**
   * Writes down where he is: what the item in his hand has cost so far, whether it's `done`, because the next one doesn't start from there, the plan he's
   * following and the card he's on. Each finished one stays, sold or not, and with it the craft.
   */
  #keep() {
    const { move } = this.#state;
    const { id, job, list, whole, card, at, cards, known, rolled, swap, paste, spent, turned, finished, when, sold, soldAs, soldOn } = move;
    const kept = this.#saved(id);
    const others = kept.made.filter((m) => m.when !== when);
    const isStill = doneAhead(move) !== undefined; // he only went back to look
    const isIts = Boolean(whole && isPlanFor(list, kept)); // and not for a white base of another level, which costs something else
    save({ ...kept, ...(isIts ? worthOf(list) : { league: job.facts.market.league }), spent, done: Boolean(finished || isStill), underWay: isBegun(move) && !isStill, saved: kept.saved || Boolean(finished && !kept.unwanted), made: isStill ? kept.made : finished ? [...others, { when, spent, ...(sold !== undefined && { sold, soldAs, soldOn }) }] : others });
    keepPart(id, 'now', squeeze({ card, at, cards, known, rolled, swap, paste, spent, turned, finished, when, sold, soldAs, soldOn, whole: isIts, listed: markOf(list), ...plainSteps(move) }));
    if (isIts) this.#shelf.file(id, 'plan', list);
    this.#shelf.file(id, 'held', isIts && job === list ? undefined : job);
    this.#shelf.file(id, 'other', plansBeside(move).filter((p) => p !== job && !(isIts && p === list)).at(-1));
  }
  /** Another item of the same craft: nothing's known of what it cost but its base. */
  #another(atLeast) {
    const { job, list, whole, id, cards } = this.#state.move;
    save({ ...this.#saved(id), unwanted: undefined }); // he deleted the last one, not this
    this.#set({ move: { job, list: whole ? list : undefined, whole, id, cards, spent: { div: job.facts.startCost / job.facts.div, atLeast } } }); // what the last one needed from Continue on isn't what this one does
    this.#keep();
  }
  /** What the next white base goes by: the plan he began with, because his last item's may allow the dead fracture it had, or have no way on. After Continue it's that plan, and there's no list of the whole craft. */
  #whitePlan() { const { job, list, whole } = this.#state.move; return whole ? { job: list } : { job, list: undefined }; }
  /** A white base of the craft he saved, solved anew where no plan he has open will do. */
  #solveWhite({ job }, item, choices = {}, target = this.#saved(this.#state.move.id).target) { return this.#holdOn({ ...job.job, target }, { choices, item, isWhite: true }); }
  #saved(id) { const found = savedCrafts().find((s) => s.id === id); if (!found) throw new Error("That craft isn't saved any more."); return found; }

  /** The item as it is now, pasted: a look at the plan if it's in there, or else a new solve. */
  async #paste(text, choices) {
    if (!this.#state.move) throw new Error('Nothing is being crafted.');
    if (!isText(text)) throw new Error("That isn't an item copied from the game.");
    this.#solving('move')?.stop?.abort(); // the newest paste is the one that counts
    const pasted = {};
    const isGone = () => this.#state.move?.pasted !== pasted;
    this.#set({ view: 'move', move: { ...this.#state.move, solved: undefined, pasted } });
    const isWhite = WHITE.test(text);
    const { value: item, asks, error } = readAs(() => (isWhite ? readWhite(text, this.#data, choices) : readItem(text, this.#data, choices)));
    if (!item) { this.#in('move', { text, choices, asks, error }); return; }
    const plan = isWhite ? this.#whitePlan() : { job: this.#state.move.job };
    const { job } = plan;
    const { target } = job.job;
    if (item.baseId !== target.base) { this.#in('move', { asks: undefined, error: otherBase(item, target, this.#data) }); return; }
    const { craft } = job.facts;
    const wanted = this.#wantedAt(item.level);
    if (isDeepStrictEqual(target.want, wanted) && holdsAt(target, item.level, { data: this.#data, modOf: this.#modsIn(target) })) {
      const { value: held, error: unfit } = isWhite ? {} : readAs(() => heldItem({ ...item, level: craft.level }, craft));
      if (unfit) { this.#in('move', { error: unfit, asks: undefined }); return; }
      const found = isWhite ? isForWhite(job) && { at: [['white', 1]] } : isOutdated(job) ? undefined : await unless(isGone, job.walk?.find(held)); // from here on he goes by what this planner says
      if (isGone()) return;
      if (found) { if (found.grew) this.#shelf.grew(job); this.#in('move', { ...plan, ...stepOn(this.#state.move, PASTED), ...this.#over(isWhite) }); this.#count(item, isWhite); await this.#turnTo(found.at, { ...(isWhite ? { rolled: {} } : this.#hisOn(item, job, { text, choices })), swap: found.instead }); return; }
    }
    const saved = this.#saved(this.#state.move.id).target; // a tier he gave up was for the item he had
    const { asks: short, target: its } = this.#suited(isWhite ? saved : { ...target, want: saved.want }, item, { lower: isDeepStrictEqual(target.want, wanted), ...choices });
    if (short) { this.#in('move', { text, choices, asks: short, error: undefined }); return; }
    await (isWhite ? this.#solveWhite(plan, item, choices, its) : this.#holdOn({ ...job.job, target: its }, { text, choices, item }));
  }
  /** What an item of that level should have of his saved craft: all he wants, or the best of it that can land there. */
  #wantedAt(level) { const { target } = this.#saved(this.#state.move.id); return loweredTo(target, level, this.#modsIn(target))?.want ?? target.want; }
  /** The lines of an item he pasted by what that plan wants, and which of them count. */
  #hisOn(item, { facts: { craft } }, paste) { return { known: pastedRows(item, this.#data, craft), rolled: rolledOn(item, craft, this.#data), paste, runeIn: isSocketed(item) }; }
  /** That target for an item of this level. Where a tier he wants can't land on it that's for him to say: `asks` has what can, and once he's said a `lower` one will do it's the target. */
  #suited(target, { level }, { lower }) {
    const less = loweredTo(target, level, this.#modsIn(target));
    if (!less?.lower.length) return { target };
    return lower ? { target: { ...target, want: less.want } } : { asks: { lines: [], lower: { level, says: less.lower.map(({ mod, tier }) => modLabel(mod, tier)) } } };
  }

  /** A white base after a look back from a finished item is the next one, not a new start of that one. */
  #over(isWhite) { return isWhite && doneAhead(this.#state.move) !== undefined ? { finished: true } : {}; }
  /** What he's spent, once he's pasted this. After a finished one it's another item, unless it's the finished one itself. */
  #count(item, isWhite) {
    const { move } = this.#state;
    if (move.finished && missingFrom(item, move.job.facts.craft, this.#data).length) { this.#another(!isWhite); return; }
    if (!isWhite || move.card?.item.rarity !== 'normal') this.#spend(move.spent.div, isUncounted(move)); // whatever became of the last one isn't counted
  }

  /** The item he pasted solved by itself, because the plan never meets one like it. */
  async #holdOn(job, { text, choices, item, isWhite }) {
    if (!await this.#work('move', { ...job, ...fitting(job, item), holding: isWhite ? undefined : text, choices })) return;
    const { solved, ...move } = this.#state.move;
    if (solved.error) { this.#set({ move: { ...move, asks: undefined, error: solved.error } }); return; }
    this.#set({ move: { ...move, ...stepOn(move, PASTED), ...this.#over(isWhite), job: solved, ...(isWhite && { list: solved, whole: true }) } }); // before the counting, which starts afresh after a finished one and would let go of a plan that isn't in use yet
    this.#count(item, isWhite);
    await this.#turnTo(undefined, { ...(isWhite ? { rolled: {} } : this.#hisOn(item, solved, { text, choices })), item: solved.facts.solved.plan.finished ? finishedItem(solved.facts, this.#data) : undefined });
  }

  async #again() {
    const { move } = this.#state;
    if (!move?.finished) throw new Error("This one isn't finished.");
    const plan = this.#whitePlan();
    const { target } = this.#saved(move.id);
    const isAsked = isDeepStrictEqual(plan.job.job.target.want, target.want); // or his last one couldn't have all of it
    if (!isAsked || !isForWhite(plan.job)) { await this.#solveWhite(plan, { level: isAsked ? plan.job.facts.craft.level : target.level, rarity: 'normal', rows: [] }); return; }
    this.#in('move', plan);
    this.#another(false);
    await this.#turnTo([['white', 1]]);
  }

  /** What it sold for, in div or as "130c". */
  #sold(typed) {
    const { move } = this.#state;
    if (!move?.finished) throw new Error("This one isn't finished.");
    this.#in('move', saleOver(move, saleOf(typed, this.#state.market)));
    if (move.sold === undefined) save({ ...this.#saved(move.id), sells: undefined }); // it goes by this now
    this.#keep();
  }

  // ---- Reset, and the crafts he keeps
  /** The craft he keeps that has the plan on Versions, if there is one: each version he saved is a craft of its own. */
  #keptCraft(crafts = savedCrafts(), solved = this.#state.solved) { return this.#alike(crafts.filter((s) => this.#state.craft.ids?.includes(s.id)), solved); }
  /** One of these `crafts` that's the same as that plan's, from whenever. */
  #alike(crafts = savedCrafts(), solved = this.#state.solved) { const about = crafts.length && isPlan(solved) && this.#about(solved); return about ? crafts.find((s) => isSame(s, about)) : undefined; }
  /** That's one he keeps from now on, and what he typed that it sells for is with it. */
  #ours(id) { const { ids = [], sells } = this.#state.craft; this.#in('craft', { ids: [...new Set([...ids, id])], sells: withSells(sells, nameOf(this.#saved(id).target)) }); }
  /** What he thinks that version sells for, the one on the page or `of` that name: kept with its craft, or on the desk until there is one. */
  #sells(of, typed) {
    const { solved, craft: { sells }, market } = this.#state;
    if (!isPlan(solved)) throw new Error('There is no plan yet.');
    const target = of === undefined ? solved.job.target : JSON.parse(of); // that's its name
    const its = { ...solved, job: { ...solved.job, target } };
    const kept = this.#keptCraft(undefined, its) ?? likest(this.#wantedCrafts(), this.#about(its));
    const others = kept ? this.#wantedCrafts().filter((s) => isSameItem(s, kept) && !isSame(s, kept)) : []; // it sells for as much at any time setting
    if (kept) for (const one of [kept, ...others]) this.#trends.sells(one, typed, market); else this.#in('craft', { sells: withSells(sells, nameOf(target), sellsFrom(typed, market)) });
  }
  /** Keeps what's on Versions now, if it's one of a craft he keeps. While the program is stopping only with its plan, because there's no making that later: the one he has stays. */
  #keepUp() { const { solved } = this.#state; const kept = this.#keptCraft(); if (kept && (solved.walk || (!this.#isLeaving && !isCostAsIn(kept, this.#about(solved))))) this.#keepPlan(solved, kept); }
  /** What's written down of a solved craft: how he asked for it, and what it comes to. */
  #about(solved) {
    const craft = { ...this.#state.craft, ...solved.job.asked }; // with the ones he had crossed off then, whatever Craft says by now
    const isWhole = isDeepStrictEqual(solved.job.target.want, this.#wanted(craft)?.want); // a lesser version isn't what he pasted
    return aboutOf(solved, { ...craft, given: craft.given && askedFor(craft, this.#modsIn(craft.given)) }, isWhole);
  }
  /** Writes down this craft, over `old` where he has it already. Beside another one of the same it starts with what that one sells for. */
  #write(old, craft) { const twin = !old && likest(this.#wantedCrafts(), craft); return saveOver(old, { ...(twin && { sells: sellsLike(twin) }), ...craft }); }
  #wantedCrafts() { return savedCrafts().filter((s) => !s.unwanted); } // not one he deleted
  /** Keeps a craft with the plan on Versions, over `old` where he has it already. What he's crafting goes on by the plan it has, and the next one by this. */
  #keepPlan(solved, old, more = {}) {
    const { move } = this.#state;
    const { id } = this.#write(old, { ...this.#about(solved), ...more });
    this.#only(id, move?.id);
    this.#ours(id);
    if (solved.walk) this.#filePlan(id, solved); else this.#planLater(id, solved);
  }
  #filePlan(id, solved, own) {
    const { move } = this.#state;
    this.#noLater(id, own);
    if (move?.id === id && move.whole) { this.#in('move', relisted(move, solved)); this.#keep(); return; }
    if (move?.id !== id) setAside(id);
    this.#shelf.file(id, 'plan', solved);
  }
  /** Nothing else is made for that craft any more, unless it's the one that's making it (`own`). */
  #noLater(id, own) { const its = this.#later.get(id); if (!its || its.stop.signal === own) return; this.#later.delete(id); its.stop.abort(); }
  /** Makes the plan of a version that was only costed, for the craft he keeps of it, whatever he does meanwhile. Until it's there that craft has its costs and no plan. */
  #planLater(id, solved) {
    if (this.#state.move?.id === id) this.#noLater(id); else this.#filePlan(id, undefined); // the one from before isn't what this costs
    const stop = this.#stopper();
    const done = this.#planFor(id, solved, stop.signal);
    this.#later.set(id, { stop, done });
    done.then((made) => made && this.#linesFor(id, made, stop.signal)).catch(this.log);
  }
  async #planFor(id, { job, climb: its }, signal) {
    const { facts, walk } = await this.#solved(quickly(job), signal, { feeds: its?.feeds });
    if (!walk || signal.aborted) { walk?.close(); return undefined; }
    const { climb } = this.#state.solved ?? {};
    const key = climb?.keys.find((k) => climb.made[k].job === job && !climb.made[k].walk);
    if (key) this.#climbed({ made: { ...climb.made, [key]: planned(climb.made[key], { job, facts, walk }) } }); // still there, so he can start it at once
    const made = { job, facts, walk };
    if (savedCrafts().some((s) => s.id === id)) this.#filePlan(id, made, signal); // he may have deleted it
    return made;
  }
  /** Keeps that plan once more when its lines are in, unless he's crafting it by now: then that's kept by where he is. And lets go of it, where no page needs it. */
  async #linesFor(id, made, signal) {
    const { walk } = made;
    const letGo = () => { if (!this.#walks.has(walk)) walk.close(); };
    signal.addEventListener('abort', letGo);
    if (signal.aborted) letGo();
    await walk.listed?.catch(this.log);
    if (!signal.aborted && walk.lists && this.#state.move?.id !== id && savedCrafts().some((s) => s.id === id)) { this.#shelf.grew({ walk }); this.#shelf.file(id, 'plan', made); }
    await this.#shelf.done();
    if (this.#later.get(id)?.stop.signal === signal) this.#later.delete(id);
    if (!signal.aborted) letGo();
  }
  /**
   * One he hasn't saved is only there while he's on it: this `id`, or the one that's `still` on the desk. If he's part of the way through another it's saved
   * after all, because what he spent would be gone with it, but not if he deleted it.
   */
  #only(id, still) { for (const s of savedCrafts()) if (!s.saved && s.id !== id) { if (s.underWay && !s.unwanted) save({ ...s, saved: true }, new Date(s.at)); else if (s.id !== still) this.#drop(s.id); } }
  /** Takes away what's kept of a craft, and whatever Continue had for it. */
  #drop(id) {
    const { resume } = this.#state;
    if (resume.target === id) { resume.solved?.stop?.abort(); this.#set({ resume: { choices: {} } }); }
    return remove(id);
  }

  #saveIt() {
    const { view, move } = this.#state;
    if (view === 'move' || view === 'materials') { save({ ...this.#saved(move.id), saved: true, unwanted: undefined }); this.changed(); return; }
    if (!isPlan(this.#state.solved)) throw new Error('There is no plan to save yet.');
    const { solved } = this.#state;
    this.#keepPlan(solved, this.#keptCraft() ?? this.#alike(savedCrafts().filter((s) => !s.underWay)), { saved: true, unwanted: undefined }); // one he's part of the way through keeps its own plan
  }

  /** Stops whatever is being solved, lets go of everything but his settings, and is ready for the next item. What he hadn't saved can be put back until then. */
  async #reset() {
    const { view, craft, solved, move } = this.#state;
    for (const place of PLACES) this.#solving(place)?.stop?.abort();
    const plan = planIn(solved);
    const kept = this.#keptCraft(undefined, plan);
    const other = plan?.walk && !kept ? saveOver(undefined, this.#about(plan)).id : undefined; // worked out, and neither saved nor started
    if (other) this.#shelf.file(other, 'plan', plan);
    const isMove = view === 'move' || view === 'materials';
    const was = plan && !plan.walk && !kept ? { solved: unplanned(plan), craft, ...(!isMove && { view: 'versions' }) } : undefined; // only costed, so there's no plan to keep on disk
    const unsaved = savedCrafts().filter((s) => !s.saved).map((s) => s.id);
    const ids = [...new Set([isMove && move.id, other ?? kept?.id, move?.id])].filter(Boolean); // the one he's looking at first
    const lost = [...new Set([...ids, ...craft.ids ?? []])].filter((id) => unsaved.includes(id));
    this.#set({ view: 'craft', solved: undefined, move: undefined, resume: { choices: {} }, craft: { choices: {}, locks: [], any: [], ...hisOwn(craft), prices: {} } });
    await this.#shelf.done();
    const files = lost.map((id) => this.#drop(id));
    if ((lost.length || was) && !this.#state.craft.given) this.#set({ undo: { ids, moving: move?.id, files, was } }); // unless he's on the next one already
  }
  async #undo() {
    const { undo } = this.#state;
    if (!undo) throw new Error('There is nothing to put back.');
    undo.files.forEach(putBack);
    const there = savedCrafts().map((s) => s.id); // one he had saved may be deleted since
    const [id, beside] = undo.ids.filter((i) => there.includes(i));
    if (id) await this.#openSaved(id, beside, undo.moving);
    if (undo.was && this.#state.undo === (id ? undefined : undo)) this.#set({ ...undo.was, undo: undefined });
  }

  /**
   * A craft he kept, where he left it: on its plan, or on the move he was on. One whose plan can't be trusted any more shows what it came to then. With
   * `beside` there were two on the desk, the one that was `moving` and the other on Versions, and both go back.
   */
  async #openSaved(id, beside, moving) {
    this.#set({ opening: id });
    await this.open(); // what's newer than its plan, and which league it is
    await this.#later.get(id)?.done;
    await this.#shelf.done();
    if (this.#state.opening !== id) return; // he's gone on to something else
    this.#set({ opening: undefined });
    const kept = this.#saved(id);
    const { move, craft, market, news } = this.#state;
    if (move?.id === id) { this.#set({ view: 'move' }); return; }
    if (this.#keptCraft()?.id === id && !kept.underWay) { this.#set({ view: 'versions' }); return; }
    for (const place of ['solved', 'move']) this.#solving(place)?.stop?.abort();
    const { mine = craft.settings } = craft; // his own come back after this one, whose are as he had them then
    const both = [kept, ...(beside ? [this.#saved(beside)] : [])].map((c) => ({ craft: c, ...this.#shelf.left(c, { league: market?.league, news, data: this.#data, draw: (part) => this.#drawn({ ...this.#state, ...part }) }) }));
    const onMove = both.find((c) => c.now && (!moving || c.craft.id === moving));
    const { craft: its, plan } = both.find((c) => c !== onMove) ?? both[0];
    if (!beside || !onMove) this.#only(id);
    const onCraft = craftKept(its, this.#data);
    const { given, worst, any } = onCraft;
    this.#set({ view: onMove === both[0] ? 'move' : 'versions', undo: undefined, craft: { ...onCraft, mine }, solved: plan ?? { job: { ...its, asked: { any, given, worst, level: undefined } }, old: its.cost ?? {} }, move: onMove?.now });
    for (const walk of both.flatMap((c) => c.walks)) if (!this.#walks.has(walk)) walk.close(); // opened, and neither page goes by it
    if (onMove) { await this.#afresh(); await this.#fit(); }
  }
  /**
   * The same craft at today's prices, by this planner. On a move, he stays where he is if the new plan knows his item. With a mark closed on it he couldn't
   * paste that, so where the new plan doesn't, he keeps the one he has.
   */
  async #anew() {
    const { view, move } = this.#state;
    if (view !== 'move') { await this.#solveOver(); return; }
    if (!move || move.finished) throw new Error('Nothing is being crafted.');
    const { job, at, card, known, swap } = move;
    const { prices, since } = this.#saved(move.id); // what he typed on Versions since, too
    if (!await this.#work('move', { ...job.job, prices, since }, {}, { anew: true })) return;
    const { solved, ...rest } = this.#state.move;
    if (solved.error) { this.#set({ move: { ...rest, error: solved.error } }); return; }
    const { others = [], now } = solved.facts.solved.plan;
    const isGone = at?.[0][0].startsWith('other ') && !others.some((o) => o.at === at[0][0]); // the route he took isn't one any more, and he's still where they start
    const isLeft = () => this.#state.move?.solved !== solved;
    const fits = await unless(isLeft, solved.walk.fits(isGone ? undefined : at, card.item));
    if (isLeft()) return;
    if (!fits && isClosed(card)) { this.#set({ move: { ...rest, error: "The new plan has no place for an item with this mark on it. Go on with the old one until it's revealed, then paste your item." } }); return; }
    const list = rest.list === job || (rest.whole && !job.job.holding) ? solved : rest.list;
    const { solved: on } = this.#state;
    const isIts = on?.old && on.job.id === rest.id && list === solved && isPlanFor(solved, this.#saved(rest.id)); // and not one for a white base of another level
    this.#set({ ...((on === job || isIts) && { solved }), move: { ...rest, ...replanned({ ...rest, ...relisted(rest, list) }), job: solved, list, error: undefined } });
    if (card.waiting || !fits) { this.#in('move', { card: { item: card.item, waiting: true } }); this.#keep(); await this.#fit(); return; }
    await this.#turnTo(isGone ? undefined : at, { known, swap: isGone ? now?.instead : swap, socketed: !card.first });
  }

  /** Takes a craft off the list. The one he's on stays where it is, and just isn't saved any more. */
  async #delete(id) {
    await this.#shelf.done();
    const craft = this.#saved(id);
    const { move, craft: { ids = [] }, deleted } = this.#state;
    const isOn = id === move?.id || ids.includes(id);
    if (isOn) save({ ...craft, saved: false, unwanted: true }, new Date(craft.at));
    this.#set({ deleted: [...deleted, { craft, files: isOn ? undefined : this.#drop(id) }] });
  }
  #restore(id) {
    const { deleted } = this.#state;
    const found = deleted.find((d) => d.craft.id === id);
    if (!found) throw new Error('There is nothing to put back.');
    if (found.files) putBack(found.files); else save({ ...this.#saved(id), saved: true, unwanted: undefined }, new Date(found.craft.at));
    this.#set({ deleted: deleted.filter((d) => d !== found) });
  }
  /** What the last one he finished of that craft sold for, however long after. */
  #soldFor(id, typed) {
    const { move } = this.#state;
    const ahead = move?.id === id ? doneAhead(move) : undefined;
    if (ahead !== undefined) this.#set({ move: wentTo(move, ahead, isOurs(move, move.steps[ahead], this.#walks)) });
    if (move?.id === id && (move.finished || ahead !== undefined)) { this.#sold(typed); return; }
    const kept = this.#saved(id);
    if (!kept.made.length) throw new Error("This one isn't finished.");
    keepSale(kept, saleOf(typed, this.#state.market));
    this.changed();
  }

  // ---- Continue
  /** He's part of the way through one already: what he pasted on Craft becomes the target here, with nothing solved. `typed` is what he says a white base costs, if he does. */
  async #halfway(typed) {
    await this.open();
    const { market, noPrices, craft } = this.#state;
    if (!craft.given) throw new Error('Paste an item first.');
    if (!market) throw new Error(noPrices);
    const exact = { ...craft, settings: { ...craft.settings, how: 'exact' } }; // the item he pasted, or the worst tiers he says he'll take. There are no lesser versions here
    const about = startedOf({ ...craft, given: askedFor(exact, this.#modsIn(craft.given)) }, this.#target(exact), typed, market.league);
    const crafts = savedCrafts();
    const { id } = saveOver(undefined, askedAgain(likest([...crafts.filter((s) => s.underWay), ...crafts], about), about));
    this.#solving('resume')?.stop?.abort();
    this.#set({ view: 'continue', craft: { ...this.#state.craft, base: about.prices.base, baseDay: about.since.base, baseLevel: about.target.level }, resume: { choices: {}, target: id } });
  }
  /** His item now, and the cheapest way on from there. A white base is the next one of the same craft. */
  async #hold(text, choices) {
    if (!isText(text)) throw new Error("That isn't an item copied from the game.");
    const { resume } = this.#state;
    const target = this.#saved(resume.target ?? savedCrafts()[0]?.id);
    const isWhite = WHITE.test(text);
    const { value: item, asks, error } = readAs(() => (isWhite ? readWhite(text, this.#data, choices) : readItem(text, this.#data, choices)));
    const wrong = item && item.baseId !== target.target.base ? otherBase(item, target.target, this.#data) : undefined;
    this.#solving('resume')?.stop?.abort();
    this.#set({ resume: { target: target.id, text, choices, asks, error: error ?? wrong, item: wrong ? undefined : item } });
    if (!item || wrong || !target.prices.base) return; // the page asks what a base costs
    const { asks: short, target: its } = this.#suited(target.target, item, choices);
    if (short) { this.#in('resume', { asks: short }); return; }
    if (!await this.#work('resume', { ...target, ...fitting({ target: its }, item), holding: isWhite ? undefined : text, choices }) || !this.#state.resume.solved.facts) return;
    const { solved } = this.#state.resume;
    const { walk, facts, job: { settings } } = solved;
    const now = this.#saved(target.id); // he may have changed something on it meanwhile
    if (settings.perHour && !now.settings.perHour) save({ ...now, settings: { ...now.settings, perHour: settings.perHour } }, new Date(now.at)); // so that it isn't worked out again the next time
    const isGone = () => this.#state.resume.solved !== solved;
    const cards = walk && await unless(isGone, Promise.all(facts.waysOn.map((w) => (w.own ? undefined : [[w.at, 1]])).map(async (at) => openingCard(facts, await walk.card(at), at))));
    if (!isGone()) this.#in('resume', { cards, open: 0 });
  }
  /** The places in the list of routes he can open: none before there is one. */
  #ways() { return Object.keys(this.#state.resume.cards ?? []).map(Number); }

  /** One of the prices his saved craft goes by, put right, and the route worked out again. */
  async #price(name, price) {
    const { resume: { target, text, choices } } = this.#state;
    const kept = this.#saved(target ?? savedCrafts()[0]?.id);
    const [, typed] = typedPrice(name, price, this.#state.names);
    save({ ...kept, ...repriced(kept, { [name]: typed }) });
    if (text) await this.#hold(text, choices); else this.changed();
  }

  async #resume() {
    const { resume: { solved, target, item, text, choices, open = 0 } } = this.#state;
    if (!solved?.facts) throw new Error('Paste your item first.');
    const kept = this.#saved(target);
    const { craft, startCost, div } = solved.facts;
    const way = solved.facts.waysOn?.[open];
    const other = way?.own ? undefined : way;
    if (other?.fresh) { await this.#startClean(solved, kept); return; }
    const isWhite = item.rarity === 'normal';
    const goesOn = kept.spent && !kept.done && (!isWhite || kept.underWay); // starting over is part of what one costs
    const steps = goesOn ? stepsFrom(partOf(target, 'now'), PASTED, this.log) : {};
    this.#only(target);
    this.#set({ view: 'move', undo: undefined, move: { ...steps, job: solved, list: solved.facts.solved.plan.finished ? undefined : solved, whole: isWhite, id: target, spent: { div: goesOn ? kept.spent.div : startCost / div, atLeast: Boolean(!isWhite || goesOn) } } });
    this.#keep();
    await this.#turnTo(other && [[other.at, 1]], isWhite ? {} : { swap: other ? undefined : solved.facts.solved.plan.now?.instead, known: pastedRows(item, this.#data, craft), rolled: rolledOn(item, craft, this.#data), item: finishedItem(solved.facts, this.#data), paste: { text, choices }, runeIn: isSocketed(item) });
  }

  /**
   * A new white base in place of the item he pasted, by the plan that was made for it. What he spent so far still counts. Where that plan allows the dead
   * fracture the item had, or a lower tier because it couldn't have all he wants, the craft is solved anew first, and if that's stopped he's back at the routes with nothing counted.
   */
  async #startClean(solved, { id, spent: before, done, target }) {
    const { startCost, div, craft } = solved.facts;
    const isAsked = isDeepStrictEqual(solved.job.target.want, target.want);
    const isOnlyHis = solved.job.allowed || !isAsked;
    const goesOn = before && !done;
    const spent = { div: (goesOn ? before.div : 0) + startCost / div, atLeast: Boolean(goesOn) };
    this.#set({ view: 'move', move: { ...(goesOn && stepsFrom(partOf(id, 'now'), NEW_BASE, this.log)), job: solved, list: undefined, whole: false, id, spent } });
    if (isOnlyHis) {
      await this.#solveWhite({ job: solved }, { level: isAsked ? craft.level : target.level, rarity: 'normal', rows: [] });
      const { move: now } = this.#state;
      if (!now || now.id !== id || now.solved) return; // he's gone on to something else
      if (!now.card) { this.#set({ view: 'continue', move: undefined }); this.#in('resume', { error: now.error }); return; }
      this.#in('move', { spent });
    }
    this.#only(id);
    this.#set({ undo: undefined });
    if (isOnlyHis) this.#keep(); else await this.#turnTo([['white', 1]]);
  }

  /** A Vaal Orb on the finished item of one of those pages, as he pasted it there. If he clicked his way to it nobody knows what else is on it, so that page asks. */
  #vaalFrom(page) {
    const { move, resume: { solved, target, text, choices } } = this.#state;
    const on = page === 'move' ? move?.finished && { job: move.job, paste: move.paste, of: [move.id, move.when] } : solved?.facts?.solved.plan.finished && { job: solved, paste: { text, choices }, of: [target] };
    if (!on) throw new Error("This one isn't finished.");
    const { job: { facts: { craft, market } }, paste, of } = on;
    this.#set({ view: 'vaal' });
    this.#vaal.open({ page, key: [page, ...of].join('\n'), paste, craft, market });
  }

  /** Everything the pages draw. */
  shown() { return this.#drawn(this.#state); }
  #drawn(state) { const crafts = savedCrafts(); return shownOf(state, { data: this.#data, crafts, kept: this.#keptCraft(crafts), alike: isPlan(this.#state.solved) ? likest(crafts.filter((s) => !s.unwanted), this.#about(this.#state.solved)) : undefined, trends: this.#trends, vaal: this.#vaal, look: this.#whole.look, planner: this.planner(), farOf: (solved) => this.#far.of(solved) }); }
}
