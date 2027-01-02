// Finds the lines of Whole plan: for each stage at most six, each what his item looks like and one move (lines.mjs), so that going by them alone costs next to nothing more than the
// plan. What none of them is for, he copies. It goes round a stage at a time, costing the whole craft again after each change, until nothing helps.
import { fits, isSeen, lineFor, lineOf, PASTE, saysOf } from './lines.mjs';
import { bringing } from './moves.mjs';
import { tableOf } from './table.mjs';
import { walker } from './walker.mjs';

const LINES = 6; // a stage
const COPY = 0.003; // what one he has to copy is made to cost, as a share of the craft: it's a few seconds, and a wrong guess costs more
const WRONG = 10; // and what it's made to cost where a line has him make a move the plan never would, as times that
const SHORTER = 1e-6; // what a line, and each thing it goes by, has to save at least, as a share of the craft
const SAVES = 1e-5;
const TOO_RARE = 1e-9; // of the plays of a stage
const LOSES = 3; // lines a stage loses at most before it's tried again from there
const HARDLY = 0.02; // a line he'd use less than once in 50 crafts isn't worth reading every time,
const LITTLE = 2e-4; // unless it saves more than this share of the craft
const SECONDS = 10; // it looks for better ones no longer than this
const ENOUGH = 60; // times taken apart and put together again with nothing gained, and that's it
const ROUNDS = 30;
const MARKED = ' marked'; // what's under the lord's Mark is a stage of its own, with one line: the bone that goes on right after
const sum = (xs, of = (x) => x) => xs.reduce((all, x) => all + of(x), 0);
/** 0 to 1, the same for every craft (mulberry32). */
function dice(seed = 20270101) { return () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

/** Each set of these looks that there's a way to say, by the shortest: `{ when, which }`, `which` being the places of those in `looks`. */
function waysToSay(looks) {
  const maskOf = (is) => looks.reduce((mask, seen, k) => (is(seen) ? mask | (1n << BigInt(k)) : mask), 0n);
  const some = (what, values) => values.map((v) => ({ said: { [what]: v }, mask: maskOf((seen) => isSeen(seen, what, v)) })).filter(({ mask }) => mask);
  const names = [...new Set(looks.flatMap((seen) => seen.on))];
  const all = [
    some('rarity', ['normal', 'magic', 'rare']), some('prefix', [true, false]), some('suffix', [true, false]), some('green', [true, 'prefix', 'suffix']), some('closed', [true]), some('rune', [true, false]), some('locked', [true, false]),
    some('low', [true, ...new Set(looks.flatMap((seen) => seen.low))]), some('on', [...names.map((x) => [x]), ...names.flatMap((x, n) => names.slice(n + 1).map((y) => [x, y]))]),
  ];
  let sets = new Map([[maskOf(() => true), {}]]);
  for (const part of all) {
    const more = new Map(sets);
    for (const [mask, when] of sets) for (const one of part) {
      const both = mask & one.mask;
      if (both && (!more.has(both) || sizeOf(more.get(both)) > sizeOf(when) + 1)) more.set(both, { ...when, ...one.said });
    }
    sets = more;
  }
  return [...sets].map(([mask, when]) => ({ when, which: looks.keys().filter((k) => mask & (1n << BigInt(k))).toArray() })).sort((a, b) => sizeOf(a.when) - sizeOf(b.when));
}
const sizeOf = (when) => Object.keys(when).length;

/**
 * The search itself. `t` is a craft's table, `walks` its walker and `plan` the plan as it is, walked. One he has to copy is played as the plan has it, and costs `copying` more.
 * It's out of time when `isLate`.
 */
function searcher({ t, walks, plan, copying, isLate }) {
  const random = dice();
  const stageAt = (i) => { const { stage, mark } = t.seen(i); return mark ? stage + MARKED : stage; };
  const mostOf = (stage) => (stage.endsWith(MARKED) ? 1 : LINES);
  /** The line he'd use. One the game refuses is passed over. */
  const lineAt = (i, lines) => lineFor(lines.filter((l) => l.move === PASTE || t.movesAt(i).has(l.move) || t.isLet(i, l.move)), t.seen(i));
  const costing = (i, more) => { const own = t.best(i); return { ...own, cost: own.cost + more }; };
  /** What he does with each item by these lines. Where there's no move for it he copies it, and the plan says. Where the game would let him and he'd be wrong to, it's the plan's too, and far dearer. */
  const playing = (recipe) => (i) => {
    const lines = recipe.get(stageAt(i));
    if (!lines) return t.best(i);
    const line = lineAt(i, lines);
    return !line || line.move === PASTE ? costing(i, copying) : t.movesAt(i).get(line.move) ?? costing(i, WRONG * copying);
  };
  const known = new WeakMap();
  const byStage = (walk) => { if (!known.has(walk)) { const { visits } = walks.counted(walk); known.set(walk, Map.groupBy(walk.states.map((i, k) => ({ i, visits: visits[k] })), ({ i }) => stageAt(i))); } return known.get(walk); };
  const playsIn = (states) => sum(states, (s) => s.visits);
  const isWhole = ({ walk, recipe }) => walk.states.every((i) => recipe.has(stageAt(i)));

  /** A stage as tables: its items by how they look, and what each move would add to each, by what things are worth now. */
  function laidOut(states) {
    const all = playsIn(states);
    const mine = states.filter((s) => s.visits > TOO_RARE * all);
    const names = [PASTE, ...new Set(mine.flatMap(({ i }) => [...t.movesAt(i).keys()]))];
    const cells = [...Map.groupBy(mine, ({ i }) => JSON.stringify(t.seen(i))).values()];
    const rows = cells.flatMap((some, cell) => some.map(({ i, visits }) => ({ i, cell, seen: t.seen(i), visits, copied: walks.adds(i, costing(i, copying)), wrong: walks.adds(i, costing(i, WRONG * copying)), adds: names.map((name) => (name === PASTE ? walks.adds(i, costing(i, copying)) : t.movesAt(i).has(name) ? walks.adds(i, t.movesAt(i).get(name)) : NaN)), lets: names.map((name) => t.isLet(i, name)) })));
    const looks = cells.map(([{ i }]) => t.seen(i));
    return { names, rows, looks, said: waysToSay(looks).map((one) => ({ ...one, cost: priceOf(one.when) })) };
  }
  const priceOf = (when) => plan.cost * SHORTER * (1 + sizeOf(when));

  /** The best single change to `lines`: one put in, changed for another, or left out. `{ lines, saves }`, by what things are worth now. With `wild` it's a little by chance. */
  function changed({ names, rows, looks, said }, lines, room, wild) {
    const at = lines.map((l) => ({ ...l, name: l.move, move: names.indexOf(l.move) }));
    const isMissing = (r, m) => m < 0 || Number.isNaN(r.adds[m]);
    const takes = (l, r) => fits(l.when, r.seen) && (!isMissing(r, l.move) || t.isLet(r.i, l.name));
    const tails = [rows.map((r) => r.copied)]; // what each item adds if only the lines from there on are left
    for (const l of at.toReversed()) tails.unshift(rows.map((r, k) => (takes(l, r) ? (isMissing(r, l.move) ? r.wrong : r.adds[l.move]) : tails[0][k])));
    let [best, left] = [{ saves: 0, lines }, rows.map(() => true)];
    for (let p = 0; p <= at.length; p++) {
      for (const isNew of [true, false]) {
        if (isNew ? lines.length >= room : p === at.length) continue;
        const rest = tails[isNew ? p : p + 1];
        const freed = isNew ? 0 : sum(rows.map((r, k) => (left[k] ? r.visits * (tails[p][k] - rest[k]) : 0))) + priceOf(lines[p].when);
        if (!isNew && freed > best.saves) best = { saves: freed, lines: lines.toSpliced(p, 1) };
        const gains = names.map(() => new Float64Array(looks.length)); // of each move for each look
        for (const [k, r] of rows.entries()) if (left[k]) for (let m = 0; m < names.length; m++) { const is = !Number.isNaN(r.adds[m]); if (is || r.lets[m]) gains[m][r.cell] += r.visits * (rest[k] - (is ? r.adds[m] : r.wrong)); }
        const most = gains.map((of) => freed + of.reduce((all, x) => all + Math.max(0, x), 0)); // a line with that move saves no more than this, whatever it's for
        for (const m of names.keys().toArray().sort((a, b) => most[b] - most[a])) {
          if (most[m] * (1 + wild / 2) <= best.saves) break;
          const of = gains[m];
          for (const { when, which, cost } of said) {
            let saves = freed - cost;
            for (const c of which) saves += of[c];
            if (wild) saves *= 1 + wild * (random() - 0.5);
            if (saves > best.saves) best = { saves, lines: lines.toSpliced(p, isNew ? 0 : 1, { when, move: names[m] }) };
          }
        }
      }
      if (p < at.length) left = left.map((is, k) => is && !takes(at[p], rows[k]));
    }
    return best;
  }
  /** Each set of lines on the way from what a stage has now to where no single change helps, by what things are worth now. */
  function better(states, lines, most, wild = 0) {
    const laid = laidOut(states);
    const way = [];
    for (let now = lines; way.length < 20;) { const next = changed(laid, now, most, way.length < 4 ? wild : 0); if (next.saves <= plan.cost * SAVES / 10) break; now = next.lines; way.push(now); }
    return way;
  }

  const costed = (recipe) => { const walk = walks.tried(playing(recipe)); return walk && { recipe, walk }; };
  const cheapest = (all) => all.filter(Boolean).reduce((a, b) => (!a || b.walk.cost < a.walk.cost ? b : a), undefined);
  const isCheaper = (a, b) => a.walk.cost < b.walk.cost * (1 - SAVES);
  /** Has the values this one finds be what the next go by, which also settles which of a bone's offers are kept. Where any other move could lead is worth what it is by these lines, not by the plan. */
  function kept(found) {
    for (let now = found; ;) {
      const near = [...new Set(now.walk.states.flatMap((i) => [...t.movesAt(i).values()].flatMap(({ move }) => move.to)))];
      t.know(near.filter((i) => t.routes.goal[i] !== 1)); // all at once: one by one it takes seconds
      walks.keep(walks.exactly(playing(now.recipe), near));
      const next = costed(now.recipe);
      if (!next || next.walk.cost > now.walk.cost * (1 - SAVES / 10)) return now;
      now = next;
    }
  }
  /** Once over the stages, the one he's in most first. A stage that has no lines yet gets them, whatever they cost. */
  function round(start) {
    let now = start;
    for (const [stage] of [...byStage(now.walk)].sort((a, b) => playsIn(b[1]) - playsIn(a[1]))) {
      const states = byStage(now.walk).get(stage);
      const lines = now.recipe.get(stage);
      if (!states || isLate()) continue;
      const way = better(states, lines ?? [], mostOf(stage));
      const tries = [...new Set([...(lines ? way.slice(0, 1) : []), ...way.slice(-3)])];
      const best = cheapest(tries.map((some) => costed(new Map([...now.recipe, [stage, some]]))));
      if (best && (!lines || isCheaper(best, now))) now = kept(best);
      else if (!lines) now = { ...now, recipe: new Map([...now.recipe, [stage, []]]) }; // too seldom there for any: he copies it
    }
    return now;
  }
  /** The first lines, for every stage at once by what things are worth in the plan, however long that takes. Where going by them could go on for ever, the stages that happens in get the ones from a change before. */
  function begun() {
    const ways = new Map(); // what's left to try for each, the best last. With no lines at all it's the plan's move, and that always gets somewhere
    for (let now = { recipe: new Map(), walk: plan }; ;) {
      for (const [stage, states] of byStage(now.walk)) if (!ways.has(stage)) ways.set(stage, [[], ...better(states, [], mostOf(stage))]);
      for (let next; !next;) {
        const recipe = new Map([...ways].map(([stage, way]) => [stage, way.at(-1)]));
        next = costed(recipe);
        if (!next) { const some = [...new Set(walks.stuck(playing(recipe)).map(stageAt))].map((stage) => ways.get(stage)).filter((way) => way?.length > 1); for (const way of some.length ? some : ways.values()) if (way.length > 1) way.pop(); }
        now = next ?? now;
      }
      if (isWhole(now)) return now;
    }
  }
  /** Lines for every stage, from the plan itself or from some there already `are`. */
  function solved(are) {
    walks.keep(plan);
    let now = kept(are ? costed(are) : begun());
    for (let n = 0; n < ROUNDS && !isLate(); n++) {
      const next = round(now);
      if (isWhole(next) && !isCheaper(next, now)) return kept(next.walk.cost < now.walk.cost || !isWhole(now) ? next : now);
      now = next;
    }
    return now;
  }
  /** Takes lines out of a stage and puts it together again, a little by chance, for as long as there's time. Going round alone ends where no single change helps, and two together still can. */
  function shaken(start) {
    let now = start;
    for (let idle = 0; idle < ENOUGH && !isLate(); idle++) {
      const stages = [...byStage(now.walk)].filter(([stage]) => now.recipe.has(stage)).map(([stage, states]) => ({ stage, states, weight: Math.sqrt(playsIn(states)) }));
      let at = random() * sum(stages, (s) => s.weight);
      const { stage, states } = stages.find((s) => (at -= s.weight) <= 0) ?? stages[0];
      let some = now.recipe.get(stage);
      for (let k = Math.ceil(random() * LOSES); k > 0 && some.length; k--) some = some.toSpliced(Math.floor(random() * some.length), 1);
      const best = cheapest(better(states, some, mostOf(stage), random()).slice(-2).map((x) => costed(new Map([...now.recipe, [stage, x]]))));
      if (!best || !isCheaper(best, now)) continue;
      const found = kept(best);
      const whole = isWhole(found) ? found : solved(found.recipe);
      if (isWhole(whole) && isCheaper(whole, now)) idle = 0;
      now = isWhole(whole) && whole.walk.cost < now.walk.cost ? whole : kept(now);
    }
    return now;
  }
  const found = solved();
  return { ...(isWhole(found) ? shaken(found) : found), isWhole, byStage, lineAt, playing, stageAt };
}

// ---- What each line comes to
const RARITY = ['normal', 'magic', 'rare'];
/** White first and rare last, where a line says which it's for. Two of different rarities never fit the same item, so which is first makes no difference. */
const byRarity = (lines) => (lines.every((l) => l.when.rarity) ? lines.toSorted((a, b) => RARITY.indexOf(a.when.rarity) - RARITY.indexOf(b.when.rarity)) : lines);
/** What one play of each line can land or take, and what mostly follows it. `plays` are the items it's used on, as `{ i, visits }`. */
function teller({ t, walks, playing, lineAt, recipe, stageAt }) {
  const leads = (i) => { const { move } = playing(recipe)(i); const odds = move.hands ? walks.keptOf(move).odds : move.prob; return move.isRestart ? [] : [...move.to].map((to, k) => [to, odds[k]]).filter(([, p]) => p > 0); };
  const nameAt = (i) => playing(recipe)(i).name;
  const isMarked = (i) => t.routes.goal[i] !== 1 && t.seen(i).mark;
  const most = (all) => [...all].sort((a, b) => b[1] - a[1])[0]?.[0];
  const add = (into, key, x) => into.set(key, (into.get(key) ?? 0) + x);
  return (plays, move) => {
    const [lands, loses, then, bones] = [new Map(), new Map(), new Map(), new Map()];
    const all = sum(plays, (s) => s.visits);
    for (const { i, visits } of plays) {
      const marked = leads(i).filter(([to]) => to !== i && isMarked(to) && !isMarked(i));
      for (const [to, p] of marked) add(bones, nameAt(to), visits * p);
      const ends = leads(i).flatMap(([to, p]) => (marked.some(([m]) => m === to) ? leads(to).map(([end, q]) => [end, p * q]) : [[to, p]]));
      t.know(ends.map(([to]) => to));
      for (const [to, p] of ends) {
        if (to === i) continue;
        const got = bringing(t.nodeAt(i), t.nodeAt(to), t.map.say);
        for (const label of [...got.lands, ...got.nearer]) add(lands, label, visits * p / all);
        for (const label of [...got.loses, ...got.farther]) add(loses, label, visits * p / all);
        if (t.routes.goal[to] !== 1 && nameAt(to) !== move) add(then, nameAt(to), visits * p);
      }
    }
    const ranked = (each) => [...each].sort((a, b) => b[1] - a[1]);
    return { ...(bones.size && { bone: most(bones) }), lands: ranked(lands), loses: ranked(loses), then: most(then) };
  };
}

/** "One that's too low" by name, where it can only be the one in that stage. */
function named(says, looks) {
  const low = new Set(looks.flatMap((l) => l.seen.low));
  return says.low === true && low.size === 1 ? { ...says, low: [...low][0] } : says;
}
/**
 * The lines as they read: what each says, so that the words by themselves are what he goes by. They say what they go by and the rarity, and a little more where that keeps him from a move
 * that's not for his item, unless going by it would cost more. A white base always has one, because that's what he starts on.
 */
function written(t, walks, { recipe, walk, byStage, lineAt, playing }) {
  let all = new Map([...byStage(walk)].filter(([stage]) => recipe.has(stage)).map(([stage, states]) => {
    const looks = states.map(({ i }) => ({ seen: t.seen(i), line: lineAt(i, recipe.get(stage)) }));
    const plainly = (line) => { const mine = looks.filter((l) => l.line === line); const [{ seen: { rarity } } = { seen: {} }] = mine; return { move: line.move, when: named({ ...(rarity && mine.every((l) => l.seen.rarity === rarity) && { rarity }), ...line.when }, looks) }; };
    const lines = recipe.get(stage).filter((line) => looks.some((l) => l.line === line)).map(plainly);
    const isBare = states.some(({ i }) => i === t.white) && !lines.some((l) => fits(l.when, t.seen(t.white)));
    return [stage, byRarity(isBare ? [{ when: { rarity: 'normal' }, move: t.best(t.white).name }, ...lines] : lines)];
  }));
  let cost = walks.tried(playing(all))?.cost ?? Infinity;
  for (const [stage, states] of byStage(walk)) for (let k = 0; k < (all.get(stage)?.length ?? 0); k++) {
    const lines = all.get(stage);
    const looks = states.map(({ i, visits }) => ({ visits, seen: t.seen(i), line: lineAt(i, lines) }));
    const mine = looks.filter((l) => l.line === lines[k]);
    const past = looks.filter((l) => l.line !== lines[k] && lines.findIndex(({ when }) => fits(when, l.seen)) === k);
    const tried = (some, most) => { const other = new Map([...all, [stage, some]]); const its = walks.tried(playing(other))?.cost ?? Infinity; const is = its <= cost * (1 + most); if (is) [all, cost] = [other, its]; return is; };
    if (sum(mine, (l) => l.visits) < HARDLY && !fits(lines[k].when, t.seen(t.white)) && tried(lines.toSpliced(k, 1), LITTLE)) k -= 1;
    else if (mine.length && sum(past, (l) => l.visits) >= HARDLY) tried(lines.with(k, { ...lines[k], when: saysOf(lines[k].when, mine, past) }), SAVES);
  }
  return all;
}
/** The looks whose first line that fits the game refuses, mostly, and which one he comes to then. */
function pastOf(lines, looks) {
  const most = (all) => [...Map.groupBy(all, (l) => l.line)].map(([line, some]) => [line, sum(some, (l) => l.often)]).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return Object.fromEntries([...Map.groupBy(looks, (l) => JSON.stringify(l.seen))].map(([look, all]) => [look, most(all), lineOf({ lines }, all[0].seen)]).filter(([, line, first]) => line !== first).map(([look, line]) => [look, line]));
}
/**
 * The lines of a craft that's solved (`plan` and the rest as tableOf takes it): `stages`, for each by its name in stages.mjs the `lines`, the looks that go `past` the first that fits (lines.mjs) and whether there's anything of the `rest` to copy. A line is
 * `{ says, move, bone, often, lands, loses, then }`, where `says` is what it says the item looks like, `often` the share of all his plays, and `bone` what goes on right after an Essence of the Abyss.
 * Going by what they say and nothing else costs `more` than the plan, as a share of it, with `copies` items to copy for one finished. `slips` are the plays, by share, where a line has a move the game
 * lets him make and the plan never would. Nothing is said of that if there was no time for all of them.
 */
export function linesFor(solved, seconds = SECONDS) {
  const until = Date.now() + 1000 * seconds;
  const t = tableOf(solved);
  const walks = walker(t);
  const plan = walks.exactly(t.best);
  if (!plan) return undefined;
  t.know(plan.states);
  const copying = COPY * plan.cost;
  const found = searcher({ t, walks, plan, copying, isLate: () => Date.now() > until });
  const { byStage, lineAt, playing, stageAt } = found;
  walks.keep(found.walk);
  const recipe = written(t, walks, found);
  let walk = walks.exactly(playing(recipe));
  for (let n = 0; walk && n < ROUNDS; n++) { // which of a bone's offers he keeps hangs on what each is worth by these lines
    walks.keep(walk);
    for (const stage of byStage(walk).keys()) if (!recipe.has(stage)) recipe.set(stage, []); // he only comes by that one going by these, and copies what's there
    const next = walks.exactly(playing(recipe));
    const isSettled = next && Math.abs(next.cost - walk.cost) <= walk.cost * SAVES;
    walk = next;
    if (isSettled) break;
  }
  if (!walk) return undefined;
  const tell = teller({ t, walks, playing, lineAt, recipe, stageAt });
  const visits = (states) => sum(states ?? [], (s) => s.visits);
  const plays = visits([...byStage(walk).values()].flat());
  const stages = {};
  let [copies, slips] = [0, 0];
  for (const [stage, states] of byStage(walk)) {
    const lines = recipe.get(stage);
    if (!lines) continue;
    const isIts = (line, { i }) => !line || line.move === PASTE || t.movesAt(i).has(line.move);
    const mine = Map.groupBy(states, ({ i }) => lineAt(i, lines));
    for (const [line, all] of mine) {
      if (!line || line.move === PASTE) copies += visits(all);
      slips += visits(all.filter((s) => !isIts(line, s)));
    }
    if (stage.endsWith(MARKED)) continue;
    const told = (l) => { const its = (mine.get(l) ?? []).filter((s) => isIts(l, s)); return l.move === PASTE || !its.length ? {} : tell(its, l.move); };
    const list = lines.map((l) => ({ says: l.when, move: l.move, often: visits(mine.get(l)) / plays, ...told(l) }));
    stages[stage] = { lines: list, past: pastOf(list, states.map(({ i, visits: often }) => ({ often, seen: t.seen(i), line: lines.indexOf(lineAt(i, lines)) }))), rest: visits(mine.get(undefined)) >= HARDLY };
  }
  const isWhole = [...byStage(walk).keys()].every((stage) => recipe.has(stage));
  return { stages, ...(isWhole && { more: (walk.cost - (copies + WRONG * slips) * copying) / plan.cost - 1, copies, slips: slips / plays }) };
}
