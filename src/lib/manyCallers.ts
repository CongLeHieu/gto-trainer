// A push/fold decision with few bb, played out with any number of callers (B-136). The solver ends the action at the first caller, so
// under about 6bb its ranges and EVs are far too wide (shortRanges.ts). Here every hand of the hero is played against the cut ranges:
// the cards and answers of the others are drawn once per deal, then all 169 hands meet them. Side pots, ICM and bounties are exact per
// deal; who calls behind a caller follows callRules.ts. Pure and seeded: the same game gives the same numbers.
import { callFreq, overcallOk, type RunStrategy } from './callRules';
import { rng } from './cards';
import { posts } from './chips';
import { evaluate } from './evaluator';
import { HAND_CLASSES } from './hands';
import { settle } from './pots';
import { bountyPayoff, gameUtility, type MultiGame } from './pushfoldMulti';
import type { StudyNode } from './study';

export interface ManyEv {
  /** EV of the shove or call per class, in the game's payoff units. */
  ev: number[];
  /** EV of his fold (the others play on); null on chips alone, where it is what he has left. */
  fold: number | null;
  /** Open node: how often somebody calls. */
  called: number[];
  /** His mean share of the chips he can win when it comes to a showdown. */
  equity: number[];
}

const N = HAND_CLASSES.length, EPS = 1e-9;
export const MANY_DEALS = 12000;
const CLASS_OF = new Map(HAND_CLASSES.flatMap((h, i) => h.combos.map(([a, b]) => [Math.min(a, b) * 52 + Math.max(a, b), i] as const)));

/** null: a blind that is all-in on its post lies between the shover and the hero (nobody can have folded there). */
export function manyCallers(g: MultiGame, real: RunStrategy, node: StudyNode, deals = MANY_DEALS, seed = 0): ManyEv | null {
  const n = g.stacks.length, { hero, opener: k } = node, open = node.action === 'open', { blind, ante, live } = posts(g);
  for (let p = k + 1; !open && p < hero; p++) if (real.forced[k]?.[p]) return null;
  const rand = rng(1e5 * seed + 1000 * k + 10 * hero + n), { util, chipValue } = gameUtility(g), dead = ante.reduce((a, x) => a + x, 0), to = Math.max(live[k], 1);
  const cum: number[] = [];
  HAND_CLASSES.reduce((a, c, h) => (cum[h] = a + (real.push[k]?.[h] ?? 0) * c.combos.length), 0);
  if (!open && !(cum[N - 1] > 0)) return null;
  const cls = new Int32Array(n), used = new Uint8Array(52), cards: number[][] = Array.from({ length: n }, () => [0, 0]), seven = new Array<number>(7), score = new Float64Array(n);
  const card = (): number => { for (;;) { const c = Math.floor(rand() * 52); if (!used[c]) { used[c] = 1; return c; } } };
  const memo = new Map<string, number>(), worth = (final: number[]): number => {
    if (g.mode === 'chipEV') return final[hero];
    const key = final.map((x) => x.toFixed(4)).join();
    let v = memo.get(key);
    if (v === undefined) memo.set(key, (v = util(final)[hero] * chipValue));
    return v;
  };
  /** Seats from `j` on answer the shove of `by`. */
  const answers = (by: number, j: number, bet: number[], inHand: boolean[], callers: number): void => {
    for (const size = Math.max(live[by], 1); j < n; j++) {
      const goal = Math.min(size, live[j]), cost = goal - bet[j], u = rand();
      let goes = cost <= EPS;
      if (!goes) {
        const pot = dead + bet.reduce((s, x) => s + Math.min(x, live[j]), 0), price = cost / (pot + cost), freq = callFreq(real, by, j, cls[j], price);
        goes = callers ? overcallOk(cls[j], freq, u, price, g.mode === 'chipEV' && callers === 1) : u < freq;
      }
      if (goes) { bet[j] = goal; inHand[j] = true; callers++; }
    }
  };
  /** What the hero has when he folds and the others play on with the cards of this deal. */
  const foldWorth = (): number => {
    const bet = [...blind], inHand = g.stacks.map(() => false);
    let by = open ? hero + 1 : k;
    while (open && by < n - 1 && rand() >= (real.push[by]?.[cls[by]] ?? 0)) by++;
    inHand[by] = true;
    if (!open || by < n - 1) { bet[by] = Math.min(Math.max(live[by], 1), live[by]); answers(by, open ? by + 1 : hero + 1, bet, inHand, 0); }
    return worth(settle({ stacks: g.stacks, ante, anteType: g.ante.type, bet, inHand, score: (p) => score[p] }).final);
  };
  let folds = 0;
  const sum = new Float64Array(N), weight = new Float64Array(N), called = new Float64Array(N), share = new Float64Array(N), shown = new Float64Array(N);
  for (let d = 0; d < deals; d++) {
    used.fill(0);
    const bet = [...blind], inHand = g.stacks.map(() => false);
    if (!open) {
      const x = rand() * cum[N - 1], h = cum.findIndex((c) => c > x), { combos } = HAND_CLASSES[h];
      cards[k] = [...combos[Math.floor(rand() * combos.length)]];
      used[cards[k][0]] = used[cards[k][1]] = 1;
    }
    const board = [card(), card(), card(), card(), card()];
    bet[k] = Math.min(to, live[k]); inHand[k] = true;
    bet[hero] = Math.min(to, live[hero]); inHand[hero] = true;
    for (let j = hero + 1; j < n; j++) { const a = card(), b = card(); cards[j] = [a, b]; cls[j] = CLASS_OF.get(Math.min(a, b) * 52 + Math.max(a, b))!; }
    answers(k, hero + 1, bet, inHand, open ? 0 : 1);
    const rivals = inHand.flatMap((x, p) => (x && p !== hero ? [p] : []));
    for (let i = 0; i < 5; i++) seven[i + 2] = board[i];
    for (let p = Math.min(k, hero); p < n; p++) if (p > hero || (p === k && !open)) { seven[0] = cards[p][0]; seven[1] = cards[p][1]; score[p] = evaluate(seven); }
    if (g.mode === 'icm') folds += foldWorth();
    const marks = [...new Set(rivals.map((p) => score[p]))].sort((a, b) => a - b), results = new Map<number, { v: number; share: number }>();
    for (let h = 0; h < N; h++) {
      const { combos } = HAND_CLASSES[h];
      let free = 0, pick: readonly number[] | null = null;
      for (const c of combos) if (!used[c[0]] && !used[c[1]] && rand() * ++free < 1) pick = c;
      if (!pick) continue;
      const w = free / combos.length;
      // the result depends only on whom he beats and ties
      let at = 0;
      if (marks.length) {
        seven[0] = pick[0]; seven[1] = pick[1];
        const s = evaluate(seven);
        while (at < marks.length && s > marks[at]) at++;
        at = 2 * at + (at < marks.length && s === marks[at] ? 1 : 0);
        score[hero] = s;
      }
      let r = results.get(at);
      if (!r) {
        const { final, pots } = settle({ stacks: g.stacks, ante, anteType: g.ante.type, bet, inHand, score: (p) => score[p] });
        let v = worth(final);
        // the bounty of a player who is out goes to the winner of the last pot he could win
        if (g.bounty) for (const p of rivals) if (final[p] <= EPS) {
          const last = pots.filter((x) => x.eligible.includes(p)).pop();
          if (last?.winners.includes(hero)) v += bountyPayoff(g, g.bounty.units[p]) / last.winners.length;
        }
        const mine = pots.filter((x) => x.eligible.includes(hero)), total = mine.reduce((a, x) => a + x.amount, 0), got = mine.reduce((a, x) => a + (x.winners.includes(hero) ? x.amount / x.winners.length : 0), 0);
        results.set(at, (r = { v, share: total > 0 ? got / total : 0 }));
      }
      sum[h] += w * r.v; weight[h] += w;
      if (rivals.length) { called[h] += w; share[h] += w * r.share; shown[h] += w; }
    }
  }
  return {
    ev: Array.from(sum, (x, h) => x / weight[h]), fold: g.mode === 'icm' ? folds / deals : null, called: Array.from(called, (x, h) => x / weight[h]), equity: Array.from(share, (x, h) => (shown[h] > 0 ? x / shown[h] : NaN)),
  };
}
