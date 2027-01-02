// Keeps the plans of his crafts on disk beside them, one after another and without anything waiting for it, and opens them again.
import { isOutdated, packSolved, unpackSolved, unsqueeze } from './packed.mjs';
import { askedOf, byItself } from './plans.mjs';
import { keepPart, partOf, savedCrafts } from './saves.mjs';
import { walkAgain } from './solve.mjs';
import { doneAhead, markOf, stepsAgain, wentTo } from './trail.mjs';

export class Shelf {
  #filing = Promise.resolve();
  #filed = new Map(); // which plan each part on disk is, for the craft he's on

  constructor(log) { this.log = log; }

  /** Keeps this solved craft as that `part` of the one called `id`, or takes the part away where there's none. The same one again is left as it is. */
  file(id, part, solved) {
    const name = `${id}.${part}`;
    if (this.#filed.has(name) && this.#filed.get(name) === solved) return; // one from an earlier run isn't known here, so a part there's none of is taken away then too
    for (const other of this.#filed.keys()) if (!other.startsWith(id)) this.#filed.delete(other);
    this.#filed.set(name, solved);
    const packed = solved && packSolved(solved, solved.facts.market.league);
    const before = this.#filing;
    this.#filing = Promise.allSettled([packed, before]).then(([{ value, reason }]) => {
      if (reason) throw reason;
      if (savedCrafts().some((s) => s.id === id)) keepPart(id, part, value); // he may have deleted it by now
    }).catch((e) => { this.#filed.delete(name); this.log(e); });
  }
  /** That plan has more to it since, so it's kept again the next time. */
  grew({ walk }) { for (const [name, one] of [...this.#filed]) if (one && one.walk === walk) this.#filed.delete(name); }
  /** Once everything so far is on disk. */
  done() { return this.#filing; }

  /** What's kept as that `part`, open to walk through: `{ job, facts, walk, by }`. Nothing where it's not there, or was made for another `league`. */
  open(id, part, league) {
    const packed = partOf(id, part);
    if (!packed) return undefined;
    try {
      const { plan, lists, ...solved } = unpackSolved(packed, league) ?? {};
      if (!solved.facts) return undefined;
      const open = { ...solved, walk: plan && walkAgain(plan, lists) };
      this.#filed.set(`${id}.${part}`, open);
      return open;
    } catch (e) { this.log(e); return undefined; } // half a file, say
  }

  /**
   * What's kept of a craft: its `plan`, and the move he was on `now` if there's one to go back to. `walks` are all it opened to find out. `news` is what's newer
   * than the plans, and `draw` makes a page of what's on the desk with that in place, to see whether it can be.
   */
  left(craft, { league, news, draw, data }) {
    const asked = askedOf(craft, data);
    const newer = news && { patch: news.patch, warnings: [news.patch.warning, ...news.moved].filter(Boolean), unsure: news.unsure };
    const [plan, held, other] = ['plan', 'held', 'other'].map((part) => { const open = this.open(craft.id, part, league); return open && byItself({ ...open, facts: { ...open.facts, ...newer } }, asked); });
    return { plan: isOutdated(plan) ? undefined : plan, now: this.#now(craft, { plan, held, other }, draw), walks: [plan, held, other].flatMap((p) => p?.walk ?? []) };
  }
  /** The move he was on. Where he's part of the way through, that's also by an earlier planner's plan, and the page says so: what's in his hand can have a closed mark on it, and then there's no pasting it. */
  #now({ id, underWay }, { plan, held, other }, draw) {
    const job = partOf(id, 'held') ? held : plan;
    const kept = job && partOf(id, 'now');
    if (!kept || (isOutdated(job) && !underWay)) return undefined;
    try {
      const { listed, ...now } = unsqueeze(kept);
      if (now.whole && !plan) return undefined;
      const others = [plan, other].filter(Boolean);
      const list = now.whole ? plan : listed ? others.find((p) => markOf(p) === listed) ?? job : undefined;
      const move = { ...stepsAgain(now, { job, list, others }), id, job, list };
      for (const view of isOutdated(job) ? ['move', ...(list ? ['materials'] : [])] : []) draw({ view, move }); // or it's one this planner can't make anything of
      const ahead = move.sold !== undefined && !move.finished ? doneAhead(move) : undefined; // sold since, on Saved
      return ahead === undefined ? move : wentTo(move, ahead, Boolean(move.steps[ahead].was.job));
    } catch (e) { this.log(e); return undefined; } // half a file, say
  }
}
