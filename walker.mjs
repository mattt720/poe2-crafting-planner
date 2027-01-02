// What another way to play a craft costs, from the table a solve leaves behind (table.mjs): one move for each item, worked out over every item it comes by.
const EXACT = 1e-11; // the most any item's cost may still move, against the whole
const CLOSE = 1e-9; // the same while ways are only tried
const LONGEST = 100_000;
const NEVER = 1000; // what one that never finishes counts as, in white bases crafted from

/**
 * Costs ways to play on one table, `moveOf(i)` being the `{ move, cost }` for item `i`. `worth` is what finishing costs from each, which says which of a bone's offers is kept: the
 * plan's own to begin with, and after `keep(walk)` what that walk found. A walk is nothing if it can go on for ever. `tried` is for only comparing them, and `exactly` for the end,
 * with the `also` ones it doesn't come by itself. `counted` is how often a walk comes by each of its items, and `adds` what one play adds if all after it stays as it is.
 */
export function walker({ routes, root, white }) {
  const N = routes.keys.length;
  const worth = Float64Array.from(routes.value);
  const valuer = routes.open.valuer(worth);
  const at = new Int32Array(N).fill(-1); // where a state is in the walk
  const last = [new Float64Array(N), new Float64Array(N)]; // what the walk before this one found there, to begin from
  const offers = new Map();
  const isGoal = (i) => routes.goal[i] === 1;

  /** Which offer of a bone is kept and how often, by what each is worth now. */
  const keptOf = (move) => {
    if (!offers.has(move)) {
      const odds = new Float64Array(move.to.length);
      valuer.keepWeights(move, odds);
      offers.set(move, { odds, more: valuer.last.throw > 0 ? valuer.last.throw * move.rerollCost : 0 });
    }
    return offers.get(move);
  };

  /** Every item it comes by, and where each leads: ends as -1, the white base again as -2. */
  function reached(moveOf, also) {
    const states = [...new Set([root, white, ...also])].filter((i) => !isGoal(i));
    states.forEach((i, k) => { at[i] = k; });
    const [first, to, odds, costs, stays] = [[0], [], [], [], []];
    for (let k = 0; k < states.length; k++) {
      const { move, cost } = moveOf(states[k]);
      const offer = move.hands && keptOf(move);
      const chances = offer ? offer.odds : move.prob;
      let same = offer ? 0 : move.selfProb;
      for (let j = 0; j < move.to.length; j++) {
        const [next, p] = [move.to[j], chances[j]];
        if (!(p > 0)) continue;
        if (next === states[k] && !move.isRestart) { same += p; continue; }
        if (!isGoal(next) && next !== white && at[next] < 0) { at[next] = states.length; states.push(next); }
        to.push(isGoal(next) ? -1 : next === white ? -2 : at[next]);
        odds.push(p);
      }
      first.push(to.length);
      costs.push(cost + (offer?.more ?? 0));
      stays.push(same);
    }
    for (const i of states) at[i] = -1;
    return { states, first: Int32Array.from(first), to: Int32Array.from(to), odds: Float64Array.from(odds), costs: Float64Array.from(costs), stays: Float64Array.from(stays) };
  }

  /** The items it could go on for ever from: those that can't finish (`can`), a new base included, and those that can lead to one (`bad`). */
  function endless({ states, first, to, stays }) {
    const n = states.length;
    const from = Array.from({ length: n }, () => []);
    const can = new Uint8Array(n);
    const due = [];
    const mark = (k) => { if (!can[k]) { can[k] = 1; due.push(k); } };
    const again = [];
    const w = white === root ? 0 : 1;
    for (let k = 0; k < n; k++) {
      if (stays[k] >= 1 - 1e-12) continue;
      for (let e = first[k]; e < first[k + 1]; e++) { if (to[e] === -1) mark(k); else if (to[e] === -2) again.push(k); else from[to[e]].push(k); }
    }
    let based = false;
    while (due.length) {
      const k = due.pop();
      if (k === w && !based) { based = true; again.forEach(mark); }
      from[k].forEach(mark);
    }
    const bad = new Uint8Array(n);
    for (let k = 0; k < n; k++) if (!can[k] && !bad[k]) { bad[k] = 1; due.push(k); }
    while (due.length) { const k = due.pop(); for (const f of [...from[k], ...(k === w ? again : [])]) if (!bad[f]) { bad[f] = 1; due.push(f); } }
    return { can, bad };
  }

  /** What that way costs from every item it comes by, and from those it would come by from `also`. */
  function costed(moveOf, exact, also) {
    const walk = reached(moveOf, also);
    const { bad } = endless(walk);
    if (bad[0] || bad[white === root ? 0 : 1]) return undefined;
    const { states, first, to, odds, costs, stays } = walk;
    const n = states.length;
    const w = white === root ? 0 : 1;
    const [toPay, again] = [new Float64Array(n), new Float64Array(n)]; // up to the end or the next white base, and the chance it's that base
    states.forEach((i, k) => { if (!bad[k]) { toPay[k] = last[0][i]; again[k] = last[1][i]; } });
    for (let round = 0, moved = 1; moved > exact; round++) {
      if (round > LONGEST) return undefined;
      moved = 0;
      for (let k = n - 1; k >= 0; k--) {
        if (bad[k]) continue;
        let [a, b] = [costs[k], 0];
        for (let e = first[k]; e < first[k + 1]; e++) { const t = to[e]; if (t >= 0) { a += odds[e] * toPay[t]; b += odds[e] * again[t]; } else if (t === -2) b += odds[e]; }
        a /= 1 - stays[k]; b /= 1 - stays[k];
        moved = Math.max(moved, Math.abs(a - toPay[k]) / (Math.abs(toPay[w]) + 1), Math.abs(b - again[k]));
        toPay[k] = a; again[k] = b;
      }
    }
    if (again[w] >= 1) return undefined;
    states.forEach((i, k) => { last[0][i] = toPay[k]; last[1][i] = again[k]; });
    const base = toPay[w] / (1 - again[w]);
    return { ...walk, values: toPay.map((a, k) => (bad[k] ? NEVER * routes.value[white] : a + again[k] * base)), cost: toPay[0] + again[0] * base, bases: again[0] / (1 - again[w]) };
  }

  /** How often a walk comes by each of its items for one finished one, and its cost counted that way: a second sum to check the first by. */
  function counted({ states, first, to, odds, costs, stays, bases }) {
    const n = states.length;
    const w = white === root ? 0 : 1;
    const [waiting, visits] = [new Float64Array(n), new Float64Array(n)];
    waiting[0] += 1;
    waiting[w] += bases;
    for (let round = 0, left = 1; left > 1e-10 && round < LONGEST; round++) {
      for (let k = 0; k < n; k++) {
        const now = waiting[k] / (1 - stays[k]);
        if (!now) continue;
        waiting[k] = 0;
        visits[k] += now;
        for (let e = first[k]; e < first[k + 1]; e++) if (to[e] >= 0) waiting[to[e]] += now * odds[e];
      }
      left = waiting.reduce((a, b) => a + b, 0);
    }
    return { visits, cost: visits.reduce((all, x, k) => all + x * costs[k], 0) };
  }

  /** The items that way never gets any further from. */
  const stuck = (moveOf) => { const walk = reached(moveOf, []); const { can } = endless(walk); return walk.states.filter((_, k) => !can[k]); };
  const keep = ({ states, values }) => { states.forEach((i, k) => { worth[i] = values[k]; }); offers.clear(); };
  const adds = (i, { move, cost: price }) => (valuer.valueOf(move) + (price - move.cost) / (1 - (move.hands ? 0 : move.selfProb)) - worth[i]) * (move.hands ? 1 : 1 - move.selfProb);
  return { tried: (moveOf) => costed(moveOf, CLOSE, []), exactly: (moveOf, also = []) => costed(moveOf, EXACT, also), counted, stuck, keep, adds, keptOf };
}
