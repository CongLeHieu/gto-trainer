// What the page says about a finished hand against the bot, and the totals over all hands. Pure.
import { DrillGrade, GRADES } from '../drill';
import { isNum, isObject } from '../num';
import type { NoGrade, PlayDecision, PlayView } from './playHand';

/** Equity (against the player's whole range) under which a bet of the bot is called a bluff, and a call a float. */
export const BLUFF_EQUITY = 0.4, RIVER_BLUFF_EQUITY = 0.5, FLOAT_EQUITY = 0.33;
/** A call of a 3-bet that gains less than this over folding is a light one (bb). */
export const LIGHT_CALL_BB = 0.3;

const AGGRESSIVE = ['bet', 'raise', 'allin'];

/** Short name of what the bot did with its hand, for the plays the owner asked for: bluffs, floats, light calls of a 3-bet. */
export function botPlay(log: readonly PlayDecision[], i: number): string | null {
  const d = log[i], kind = d.options[d.chosen].kind;
  if (d.street === 'preflop') {
    const facing3bet = log.slice(0, i).filter((x) => x.options[x.chosen].kind === 'raise').length === 2;
    const fold = d.options.findIndex((o) => o.kind === 'fold');
    return kind === 'call' && facing3bet && d.loss && d.loss[fold] - d.loss[d.chosen] < LIGHT_CALL_BB ? 'call 3-bet nhẹ' : null;
  }
  if (d.equity === undefined) return null;
  if (AGGRESSIVE.includes(kind)) return d.equity < (d.street === 'river' ? RIVER_BLUFF_EQUITY : BLUFF_EQUITY) ? 'bluff' : null;
  return kind === 'call' && d.street !== 'river' && d.equity < FLOAT_EQUITY ? 'float (call nhẹ)' : null;
}

export const NO_GRADE_TEXT: Record<NoGrade, string> = {
  offRange: 'Không chấm: solver không mang tay này tới đây',
  thin: 'Không chấm: bot rất hiếm khi đi nhánh này',
  unstable: 'Không chấm: EV chưa đủ chính xác',
};

/** Totals over the hands played in this browser. */
export interface PlayTotals { hands: number; net: number; lost: number; graded: number; grades: Record<DrillGrade, number> }

export const noTotals = (): PlayTotals => ({ hands: 0, net: 0, lost: 0, graded: 0, grades: Object.fromEntries(GRADES.map((g) => [g, 0])) as PlayTotals['grades'] });

/** Stored totals, or empty ones when they are damaged. */
export function parseTotals(x: unknown): PlayTotals {
  if (!isObject(x) || !isObject(x.grades)) return noTotals();
  const grades = x.grades;
  return [x.hands, x.net, x.lost, x.graded, ...GRADES.map((g) => grades[g])].every(isNum) ? (x as unknown as PlayTotals) : noTotals();
}

/** Totals after a finished hand. */
export function addHand(t: PlayTotals, v: PlayView): PlayTotals {
  const grades = { ...t.grades };
  for (const d of v.log) if (d.who === 'hero' && d.grade) grades[d.grade]++;
  const r = v.result!;
  return { hands: t.hands + 1, net: t.net + r.net, lost: t.lost + r.lost, graded: t.graded + r.graded, grades };
}
