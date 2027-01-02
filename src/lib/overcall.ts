// A turn of the tournament run with someone already in: a shove and one call or more, or blinds that are all-in on their post. The
// push/fold solution has one caller, so it has no EV for it (realism review R-4). Here the hero's actions are played out many times
// against the ranges that brought the others in: the shover's and the first caller's from the solution, later callers' from the rule
// the run plays them by. Cards, side pots and ICM are exact per deal; the ranges are the approximation. Pure (runs in the worker).
import { rng } from './cards';
import { posts } from './chips';
import { HAND_CLASSES } from './hands';
import { gameUtility } from './pushfoldMulti';
import { type Bust, bustPlaces, callFreq, type HandPlan, type HeroAct, type HeroStop, resolveHand, type RunStrategy } from './tourneyRun';

export interface OvercallEv {
  /** EV(call) − EV(fold) in bb (ICM: bb-equivalent) and its standard error. All-in over the top is not valued: what earlier callers do then is a rule of thumb. */
  diff: number;
  se: number;
  /** Payoff units per bb (ICM: share of the prize pool). */
  chipValue: number;
  /** His share of the chips he can win, on average, and the share at which call and fold are worth the same (ICM included). */
  equity?: number;
  need?: number;
}

/** Deals played by default: a standard error of about 0.1bb at 10bb stacks. */
export const OVERCALL_DEALS = 12_000;

/** Weight of each hand class of position `p`, given that it is in: how often it goes in with that class. */
function weightsOf(plan: HandPlan, strat: RunStrategy, turn: HeroStop, p: number): Float64Array {
  const { opener } = turn.stop;
  if (p === opener) return Float64Array.from(strat.push[p]);
  const { blind, live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
  if (live[p] <= blind[p] + 1e-9) return new Float64Array(HAND_CLASSES.length).fill(1);
  // the run itself says who goes in: at the lowest draw every hand that ever does, at the highest only those that always do
  const isIn = (cls: number, u: number): boolean => {
    const r = resolveHand({ ...plan, cls: plan.cls.map((c, q) => (q === p ? cls : c)), u: plan.u.map((x, q) => (q === p ? u : x)) }, strat, turn.before);
    return !!r.stop && r.acts?.[p] === turn.acts?.[p]; // a call and an all-in over the shove are different hands
  };
  return Float64Array.from(HAND_CLASSES, (_, cls) => (!isIn(cls, 0) ? 0 : isIn(cls, 1 - 1e-12) ? 1 : callFreq(strat, opener, p, cls, 1)));
}

/** A combo of a class drawn by weight. */
function drawer(w: Float64Array, rand: () => number): () => { cls: number; combo: readonly [number, number]; w: number } {
  const cum: number[] = [];
  let sum = 0;
  HAND_CLASSES.forEach((h, i) => { sum += w[i] * h.combos.length; cum.push(sum); });
  return () => {
    const x = rand() * sum;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > x) hi = mid; else lo = mid + 1; }
    const { combos } = HAND_CLASSES[lo];
    return { cls: lo, combo: combos[Math.floor(rand() * combos.length)] as readonly [number, number], w: w[lo] };
  };
}

/** The prize of a place, or the mean of the places that equal stacks share. */
function sharedPrize(payouts: readonly number[], { place, ties = 0 }: Bust): number {
  let sum = 0;
  for (let p = place; p <= place + ties; p++) sum += payouts[p - 1] ?? 0;
  return sum / (ties + 1);
}

/** What the hero's call is worth at `turn`; null when the ranges are empty (a player is in with a hand he never goes in with). */
export function overcallEv(plan: HandPlan, strat: RunStrategy, turn: HeroStop, deals = OVERCALL_DEALS, seed = plan.no): OvercallEv | null {
  const hero = plan.heroPos, n = plan.stacks.length, rand = rng(seed);
  const open = turn.stop.action === 'open', inNow = open ? turn.others : [turn.stop.opener, ...turn.others];
  // who called and then folded to the all-in over the shove: his chips are in the pot and his cards gone
  const gone = (turn.acts ?? []).flatMap((a, p) => (a === 'callFold' && p !== hero ? [p] : []));
  const draws = [...inNow, ...gone].map((p) => ({ p, w: weightsOf(plan, strat, turn, p) }));
  if (draws.some(({ w }) => !w.some((x) => x > 0))) return null;
  const draw = draws.map(({ p, w }) => ({ p, next: drawer(w, rand) }));
  const { util, chipValue } = gameUtility(plan.game);
  const before = turn.before ?? [], behind = before.length ? [] : Array.from({ length: n - 1 - hero }, (_, i) => hero + 1 + i);
  const classOfCombo = new Map(HAND_CLASSES.flatMap((h, i) => h.combos.map(([a, b]) => [a < b ? a * 52 + b : b * 52 + a, i] as const)));
  const seen = new Map<string, number>(), start = posts({ stacks: plan.stacks, ante: plan.game.ante }).live;
  const value = (final: number[]): number => {
    const key = final.map((x) => x.toFixed(4)).join();
    let v = seen.get(key);
    if (v === undefined) {
      // two busts in one hand: he takes the place of his own stack, half of both only with equal stacks (TDA 22, as finishHand pays; realism 4, R-2)
      const place = plan.game.mode === 'icm' && final[hero] <= 1e-9 ? bustPlaces(start, final, plan.left).find((b) => b.pos === hero)! : null;
      v = place ? sharedPrize(plan.game.payouts!, place) / chipValue : util(final)[hero];
      seen.set(key, v);
    }
    return v;
  };
  const used = new Uint8Array(52);
  let sum = 0, squares = 0, eq = 0, eq2 = 0, worth = 0, both = 0;
  const add = (call: number, fold: number, got: number) => {
    eq += got;
    eq2 += got * got;
    worth += call;
    both += got * call;
    sum += call - fold;
    squares += (call - fold) ** 2;
  };
  /** Deals in which somebody goes over his call, by who: he calls again or gives up, whichever is worth more there. */
  const again = new Map<number, { call: [number, number]; quit: [number, number]; fold: number }[]>();
  for (let d = 0; d < deals; d++) {
    // who has folded stays out, also where `strat` would play his hand (settled ranges, manyCallers.ts): 2 = never
    const cards = plan.cards.slice(), cls = plan.cls.slice(), u = plan.u.map((x, p) => ((before.length ? p !== hero : p < hero) && !draws.some((y) => y.p === p) ? 2 : x));
    // every hand in the pot again when two of them share a card: the joint range, not one after the other
    for (let ok = false; !ok;) {
      used.fill(0);
      for (const c of plan.cards[hero]) used[c] = 1;
      ok = true;
      for (const { p, next } of draw) {
        const h = next();
        if (used[h.combo[0]] || used[h.combo[1]]) { ok = false; break; }
        used[h.combo[0]] = used[h.combo[1]] = 1;
        cards[p] = [h.combo[0], h.combo[1]];
        cls[p] = h.cls;
        u[p] = rand() * h.w; // he is in: his draw lies below his frequency
      }
    }
    const card = (): number => { for (;;) { const c = Math.floor(rand() * 52); if (!used[c]) { used[c] = 1; return c; } } };
    for (const p of behind) {
      if (inNow.includes(p)) continue;
      const a = card(), b = card();
      cards[p] = [a, b];
      cls[p] = classOfCombo.get(a < b ? a * 52 + b : b * 52 + a)!;
      u[p] = rand();
    }
    const deal: HandPlan = { ...plan, cards, cls, u, board: [card(), card(), card(), card(), card()] };
    const end = (acts: HeroAct[]): [number, number] | number => {
      const r = resolveHand(deal, strat, acts);
      if (r.stop) return r.others.find((p) => r.acts?.[p] === 'over') ?? r.others[0];
      const open = r.pots.reduce((a, x) => a + (x.eligible.includes(hero) ? x.amount : 0), 0);
      return [value(r.final), open > 0 ? Math.min(1, Math.max(0, (r.final[hero] - (start[hero] - r.paid![hero])) / open)) : 0];
    };
    const called = end([...before, 'play']), [fold] = end([...before, 'fold']) as [number, number];
    if (typeof called === 'number') {
      const row = { call: end([...before, 'play', 'play']) as [number, number], quit: end([...before, 'play', 'fold']) as [number, number], fold };
      const rows = again.get(called);
      if (rows) rows.push(row); else again.set(called, [row]);
    } else add(called[0], fold, called[1]);
  }
  for (const rows of again.values()) {
    const stay = rows.reduce((a, x) => a + x.call[0] - x.quit[0], 0) > 0;
    for (const x of rows) { const [v, got] = stay ? x.call : x.quit; add(v, x.fold, got); }
  }
  const diff = sum / deals;
  // what a share of the pot is worth: the line through (share, value of the call) over all deals; the call breaks even where it meets the fold
  const equity = eq / deals, slope = (both / deals - equity * (worth / deals)) / (eq2 / deals - equity * equity);
  const need = equity - diff / slope;
  return {
    diff, se: Math.sqrt(Math.max(0, squares / deals - diff * diff) / deals), chipValue,
    ...(!open && slope > 0 && need > 0 && need < 1 ? { equity, need } : {}),
  };
}
