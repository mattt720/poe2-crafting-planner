// The table a solve leaves behind, to play the craft another way than the plan does: every move there is for every item, by the name the page gives it, and what it costs to
// go by others. It's only there in the thread that solved it.
import * as E from './engine/engine.mjs';
import { seenIn } from './lines.mjs';
import { planned } from './stages.mjs';

const TAKES_OFF = / · (replaces|removes) .*$/; // hangs on the item, not on what he clicks (moveOf in stages.mjs)
/** Moves the game lets him make where the engine hasn't got them: an Omen of Greater Exaltation with one place left adds one, and an Alloy takes another one off where the desecrated one isn't the only one that can go. */
const GAME_LETS = { 'greater-exalt': () => true, 'perfect-essence': (n) => n.present.filter((m) => m.crafted).length < (n.runeIn ? 2 : 1) }; // it's refused beside a crafted one, or beside two with the rune in (one-crafted-modifier and astrids-two-crafted in rules.txt)

/** What a move is called, without the omen that only throws an offer back: whether that's used hangs on the offer, not on the item. */
function calling(say, data) {
  const known = new Map();
  return ({ echoes, ...action }) => {
    const key = JSON.stringify(action);
    if (!known.has(key)) known.set(key, say.action(E.actionLabel(data, action), action.target ? [{ text: data.mods.get(action.target).text }] : []).replace(TAKES_OFF, ''));
    return known.get(key);
  };
}

/**
 * `plan` is the engine's, `open` it opened to walk through (openPlan in solve.mjs), and `apart` what gives the engine's graphs their own names there. Items go by their number:
 * `root` is the one the craft starts from and `white` the base another one starts from. `movesAt(i)` are all the moves of one by name, `best(i)` the plan's, and
 * `seen(i)` what he sees of it (lines.mjs). Ask `know` first for many at once. `isLet(i, name)` says whether the game lets him use one there even if the engine hasn't got it.
 */
export function tableOf({ plan, open, data, apart }) {
  const { map, white, limits } = open;
  const { routes } = plan;
  const { compiled, costOf, valuer: valuing } = routes.open;
  const index = new Map(routes.keys.map((key, i) => [key, i]));
  const from = index.has(open.at) ? open.at : white; // an item that isn't worth going on with isn't in the table, and what comes next is a new base
  const held = planned(map, { root: from, white, limits });
  const look = seenIn(held);
  const nodes = new Map([...map.nodes.values()].filter((n) => index.has(n.key)).map((n) => [index.get(n.key), n])); // the rest are drawn for another first move
  const [lets, moves] = [new Map(), new Map()];
  const called = calling(map.say, data);
  const valuer = valuing(Float64Array.from(routes.value));

  /** Has these as nodes, as the page would draw them. The engine only draws what a move leads to, so they're handed to it as what one move leads to. */
  const know = (wanted) => {
    const to = wanted.filter((i) => !nodes.has(i));
    if (!to.length) return;
    const bare = { ...routes, act: new Int32Array(routes.keys.length).fill(-1), outStart: new Int32Array(routes.keys.length + 1), rivals: () => [{ action: routes.actions[0], cost: 0, more: 0, to, prob: to.map(() => 1 / to.length) }] };
    for (const n of apart(E.routeFor({ data }, { ...plan, routes: bare }, from, 0)).nodes) { const i = index.get(n.key); if (!nodes.has(i)) nodes.set(i, n); }
  };
  const done = [...map.nodes.values()].find((n) => n.isGoal); // it doesn't draw every finished one, and they all have all of it
  const nodeAt = (i) => { know([i]); return nodes.get(i) ?? (routes.goal[i] === 1 ? done : undefined); };

  const movesOf = (i) => {
    const all = new Map(); // where two go by one name, the better: a Hide that marks this or that
    for (const move of compiled[i]) for (const action of [move.def.action, ...(move.def.aliases ?? [])]) {
      const name = called(action);
      const cost = action === move.def.action ? move.cost : costOf(action);
      const worth = valuer.valueOf(move) + (cost - move.cost) / (1 - (move.hands ? 0 : move.selfProb));
      if (GAME_LETS[action.currency]) lets.set(name, GAME_LETS[action.currency]);
      if (!all.has(name) || worth < all.get(name).worth) all.set(name, { name, move, cost, worth });
    }
    return all;
  };
  const movesAt = (i) => { if (!moves.has(i)) moves.set(i, movesOf(i)); return moves.get(i); };
  return {
    routes, compiled, map, root: index.get(from), white: index.get(white), know, nodeAt, seen: (i) => look(nodeAt(i)), isLet: (i, name) => Boolean(lets.get(name)?.(nodeAt(i))),
    movesAt, best: (i) => [...movesAt(i).values()].reduce((a, b) => (b.worth < a.worth ? b : a)),
  };
}
