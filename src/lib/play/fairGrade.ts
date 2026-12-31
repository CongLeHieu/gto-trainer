// Where the bot game does not fault the player for the preflop model's own habits (docs/BOTS.md, QA cold-calls bots R-1, R-2, P-2): it
// goes all-in too often from 20bb, never calls an open with a pair in the BB, and raises trash over a limp. Pure.
import { CALL_LOW_NOTE, scorePreflop, SOFT_NOTE } from '../drillPreflop';
import { DrillGrade } from '../drill';
import { evaluate } from '../evaluator';
import { HAND_CLASSES } from '../hands';
import type { PreflopReport } from '../preflopStudy';

/** From this stack on the model goes all-in over a limp, an open, a 3-bet or first in more than strong players do. */
export const DEEP_JAM_BB = 20;
/** The SB first in: limping and raising are closer than this to each other as far as the model can tell. */
const LIMP_OR_RAISE_BB = 0.4;

/** Hands strong players 3-bet or shove in the BB: with these a call stays a small mistake. */
const RERAISE = new Set(['AA', 'KK', 'QQ', 'JJ', 'AKs', 'AKo']);
/** Hands every strong player raises over a limp of the SB. */
const RAISE_LIMP = new Set([...RERAISE, 'TT', '99', 'AQs', 'AQo']);

export const JAM_NOTE = 'Mô hình preflop all-in ở stack này nhiều hơn người chơi thật, nên ở đây không all-in vẫn được tính là đúng.';
export const BB_CALL_NOTE = 'Mô hình 3-bet và all-in ở BB nhiều hơn người chơi thật. Call open với tay này là cách chơi bình thường, nên được tính là đúng.';
export const FREE_CHECK_NOTE = 'Check miễn phí với tay này là cách chơi bình thường. Mô hình raise sau limp nhiều hơn người chơi thật.';
export const LIMP_RAISE_NOTE = 'Limp hay raise với tay này gần ngang nhau, chênh lệch nhỏ hơn sai số của mô hình.';

export interface FairPreflop { best: number; loss: number[]; grade: DrillGrade | null; note?: string }

/** The drill's grade of the choice, with the options above counted as right (loss 0). `grade` null: the model's numbers here are no measure. */
export function fairPreflop(r: PreflopReport, cls: number, chosen: number): FairPreflop {
  const s = scorePreflop(r, cls, chosen), loss = [...s.losses], { kind } = r.node, first = r.actions[s.best];
  const fold = r.actions.indexOf('fold'), beatsFold = (i: number) => fold < 0 || s.ev[i] > s.ev[fold];
  const right = new Map<number, string>();
  const label = HAND_CLASSES[cls].label, reraise = kind === 'vsRaise' && RERAISE.has(label);
  if (kind === 'vsRaise' && first !== 'call' && first !== 'fold' && !reraise) {
    r.actions.forEach((a, i) => { if (a === 'call' && beatsFold(i)) right.set(i, BB_CALL_NOTE); });
  }
  if (kind === 'vsLimp' && first !== 'call' && !RAISE_LIMP.has(label)) right.set(r.actions.indexOf('call'), FREE_CHECK_NOTE);
  if (first === 'allin' && r.stackBb >= DEEP_JAM_BB && ['rfi', 'vsRaise', 'vsLimp', 'vsIso', 'vs3bet'].includes(kind)) {
    r.actions.forEach((a, i) => { if (((a === 'call' && !reraise && kind !== 'vsLimp') || (a === 'raise' && kind !== 'vs3bet')) && beatsFold(i) && !right.has(i)) right.set(i, JAM_NOTE); });
  } else if (kind === 'rfi' && first !== 'allin' && r.actions.includes('call')) {
    r.actions.forEach((a, i) => { if (i !== s.best && (a === 'call' || a === 'raise') && beatsFold(i) && s.ev[s.best] - s.ev[i] < LIMP_OR_RAISE_BB) right.set(i, s.freq[r.actions.indexOf('allin')] >= 0.5 ? JAM_NOTE : LIMP_RAISE_NOTE); });
  } else if (kind === 'rfi' && first === 'allin' && RERAISE.has(label)) {
    r.actions.forEach((a, i) => { if (a === 'raise') right.set(i, JAM_NOTE); }); // a small raise with a big hand is normal at any depth
  }
  const eased = right.has(chosen) && loss[chosen] > 0;
  for (const i of right.keys()) loss[i] = 0;
  if (kind === 'vsLimp' && (r.actions[chosen] === 'raise' || (r.actions[chosen] === 'allin' && r.stackBb >= DEEP_JAM_BB))) return { best: s.best, loss, grade: null };
  if (eased) return { best: s.best, loss, grade: 'correct', note: right.get(chosen) };
  return { best: s.best, loss, grade: s.grade, ...(s.callLow ? { note: CALL_LOW_NOTE } : s.soft ? { note: SOFT_NOTE } : {}) };
}

/**
 * The grade against a bot with a preflop flaw; `r`: the solver's node, `versus`: the same node against this bot. The options above count as
 * right only where the flaw leaves the best action as it is: an all-in or raise that is best because of the flaw is what the player is there to find.
 */
export function fairExploit(r: PreflopReport, versus: PreflopReport, cls: number, chosen: number): FairPreflop {
  // a raise over a limp has no grade against any bot, so a check is not measured by it
  if (r.best[cls] === versus.best[cls] || r.node.kind === 'vsLimp') return fairPreflop(versus, cls, chosen);
  const { best, losses, grade } = scorePreflop(versus, cls, chosen);
  return { best, loss: losses, grade };
}

export const TOP_PAIR_NOTE = 'Mô hình raise tay này nhiều hơn vì range BB của nó không có set. Call là cách chơi bình thường, nên phần mất chỉ tính tối đa mức Hơi lệch.';

/** Whether the hand makes top pair, an overpair or better on the flop, not counting what the board makes alone. */
export function topPairOrBetter(cards: readonly number[], board: readonly number[]): boolean {
  const ranks = board.map((c) => c >> 2), top = Math.max(...ranks), [a, b] = cards.map((c) => c >> 2);
  if ((a === b && a > top) || a === top || b === top) return true;
  const paired = new Set(ranks).size < ranks.length, category = evaluate([...cards, ...board]) >> 20;
  return category >= (paired ? 3 : 2);
}
