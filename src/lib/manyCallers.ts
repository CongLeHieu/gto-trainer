// A push/fold decision with few bb, played out with any number of callers (B-136). The solver ends the action at the first caller, so
// under about 6bb its ranges and EVs are far too wide (shortRanges.ts). `settledRows`: all seats answer each other's ranges until they
// settle, for this table's stacks, antes, prizes and bounties. `manyCallers`: every hand of the hero against such ranges. The cards and
// answers of the others are drawn once per deal, then all 169 hands meet them. Side pots, ICM and bounties are exact per deal; who calls
// behind a caller follows callRules.ts; no bets after the flop. Pure and seeded: the same game gives the same numbers.
import { callFreq, overcallOk, type RunStrategy } from './callRules';
import { rng } from './cards';
import { posts } from './chips';
import { evaluate } from './evaluator';
import { HAND_CLASSES } from './hands';
import { settle } from './pots';
import { bountyPayoff, gameUtility, type MultiGame, type MultiPushFoldResult } from './pushfoldMulti';
import { needsMany, needsManyRows, realStrategy } from './shortRanges';
import type { StudyNode } from './study';

export interface ManyEv {
  /** EV of the shove or call per class, in the game's payoff units. */
  ev: number[];
  /** EV of his fold: under ICM the others play on. */
  fold: number;
  /** Open node: how often somebody calls. */
  called: number[];
  /** His share of all the chips he could win at showdowns (bigger pots count more), and the share that pays for a call on chips alone. */
  equity: number[];
  need: number[];
}

const N = HAND_CLASSES.length, EPS = 1e-9;
export const MANY_DEALS = 12000;
/** From this shove (bb) the pots swing more: the node gets more deals, up to twice as many. */
const MORE_DEALS_BB = 4;
const CLASS_OF = new Map(HAND_CLASSES.flatMap((h, i) => h.combos.map(([a, b]) => [Math.min(a, b) * 52 + Math.max(a, b), i] as const)));

/** What one deal is worth: shared by the single node and the settling of ranges. `real` is read live, so its rows may change between deals. */
function dealer(g: MultiGame, real: RunStrategy, k: number, seed: number) {
  const n = g.stacks.length, { blind, ante, live } = posts(g), rand = rng(seed), { util, chipValue } = gameUtility(g), icm = g.mode === 'icm';
  const dead = ante.reduce((a, x) => a + x, 0), to = Math.max(live[k], 1);
  const cls = new Int32Array(n), used = new Uint8Array(52), cards: number[][] = Array.from({ length: n }, () => [0, 0]), seven = new Array<number>(7), score = new Float64Array(n);
  /** Cards of each class this deal leaves: its share of combos, and its score on this board. */
  const weight = new Float64Array(N), made = new Float64Array(N), left = new Uint8Array(12), suits = new Uint8Array(4), byRanks = new Int32Array(169);
  const memo = new Map<string, Float64Array>();
  const worth = (final: number[], p: number): number => {
    if (!icm) return final[p];
    const key = final.map((x) => x.toFixed(4)).join();
    let v = memo.get(key);
    if (!v) memo.set(key, (v = util(final)));
    return v[p] * chipValue;
  };
  const card = (): number => { for (;;) { const c = Math.floor(rand() * 52); if (!used[c]) { used[c] = 1; return c; } } };
  const played = (bet: number[], inHand: boolean[]) => settle({ stacks: g.stacks, ante, anteType: g.ante.type, bet, inHand, score: (p) => score[p] });
  return {
    n, rand, cls,
    /** Deals the board and the seats from `from` on; the shover's hand comes from his range when `shover`. False: he never shoves. */
    deal(from: number, shover: boolean): boolean {
      used.fill(0);
      if (shover) {
        const push = real.push[k];
        let total = 0;
        for (let h = 0; h < N; h++) total += push[h] * HAND_CLASSES[h].combos.length;
        if (!(total > 0)) return false;
        let x = rand() * total, h = 0;
        while (h < N - 1 && (x -= push[h] * HAND_CLASSES[h].combos.length) >= 0) h++;
        const { combos } = HAND_CLASSES[h];
        cards[k] = [...combos[Math.floor(rand() * combos.length)]];
        used[cards[k][0]] = used[cards[k][1]] = 1;
      }
      for (let i = 2; i < 7; i++) seven[i] = card();
      for (let j = from; j < n; j++) { const a = card(), b = card(); cards[j] = [a, b]; cls[j] = CLASS_OF.get(Math.min(a, b) * 52 + Math.max(a, b))!; }
      for (let p = shover ? k : from; p < n; p++) if (p >= from || p === k) { seven[0] = cards[p][0]; seven[1] = cards[p][1]; score[p] = evaluate(seven); }
      // a hand that cannot make a flush scores by its ranks alone: once per pair of ranks
      suits.fill(0);
      for (let i = 2; i < 7; i++) suits[seven[i] & 3]++;
      const flush = suits.findIndex((x) => x > 2), need = flush < 0 ? 9 : 5 - suits[flush];
      byRanks.fill(-1);
      for (let h = 0; h < N; h++) {
        const { combos } = HAND_CLASSES[h];
        let free = 0;
        for (let i = 0; i < combos.length; i++) if (!used[combos[i][0]] && !used[combos[i][1]]) left[free++] = i;
        weight[h] = free / combos.length;
        if (!free) continue;
        const [a, b] = combos[left[Math.floor(rand() * free)]], key = (a >> 2) * 13 + (b >> 2);
        seven[0] = a; seven[1] = b;
        if ((+((a & 3) === flush)) + (+((b & 3) === flush)) >= need) made[h] = evaluate(seven);
        else made[h] = byRanks[key] < 0 ? (byRanks[key] = evaluate(seven)) : byRanks[key];
      }
      return true;
    },
    /** Seats from `j` on answer the shove of `by`. */
    answers(by: number, j: number, bet: number[], inHand: boolean[], callers: number): void {
      for (const size = Math.max(live[by], 1); j < n; j++) {
        const goal = Math.min(size, live[j]), cost = goal - bet[j], u = rand();
        let goes = cost <= EPS;
        if (!goes) {
          const pot = dead + bet.reduce((s, x) => s + Math.min(x, live[j]), 0), price = cost / (pot + cost), freq = callFreq(real, by, j, cls[j], price);
          // with a bounty to win he comes in with what would call the shove alone
          goes = callers && !g.bounty ? overcallOk(cls[j], freq, u, price, !icm && callers === 1) : u < freq;
        }
        if (goes) { bet[j] = goal; inHand[j] = true; callers++; }
      }
    },
    /** What the hero has when he folds and the others play on with these cards; on chips alone it is known. */
    fold(hero: number): number {
      if (!icm) return g.stacks[hero] - ante[hero] - blind[hero];
      const bet = [...blind], inHand = g.stacks.map(() => false), open = hero === k;
      let by = open ? hero + 1 : k;
      while (open && by < n - 1 && rand() >= (real.push[by]?.[cls[by]] ?? 0)) by++;
      inHand[by] = true;
      if (!open || by < n - 1) { bet[by] = live[by]; this.answers(by, open ? by + 1 : hero + 1, bet, inHand, 0); }
      return worth(played(bet, inHand).final, hero);
    },
    /** The hero goes in: `each` gets every class with its weight, what he ends with, the chips he won and could win in the pots, and whether somebody meets him. */
    play(hero: number, each: (h: number, w: number, v: number, got: number, total: number, met: boolean) => void): void {
      const bet = [...blind], inHand = g.stacks.map(() => false), open = hero === k;
      bet[k] = live[k]; inHand[k] = true;
      bet[hero] = Math.min(to, live[hero]); inHand[hero] = true;
      this.answers(k, hero + 1, bet, inHand, open ? 0 : 1);
      const rivals: number[] = [];
      for (let p = 0; p < n; p++) if (inHand[p] && p !== hero) rivals.push(p);
      const marks = [...new Set(rivals.map((p) => score[p]))].sort((a, b) => a - b), results: ({ v: number; got: number; total: number } | undefined)[] = [], own = score[hero];
      for (let h = 0; h < N; h++) {
        if (!weight[h]) continue;
        // the result depends only on whom he beats and ties
        let at = 0;
        const s = made[h];
        while (at < marks.length && s > marks[at]) at++;
        at = 2 * at + (at < marks.length && s === marks[at] ? 1 : 0);
        let r = results[at];
        if (!r) {
          score[hero] = s;
          const { final, pots } = played(bet, inHand);
          let v = worth(final, hero);
          // the bounty of a player who is out goes to the winner of the last pot he could win
          if (g.bounty) for (const p of rivals) if (final[p] <= EPS) {
            const last = pots.filter((x) => x.eligible.includes(p)).pop();
            if (last?.winners.includes(hero)) v += bountyPayoff(g, g.bounty.units[p]) / last.winners.length;
          }
          const mine = pots.filter((x) => x.eligible.includes(hero)), total = mine.reduce((a, x) => a + x.amount, 0), got = mine.reduce((a, x) => a + (x.winners.includes(hero) ? x.amount / x.winners.length : 0), 0);
          results[at] = r = { v, got, total };
        }
        each(h, weight[h], r.v, r.got, r.total, rivals.length > 0);
      }
      score[hero] = own;
    },
  };
}

/** A blind that is all-in on its post lies between the shover and the seat: nobody can have folded there. */
const blocked = (real: RunStrategy, k: number, j: number): boolean => real.forced[k]?.some((x, p) => x && p > k && p < j) ?? false;

/** null: no such decision (`blocked`, or the shover never shoves). */
export function manyCallers(g: MultiGame, real: RunStrategy, node: StudyNode, deals = 0, seed = 0): ManyEv | null {
  const { hero, opener: k } = node, open = node.action === 'open';
  if (!open && blocked(real, k, hero)) return null;
  const table = dealer(g, real, k, 1e5 * seed + 1000 * k + 10 * hero + g.stacks.length);
  let folds = 0;
  const { live, blind } = posts(g), price = Math.min(Math.max(live[k], 1), live[hero]) - blind[hero];
  deals ||= Math.round(MANY_DEALS * Math.min(2, Math.max(1, live[k] / MORE_DEALS_BB)));
  const sum = new Float64Array(N), weight = new Float64Array(N), called = new Float64Array(N), won = new Float64Array(N), pots = new Float64Array(N);
  for (let d = 0; d < deals; d++) {
    if (!table.deal(hero + 1, !open)) return null;
    folds += table.fold(hero);
    table.play(hero, (h, w, v, got, total, met) => {
      sum[h] += w * v; weight[h] += w;
      if (met) { called[h] += w; won[h] += w * got; pots[h] += w * total; }
    });
  }
  return {
    ev: Array.from(sum, (x, h) => x / weight[h]), fold: folds / deals, called: Array.from(called, (x, h) => x / weight[h]), equity: Array.from(won, (x, h) => (pots[h] > 0 ? x / pots[h] : NaN)),
    need: Array.from(pots, (x, h) => (price * called[h]) / x),
  };
}

/** Rounds and deals per round of `settledRows`; the gap (bb) over which a hand goes from never to always; how fast old rounds fade. */
const ROUNDS = 32, ROUND_DEALS = 250, SOFT_BB = 0.15, FADE = 0.08;

/**
 * The shove range of seat `k` and the calls behind it once all of them have answered each other: `start` (the cut ranges) is played, every
 * seat notes what each hand was worth, and moves towards its better action; round after round. The seats that open after `k` keep `start`.
 */
export function settledRows(g: MultiGame, start: RunStrategy, k: number, rounds = ROUNDS, deals = ROUND_DEALS): { push: number[]; call: number[][] } {
  const n = g.stacks.length, { chipValue } = gameUtility(g);
  const real: RunStrategy = { forced: start.forced, push: start.push.slice(), call: start.call.slice() };
  real.push[k] = [...start.push[k]]; real.call[k] = Array.from({ length: n }, (_, j) => [...(start.call[k]?.[j] ?? [])]);
  const table = dealer(g, real, k, 7 + 1000 * k + n), seats = Array.from({ length: n - k }, (_, i) => k + i).filter((j) => j === k || (!start.forced[k]?.[j] && !blocked(start, k, j)));
  const mean = seats.map((j) => { const row = j === k ? real.push[k] : real.call[k][j]; return Float64Array.from({ length: N }, (_, h) => (2 * (row[h] ?? 0) - 1) * SOFT_BB); });
  for (let t = 1; t <= rounds; t++) {
    const sum = seats.map(() => new Float64Array(N)), weight = seats.map(() => new Float64Array(N)), step = Math.max(FADE, 2 / (t + 3));
    for (const shover of [false, true]) for (let d = 0; d < deals; d++) {
      if (!table.deal(k + 1, shover)) break;
      for (let i = 0; i < seats.length; i++) if ((seats[i] !== k) === shover) {
        const fold = table.fold(seats[i]), s = sum[i], w = weight[i];
        table.play(seats[i], (h, x, v) => { s[h] += x * (v - fold); w[h] += x; });
      }
    }
    seats.forEach((j, i) => {
      const row = j === k ? real.push[k] : real.call[k][j];
      for (let h = 0; h < N; h++) if (weight[i][h]) {
        mean[i][h] += step * (sum[i][h] / weight[i][h] / chipValue - mean[i][h]);
        row[h] = Math.min(1, Math.max(0, 0.5 + mean[i][h] / (2 * SOFT_BB)));
      }
    });
  }
  return { push: real.push[k], call: real.call[k] };
}

/** The cut ranges of a solve, and the settled ones of every opener asked for so far. */
const solved = new WeakMap<MultiPushFoldResult, { cut: ReturnType<typeof realStrategy>; settled: Map<number, RunStrategy> }>();

/** The settled strategies around an opener when one caller is not the whole story for this decision, or (a number) for the rows of that opener; null: the solution stands. */
export function shortStrategy(g: MultiGame, res: MultiPushFoldResult, at: StudyNode | number): RunStrategy | null {
  const k = typeof at === 'number' ? at : at.opener;
  let x = solved.get(res);
  if (!x) solved.set(res, (x = { cut: realStrategy(g, res), settled: new Map() }));
  const { cut, settled } = x;
  if (!(typeof at === 'number' ? needsManyRows(cut, k) : needsMany(cut, at))) return null;
  let y = settled.get(k);
  if (!y) {
    const rows = settledRows(g, cut, k);
    settled.set(k, (y = { forced: cut.forced, push: cut.push.map((r, p) => (p === k ? rows.push : r)), call: cut.call.map((r, p) => (p === k ? rows.call : r)) }));
  }
  return y;
}
