// What the page says about a finished hand against the bot, and the totals over all hands. Pure.
import { RANKS } from '../cards';
import { isGood, DrillGrade, GRADE_LIMITS, GRADES } from '../drill';
import { categoryOf, evaluate } from '../evaluator';
import { isNum, isObject } from '../num';
import { Bot, flawsOf, isFlawed } from './bots';
import { ExploitGrade, NoGrade, PlayDecision, PlayView, POT_LIMITS } from './playHand';

/** Equity (against the player's whole range) under which a bet of the bot is called a bluff, and a call a float. */
export const BLUFF_EQUITY = 0.4, RIVER_BLUFF_EQUITY = 0.5, FLOAT_EQUITY = 0.33;
/** A call of a 3-bet that gains less than this over folding is a light one (bb). */
export const LIGHT_CALL_BB = 0.3;

const AGGRESSIVE = ['bet', 'raise', 'allin'];

/** Short name of what the bot did with its hand, for the plays the owner asked for: bluffs, floats, light calls of a 3-bet. */
export function botPlay(log: readonly PlayDecision[], i: number): string | null {
  const d = log[i], kind = d.options[d.chosen].kind;
  if (d.street === 'preflop') {
    // open, 3-bet (never an all-in), and now the opener: exactly two decisions came before
    const facing3bet = i === 2 && log[0].options[log[0].chosen].kind === 'raise' && log[1].options[log[1].chosen].kind === 'raise';
    const fold = d.options.findIndex((o) => o.kind === 'fold');
    return kind === 'call' && facing3bet && d.loss && d.loss[fold] - d.loss[d.chosen] < LIGHT_CALL_BB ? 'call 3-bet nhẹ' : null;
  }
  if (d.equity === undefined) return null;
  if (AGGRESSIVE.includes(kind)) return d.equity < (d.street === 'river' ? RIVER_BLUFF_EQUITY : BLUFF_EQUITY) ? 'bluff' : null;
  return kind === 'call' && d.street !== 'river' && d.equity < FLOAT_EQUITY ? 'float (call nhẹ)' : null;
}

/** The grade that counts: against a bot with a weakness the one against its best exploit, which the player is there to practise. */
export const mainGrade = (bot: Bot, d: PlayDecision): ExploitGrade | null => (d.who !== 'hero' ? null : isFlawed(bot) ? d.exploit ?? null : d);

/** The option that loses least. */
export const bestOf = (loss: readonly number[]) => loss.reduce((b, x, i) => (x < loss[b] ? i : b), 0);

export interface Deviation {
  /** Options: the solver's most frequent action with this hand, and the best one against this bot. */
  solver: number;
  exploit: number;
  /** The solver plays the exploit fairly often too. */
  mixed: boolean;
  /** The exploit gives up a bet or raise of the solver: it earns on the later streets (QA T-11b P-1). */
  waits: boolean;
}

/**
 * Where the best exploit of this bot is another action than the one the solver mostly takes (QA T-11b P-2), by more than the
 * error of our solutions. null: the same, or not known.
 */
export function deviation(d: PlayDecision): Deviation | null {
  const x = d.exploit?.loss;
  if (!d.loss || !x || !d.exploit!.grade) return null;
  const solver = d.freq ? d.freq.indexOf(Math.max(...d.freq)) : d.best ?? bestOf(d.loss), exploit = d.exploit!.best ?? bestOf(x);
  const kind = (i: number) => d.options[i].kind;
  const noise = d.street === 'preflop' ? GRADE_LIMITS.correct : POT_LIMITS.noise * d.pot;
  // without frequencies only a loss tells that the solver would not play it
  if (!d.freq && d.loss[exploit] < noise) return null;
  return x[solver] - x[exploit] >= noise
    ? { solver, exploit, mixed: (d.freq?.[exploit] ?? 0) >= 0.25, waits: d.street !== 'preflop' && AGGRESSIVE.includes(kind(solver)) && ['check', 'call'].includes(kind(exploit)) }
    : null;
}

/** The bot's weakness as the player reads it, with this kind of stack. */
export const weaknessText = (bot: Bot, pushFold: boolean): string => (pushFold ? bot.short?.text ?? 'Stack ngắn: bot đánh push/fold như solver.' : bot.weakness);

/** The reason to call when this bot has raised the player's bet: a floater's weakness text speaks of bets after a check. */
export const RAISED_BY_FLOATER = 'Range của bot ở đây có nhiều tay rác đã call từ flop.';

/** Whether the bot's weakness is the reason for playing `best` (realism 4, R-4): else the page gives none. */
export function weaknessFits(bot: Bot, d: PlayDecision, best: number, pushFold = false): boolean {
  const { kind } = d.options[best];
  if (d.street === 'preflop') return !!flawsOf(bot, pushFold);
  const k = bot.post[d.street];
  if (AGGRESSIVE.includes(kind)) return !!k?.fold || (!!k?.call && (d.equity ?? 0) >= 0.5);
  return kind === 'call' && !!(k?.bluff || k?.raise);
}

/** Under this equity a hand has no value to wait with. */
const WAIT_EQUITY = 0.45;
/**
 * Why waiting beats the solver's bet or raise against this bot (realism 4, P-2). `closes`: the player's check ends the hand. A bot that calls
 * too much does not fold weak hands to a bet, so no reason is given there.
 */
export function waitText(d: PlayDecision, best: number, closes: boolean, bot?: Bot): string {
  const call = d.options[best].kind === 'call', weak = d.equity !== undefined && d.equity < WAIT_EQUITY;
  if (weak) return call ? 'Tay này chưa đủ mạnh: call lời hơn raise trước bot này.' : `Tay này chưa đủ mạnh: ${closes ? 'xem bài luôn' : 'check'} lời hơn bet trước bot này.`;
  const standard = `${call ? 'Raise' : 'Bet'} vẫn là cách chơi chuẩn`;
  if (d.street !== 'preflop' && bot?.post[d.street]?.call) return `${standard}, nhưng trước bot này ${call ? 'call' : closes ? 'xem bài luôn' : 'check'} lời hơn.`;
  if (d.street !== 'river') return `${standard}, nhưng ${call ? 'call' : 'check'} lời hơn vì ${call ? 'raise' : 'bet'} làm bot bỏ nhiều tay yếu, còn để nó ở lại thì nó còn mắc lỗi ở các hành động sau.`;
  return call ? `${standard}, nhưng raise làm bot bỏ các tay yếu hơn.` : `${standard}, nhưng ${closes ? 'bot này ít trả tiền bằng tay yếu hơn' : 'check để bot tự bet bằng tay yếu'} thì lời hơn.`;
}

export const NO_GRADE_TEXT: Record<NoGrade, string> = {
  offRange: 'Không chấm: preflop solver không chơi tay này như vậy, nên không có số liệu flop cho nó',
  thin: 'Không chấm: bot hiếm khi đi nhánh này nên EV kém chính xác',
  unstable: 'Không chấm: lời giải ở đây chưa đủ chính xác',
  model: 'Không chấm: sau khi SB limp, mô hình raise và all-in cả tay rất yếu mà check nhiều tay khá, khác xa người chơi thật',
  size: 'Không chấm: flop được giải sẵn, nên từ khi có một cỡ bet ngoài lời giải, phần còn lại của flop không có số liệu',
};

/** Why a decision has no grade; before the flop there is no flop to speak of. */
export const noGradeText = (d: PlayDecision): string | undefined => {
  const why = d.noGrade ?? d.exploit?.noGrade;
  // only the grade against the weakness is missing
  if (why && d.grade && !d.noGrade) return `Điểm khai thác: ${NO_GRADE_TEXT[why][0].toLowerCase()}${NO_GRADE_TEXT[why].slice(1)}`;
  if (why === 'size' && d.street !== 'flop') return 'Không chấm: máy chưa giải được đúng cỡ bet này';
  return why === 'offRange' && d.street === 'preflop' ? 'Không chấm: solver không đi tới đây với tay này, nên không có số liệu cho nó' : why && NO_GRADE_TEXT[why];
};

/** A preflop choice where the solution goes all-in deeper than players do (docs/PREFLOP.md §2.1). */
export const deepJamBest = (d: PlayDecision, stackBb: number): boolean =>
  d.who === 'hero' && d.street === 'preflop' && stackBb >= 20 && d.best !== undefined && d.options[d.best].kind === 'allin';

/** A postflop choice of the player that is graded right although the solver hardly ever makes it (such as most donk bets). */
export const rareChoice = (d: PlayDecision): boolean =>
  d.who === 'hero' && d.street !== 'preflop' && d.grade !== null && isGood(d.grade) && !!d.freq && d.freq[d.chosen] < 0.05;

/** Bit offset of the leading rank in a score, and how many ranks follow it: high card, pair, two pair, trips, straight, flush, full house, quads, straight flush. */
const RANK_BITS = [[16, 4], [12, 3], [8, 2], [8, 2], [0, 0], [16, 4], [4, 1], [4, 1], [0, 0]];

/**
 * "Pair Q, kicker A", "Two pair Q và 9, kicker K", "Straight tới T": the best hand of the cards. With the `other` player's cards as many
 * kickers as it takes to see who wins and why.
 */
export function handText(cards: readonly number[], other?: readonly number[]): string {
  const score = evaluate(cards), name = categoryOf(score);
  const rival = other ? evaluate(other) : score;
  // where the evaluator keeps the ranks that matter, per category (evaluator.ts)
  const [top, more] = RANK_BITS[score >> 20];
  const ranks = (s: number) => Array.from({ length: more + 1 }, (_, i) => (s >> (top - 4 * i)) & 15);
  const own = ranks(score), theirs = ranks(rival), [a, b] = own.map((r) => RANKS[r]);
  /** The kickers from rank `i` on, up to the first that differs from the other player's. */
  const kickers = (i: number) => {
    const at = rival >> 20 === score >> 20 && rival !== score ? own.findIndex((r, k) => r !== theirs[k]) : -1;
    return own.slice(i, Math.max(i, at) + 1).map((r) => RANKS[r]).join(', ');
  };
  switch (name) {
    case 'Two pair': return `${name} ${a} và ${b}, kicker ${kickers(2)}`;
    case 'Full house': return `${name} ${a} trên ${b}`;
    case 'High card': case 'Pair': case 'Trips': case 'Quads': return `${name} ${a}, kicker ${kickers(1)}`;
    case 'Flush': return `${name} tới ${kickers(0)}`;
    default: return `${name} tới ${a}`;
  }
}

/** Totals over the hands played in this browser. */
export interface PlayTotals {
  hands: number; net: number; lost: number; graded: number;
  /** Against the best exploit of a flawed bot. */
  exploitLost: number; exploitGraded: number;
  grades: Record<DrillGrade, number>;
}

export const noTotals = (): PlayTotals => ({ hands: 0, net: 0, lost: 0, graded: 0, exploitLost: 0, exploitGraded: 0, grades: Object.fromEntries(GRADES.map((g) => [g, 0])) as PlayTotals['grades'] });

/** Stored totals, or empty ones when they are damaged. */
export function parseTotals(x: unknown): PlayTotals {
  if (!isObject(x) || !isObject(x.grades)) return noTotals();
  const grades = x.grades;
  const all = { exploitLost: 0, exploitGraded: 0, ...x }; // totals stored before the flawed bots have no exploit part
  return [x.hands, x.net, x.lost, x.graded, all.exploitLost, all.exploitGraded, ...GRADES.map((g) => grades[g])].every(isNum) ? (all as unknown as PlayTotals) : noTotals();
}

/** Totals after a finished hand. */
export function addHand(t: PlayTotals, v: PlayView): PlayTotals {
  const grades = { ...t.grades };
  for (const d of v.log) {
    const g = mainGrade(v.opponent, d)?.grade;
    if (g) grades[g]++;
  }
  const r = v.result!;
  return { hands: t.hands + 1, net: t.net + r.net, lost: t.lost + r.lost, graded: t.graded + r.graded, exploitLost: t.exploitLost + r.exploitLost, exploitGraded: t.exploitGraded + r.exploitGraded, grades };
}
