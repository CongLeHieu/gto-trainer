// Hand-history analysis (ROADMAP phase 7, part 2): each hero preflop decision of a parsed hand (handHistory.ts
// heroPreflopSpots) is mapped to the nearest spot the app can solve, then scored by EV loss like a drill answer.
//  - push/fold (multiway Nash at the hand's real stacks and antes, chipEV): open shove / fold, call / fold vs one shove;
//  - preflop CFR+ (15–60bb, uniform stacks, grid settings): open raise / all-in / fold, facing one open raise or shove.
// Everything else (limped pots, cold callers, 3-bets and later, deep stacks, 10-max) is reported as not covered, with
// the reason, instead of being guessed. chipEV only: the history carries no payout table, so no ICM.
import { gradeOf, pushFoldSkip, scoreDecision, type DrillGrade } from './drill';
import type { HeroPreflopSpot, ParsedHand } from './handHistory';
import { classOf } from './hands';
import type { PfAction, PreflopGame } from './preflop';
import { PF_GRID } from './preflopGrid';
import { actionLabel, preflopReport, type PreflopNode, type PreflopReport } from './preflopStudy';
import type { PreflopSolution } from './preflopService';
import { MAX_STACK_BB, type MultiGame } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';

export type HhSituation = 'rfi' | 'vsRaise' | 'vsJam';
export const SITUATION_LABELS: Record<HhSituation, string> = { rfi: 'Chưa ai vào pot', vsRaise: 'Gặp open raise', vsJam: 'Gặp open shove' };

interface PlanBase { situation: HhSituation; cls: number; notes: string[] }
export type PushFoldPlan = PlanBase & { model: 'pushfold'; game: MultiGame; node: StudyNode; action: 'play' | 'fold' };
export type PreflopPlan = PlanBase & { model: 'preflop'; game: PreflopGame; node: PreflopNode; action: PfAction };
export type Uncovered = { model: null; reason: string };
export type HhPlan = PushFoldPlan | PreflopPlan | Uncovered;

/** A raise-to at least this share of the starting stack counts as all-in (the rest would be committed anyway). */
export const ALLIN_SHARE = 0.85;
/** Effective stacks the preflop grid serves (snapped to PF_GRID.stacks); outside, the decision is not covered. */
export const PF_EFF_MIN = 13;
export const PF_EFF_MAX = 70;

const nearest = (xs: readonly number[], x: number) => xs.reduce((b, v) => (Math.abs(v - x) < Math.abs(b - x) ? v : b));
const fmt = (x: number) => String(Math.round(x * 10) / 10);

/** The preflop solver's ante for the hand (grid values), with a note when the hand's ante differs. */
function gridAnte(hand: ParsedHand, notes: string[]): PreflopGame['ante'] {
  const anteBb = hand.ante / hand.bb;
  if (!(anteBb > 0)) return { type: 'none', amount: 0 };
  if (hand.bbAnte) {
    if (Math.abs(anteBb - 1) > 0.05) notes.push(`BB ante ${fmt(anteBb)}bb → dùng lời giải BB ante 1bb`);
    return { type: 'bb', amount: 1 };
  }
  if (Math.abs(anteBb - 0.125) > 0.02) notes.push(`Ante ${fmt(anteBb * 100)}% bb → dùng lời giải ante 12.5%`);
  return { type: 'classic', amount: 0.125 };
}

/**
 * The plan for one hero decision: which model scores it, at which node, and the hero's action in that model — or why
 * it is not covered.
 */
export function planSpot(hand: ParsedHand, s: HeroPreflopSpot): HhPlan {
  const no = (reason: string): Uncovered => ({ model: null, reason });
  const n = s.stacksBb.length;
  const h = s.heroIndex;
  if (n < 2 || n > 9) return no(`Bàn ${n} người: mô hình có từ 2 đến 9 người`);
  if (s.raisesBefore >= 2) return no('Gặp 3-bet trở lên: chưa có lời giải (đang làm cây 4-bet / 5-bet)');
  if (s.limpsBefore > 0) return no('Pot đã có người limp: chưa có mô hình');
  if (s.callsBefore > 0) return no('Đã có người call open trước bạn: pot nhiều người, chưa có mô hình');
  if (s.action === 'check') return no('Check ở BB: không có quyết định preflop');
  const cls = classOf(s.heroCards[0], s.heroCards[1]);
  const allIn = s.action === 'raise' && (s.allIn || (s.toBb ?? 0) >= ALLIN_SHARE * s.stackBb);
  const o = s.opener;
  const situation: HhSituation = !o ? 'rfi' : o.allIn ? 'vsJam' : 'vsRaise';
  if (!o && s.action === 'call') return no('Limp: mô hình chỉ có open raise / shove / fold');

  // Push/fold: shove or fold first in, call or fold vs one shove, at the hand's real stacks (pushFoldSkip's depths).
  const pfAction = s.action === 'fold' ? 'fold' : (!o && allIn) || (o?.allIn && s.action === 'call') ? 'play' : null;
  if (pfAction && (!o || o.allIn)) {
    const node: StudyNode = o ? { action: 'call', hero: h, opener: o.index } : { action: 'open', hero: h, opener: h };
    const stacks = s.stacksBb.map((x) => Math.min(MAX_STACK_BB, x));
    const anteBb = hand.ante / hand.bb;
    if (pushFoldSkip(stacks, node) === null && anteBb <= 2) {
      const ante: MultiGame['ante'] = !(anteBb > 0) ? { type: 'none', amount: 0 } : { type: hand.bbAnte ? 'bb' : 'classic', amount: anteBb };
      return { model: 'pushfold', situation, cls, notes: [], game: { stacks, ante, mode: 'chipEV' }, node, action: pfAction };
    }
  }

  // Preflop CFR+: uniform stacks at the nearest grid stack, grid antes and open sizes.
  const notes: string[] = [];
  const eff = o ? Math.min(s.stackBb, s.stacksBb[o.index]) : s.effStackBb;
  if (eff < PF_EFF_MIN) {
    return no(o && !o.allIn
      ? `Gặp open raise ở ${fmt(eff)}bb hiệu dụng: chưa có mô hình (push/fold chỉ có open shove và call shove)`
      : `Stack hiệu dụng ${fmt(eff)}bb: dưới ${PF_EFF_MIN}bb chỉ có push/fold (shove hoặc fold), không có min-raise`);
  }
  if (eff > PF_EFF_MAX) return no(`Stack hiệu dụng ${fmt(eff)}bb: sâu hơn ${PF_EFF_MAX}bb chưa có lời giải`);
  const stackBb = nearest(PF_GRID.stacks, eff);
  if (Math.abs(stackBb - eff) >= 0.5) notes.push(`Stack hiệu dụng ${fmt(eff)}bb → dùng lời giải ${stackBb}bb, mọi stack bằng nhau`);
  // 3–5 handed: the 6-max game with the early seats folded (exact for BB / no ante: the opener's sub-game depends only on the seats behind).
  const gn = n >= 3 && n < 6 ? 6 : n;
  if (gn !== n) notes.push(`Bàn ${n} người: dùng lời giải 6-max, coi các ghế đầu đã fold`);
  const shift = gn - n;
  const ante = gridAnte(hand, notes);
  const sizeOf = (toBb: number, who: string) => {
    const g = nearest(PF_GRID.opens, toBb);
    if (Math.abs(g - toBb) > 0.15) notes.push(`${who} open ${fmt(toBb)}bb → dùng lời giải open ${g}bb`);
    return g;
  };
  const action: PfAction = s.action === 'fold' ? 'fold' : allIn ? 'allin' : s.action === 'call' ? 'call' : 'raise';
  const openBb = o ? (o.allIn ? PF_GRID.opens[1] : sizeOf(o.toBb, 'Đối thủ')) : action === 'raise' ? sizeOf(s.toBb ?? 2, 'Bạn') : PF_GRID.opens[1];
  const node: PreflopNode = o ? { kind: situation as 'vsRaise' | 'vsJam', hero: h + shift, opener: o.index + shift } : { kind: 'rfi', hero: h + shift, opener: h + shift };
  return { model: 'preflop', situation, cls, notes, game: { n: gn, stackBb, ante, openBb }, node, action };
}

export interface HhScore {
  lossBb: number;
  /** How often the solver takes the hero's action with this hand. */
  freqChosen: number;
  grade: DrillGrade;
  chosen: string;
  best: string;
  notes: string[];
}

/** Scores a push/fold plan from the study report of its node (drill scoring), or why it cannot be. */
export function scorePushFold(plan: PushFoldPlan, r: StudyReport): HhScore | Uncovered {
  if (r.forced) return { model: null, reason: 'Bắt buộc call (đã all-in ở blind)' };
  const sc = scoreDecision(r, plan.cls, plan.action);
  const play = plan.node.action === 'open' ? 'Shove' : 'Call';
  const notes = [...plan.notes];
  if (r.rare) notes.push('Đối thủ hầu như không shove ở đây theo lời giải: EV kém tin cậy');
  return {
    lossBb: sc.lossBb, freqChosen: sc.freqChosen, grade: sc.grade, notes,
    chosen: sc.action === 'play' ? play : 'Fold', best: sc.best === 'play' ? play : 'Fold',
  };
}

/** Scores a preflop plan from the preflop report of its node, or why it cannot be (an action the model lacks). */
export function scorePreflop(plan: PreflopPlan, r: PreflopReport): HhScore | Uncovered {
  const kind = plan.node.kind;
  const a = r.actions.indexOf(plan.action);
  if (a < 0) {
    return { model: null, reason: plan.action === 'call' ? 'Mô hình chỉ cho BB call open (các vị trí khác 3-bet hoặc fold)' : `Mô hình không có ${actionLabel(kind, plan.action)} ở đây` };
  }
  const c = plan.cls;
  const b = r.best[c];
  const lossBb = Math.max(0, r.evVsFold[b][c] - r.evVsFold[a][c]);
  const freqChosen = r.freq[a][c];
  const notes = [...plan.notes];
  if (r.rare || r.narrow) notes.push('Đối thủ hầu như không open ở đây theo lời giải: EV kém tin cậy');
  return { lossBb, freqChosen, grade: gradeOf(lossBb, freqChosen), chosen: actionLabel(kind, plan.action), best: actionLabel(kind, r.actions[b]), notes };
}

export interface HhSummary {
  decisions: number;
  scored: number;
  totalLossBb: number;
  byGrade: Record<DrillGrade, number>;
}

/** Totals over scored decisions (results that are not scores — not covered, errors — only count in `decisions`). */
export function summarize(results: readonly (HhScore | Uncovered | null)[]): HhSummary {
  const byGrade: Record<DrillGrade, number> = { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  let scored = 0, totalLossBb = 0;
  for (const r of results) {
    if (!r || 'model' in r) continue;
    scored++;
    totalLossBb += r.lossBb;
    byGrade[r.grade]++;
  }
  return { decisions: results.length, scored, totalLossBb, byGrade };
}

/** The solves a run needs, injected (the UI: the worker; tests: in-process). */
export interface HhSolvers {
  pushFold: (game: MultiGame, node: StudyNode) => Promise<StudyReport>;
  preflop: (game: PreflopGame, opener: number) => Promise<PreflopSolution>;
}

export interface HhResult {
  hand: ParsedHand;
  spot: HeroPreflopSpot;
  plan: HhPlan;
  result: HhScore | Uncovered;
}

/** Plans and scores one decision. A failed solve becomes a not-covered result with the error as its reason. */
export async function analyzeSpot(hand: ParsedHand, spot: HeroPreflopSpot, solvers: HhSolvers): Promise<HhResult> {
  const plan = planSpot(hand, spot);
  const done = (result: HhScore | Uncovered): HhResult => ({ hand, spot, plan, result });
  if (plan.model === null) return done(plan);
  try {
    if (plan.model === 'pushfold') return done(scorePushFold(plan, await solvers.pushFold(plan.game, plan.node)));
    const sol = await solvers.preflop(plan.game, plan.node.opener);
    return done(scorePreflop(plan, preflopReport(sol, plan.node, sol.equities)));
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return done({ model: null, reason: `Lỗi khi giải: ${e instanceof Error ? e.message : String(e)}` });
  }
}
