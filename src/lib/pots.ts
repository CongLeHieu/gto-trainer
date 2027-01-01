// Main pot and side pots of an all-in hand, for any number of players in it. Used by the tournament run, where a blind
// can be all-in on his post, a shove can be called more than once and stacks differ (realism review P-1 / P-3).
import { fmtBb } from './format';
import type { AnteType } from './tournament';

const EPS = 1e-9;

/** What a player reads first at the table: the pot he can win and what he must add to call. */
export interface Price {
  pot: number;
  toCall: number;
  /** Every chip on the table, when it can be more than what the hero can win (`pot`). */
  total?: number;
}

/**
 * The price for the hero from the chips in front of every seat (`bet`: blinds and bets; `dead`: antes; `live`: the
 * hero's stack after his ante, his bet included). Chips above what he can match are not in the pot he plays for.
 */
export function priceOf(bet: readonly number[], dead: number, hero: number, live: number): Price {
  const mine = bet[hero];
  const toCall = Math.max(0, Math.min(Math.max(...bet), live) - mine);
  return { pot: dead + bet.reduce((a, x) => a + Math.min(x, mine + toCall), 0), toCall };
}

/** `canCall` false: no call is offered (first in without a limp), so only the pot. "Pot 4.7bb, call thêm 1.2bb: cần khoảng 20% equity nếu chỉ tính chip." */
export function priceText({ pot, toCall, total = pot }: Price, icm = false, canCall = true, behind = false): string {
  const head = total > pot + EPS ? `Pot ${fmtBb(total)}bb (${behind ? 'lúc này bạn tranh được' : 'bạn thắng được tối đa'} ${fmtBb(pot)}bb)` : `Pot ${fmtBb(pot)}bb`;
  if (toCall <= EPS || !canCall) return `${head}.`;
  return `${head}, call thêm ${fmtBb(toCall)}bb: cần khoảng ${Math.round((100 * toCall) / (pot + toCall))}% equity nếu chỉ tính chip${icm ? ' (ICM đòi cao hơn)' : ''}.${behind ? ' Sau bạn còn người chưa hành động, nên riêng với người vừa cược, equity cần cao hơn mức này một chút.' : ''}`;
}

export interface Pot {
  amount: number;
  /** Positions that can win it, and the ones that do (several: split). */
  eligible: number[];
  winners: number[];
}

export interface PotInput {
  stacks: readonly number[];
  /** Chips each position put in as an ante, and as blind or bet. */
  ante: readonly number[];
  anteType: AnteType;
  bet: readonly number[];
  /** Still in the hand (all others folded). */
  inHand: readonly boolean[];
  /** Showdown score by position (higher wins); read only when two or more are in. */
  score: (p: number) => number;
}

/**
 * Splits the chips into pots layer by layer and pays them. A player wins from each opponent at most what he put in
 * himself. The big-blind ante is dead money in the main pot; a classic ante a player could not post in full is only
 * matched up to what he posted. A layer one player alone paid for is his own uncalled bet: it goes back and is no pot.
 */
export function settle({ stacks, ante, anteType, bet, inHand, score }: PotInput): { final: number[]; pots: Pot[] } {
  const live = inHand.map((x, p) => (x ? p : -1)).filter((p) => p >= 0);
  const final = stacks.map((s, p) => s - ante[p] - bet[p]);
  const pots: Pot[] = [];
  const pay = (amount: number, eligible: number[]) => {
    if (amount <= EPS || !eligible.length) return;
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === eligible.length) { last.amount += amount; return; } // eligible sets only shrink
    pots.push({ amount, eligible, winners: [] });
  };
  const layers = (put: readonly number[]) => {
    let from = 0;
    for (const to of [...new Set(live.map((p) => put[p]))].sort((a, b) => a - b)) {
      if (to <= from + EPS) continue;
      const eligible = live.filter((p) => put[p] >= to - EPS);
      const part = (x: number) => Math.max(0, Math.min(x, to) - from);
      const total = put.reduce((a, x) => a + part(x), 0);
      if (eligible.length === 1 && live.length > 1 && total - part(put[eligible[0]]) <= EPS) final[eligible[0]] += total;
      else pay(total, eligible);
      from = to;
    }
    // A folded blind above every bet in the hand is returned (it was never matched).
    put.forEach((x, p) => { if (x > from + EPS) final[p] += x - from; });
  };
  if (anteType === 'classic') layers(ante);
  else pay(ante.reduce((a, x) => a + x, 0), live);
  // Antes and bets are layered apart, so the last ante pot may have fewer players than the first bet pot: keep them apart.
  const antePots = pots.splice(0);
  layers(bet);
  if (antePots.length) {
    const first = pots[0];
    const main = antePots[antePots.length - 1];
    if (first && first.eligible.length === main.eligible.length) { first.amount += main.amount; antePots.pop(); }
    pots.unshift(...antePots);
  }
  for (const pot of pots) {
    const best = pot.eligible.length === 1 ? 0 : Math.max(...pot.eligible.map(score));
    pot.winners = pot.eligible.length === 1 ? pot.eligible : pot.eligible.filter((p) => score(p) === best);
    for (const p of pot.winners) final[p] += pot.amount / pot.winners.length;
  }
  return { final, pots };
}
