// Hand-history analysis (ROADMAP phase 7, part 2): each hero preflop decision of a parsed hand (handHistory.ts
// heroPreflopSpots) is mapped to the nearest spot the app can solve, then scored by EV loss like a drill answer.
//  - push/fold (multiway Nash at the hand's real stacks and antes, chipEV): open shove / fold, call / fold vs one shove;
//  - preflop CFR+ (15–60bb, uniform stacks, grid settings): open raise / all-in / fold, facing one open raise or shove; blind vs blind
//    with the SB's limp (B-46): the SB first in, the BB behind an SB limp.
// Everything else (other limped pots, cold callers, 3-bets by another seat than the BB, 4-bets, deep stacks, 10-max) is reported as not covered, with
// the reason, instead of being guessed. chipEV only: the history carries no payout table, so no ICM.
import { BLUR_NOTE, CALL_LOW_NOTE, JAM_DEALT_MAX, pfLosses, reached, stableClass } from './drillPreflop';
import { gradeOf, pushFoldSkip, scoreDecision, softFold, type DrillGrade } from './drill';
import type { HeroPreflopSpot, ParsedHand } from './handHistory';
import { positionLabels } from './chips';
import { classOf } from './hands';
import { isoSize, preflopSizes, type PfAction, type PreflopGame } from './preflop';
import { PF_GRID } from './preflopGrid';
import { actionLabel, limpNode, preflopReport, type PreflopNode, type PreflopReport } from './preflopStudy';
import type { PreflopSolution } from './preflopService';
import { MAX_STACK_BB, type MultiGame } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';

export type HhSituation = 'rfi' | 'vsRaise' | 'vsJam' | 'vsLimp' | 'vs3bet' | 'vs3betJam';
export const SITUATION_LABELS: Record<HhSituation, string> = { rfi: 'Chưa ai vào pot', vsRaise: 'Gặp open raise', vsJam: 'Gặp open shove', vsLimp: 'Gặp SB limp', vs3bet: 'Gặp 3-bet', vs3betJam: 'Gặp 3-bet all-in' };

interface PlanBase { situation: HhSituation; cls: number; notes: string[]; /** The game solved, for the UI ("Preflop 20bb · 6-max · BB ante 1bb · open 2bb"). */ modelLabel: string }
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

/** The hero is the BB behind a limp of the SB alone (heads-up: the button). */
const behindSbLimp = (s: HeroPreflopSpot): boolean => {
  const n = s.stacksBb.length;
  return s.raisesBefore === 0 && s.limpsBefore === 1 && s.limper === n - 2 && s.heroIndex === n - 1;
};

/** What the hero faced, for every decision (scored or not). */
export function situationLabel(s: HeroPreflopSpot): string {
  if (s.raisesBefore === 2 && s.threeBet) {
    const who = s.stacksBb.length <= 9 ? ` của ${positionLabels(s.stacksBb.length)[s.threeBet.index]}` : '';
    return `${SITUATION_LABELS[s.threeBet.allIn ? 'vs3betJam' : 'vs3bet']} ${fmt(s.threeBet.toBb)}bb${who}`;
  }
  if (s.raisesBefore >= 2) return 'Gặp 4-bet trở lên';
  if (behindSbLimp(s)) return SITUATION_LABELS.vsLimp;
  if (s.limpsBefore > 0) return s.opener ? 'Limp rồi có raise' : 'Có người limp';
  if (s.callsBefore > 0) return 'Open và có người call';
  return !s.opener ? SITUATION_LABELS.rfi : s.opener.allIn ? SITUATION_LABELS.vsJam : SITUATION_LABELS.vsRaise;
}

/** What the hero did, for a row without a score: "fold", "call 5.5bb", "raise lên 6bb". */
export const actionText = (s: HeroPreflopSpot): string =>
  s.action === 'raise' ? (s.allIn ? `all-in ${fmt(s.toBb ?? s.stackBb)}bb` : `raise lên ${fmt(s.toBb ?? 0)}bb`) : s.action === 'call' ? `call ${fmt(s.toCallBb)}bb` : s.action;

/** 3-bets (bb to) this far from the model's one size are not scored. */
export const THREEBET_SNAP = 0.3;

const anteText = (a: { type: string; amount: number }) =>
  a.type === 'none' ? 'không ante' : a.type === 'bb' ? `BB ante ${fmt(a.amount)}bb` : `ante ${fmt(a.amount * 100)}% bb`;
/** Bounty event (PKO / KO): the buy-in has a bounty part or a seat shows one. */
const isBountyHand = (hand: ParsedHand) => (hand.buyIn?.bounty ?? 0) > 0 || hand.seats.some((x) => x.bounty !== null);
export const BOUNTY_NOTE = 'Giải bounty: chấm theo chipEV, chưa tính giá trị bounty (thực tế nên call / shove rộng hơn)';
/** Off-grid opens further than this (bb) from the nearest grid size are not scored. */
export const OPEN_SNAP_MAX = 0.4;
/** Raises over an SB limp (bb to) scored with the model's one size (3bb, heads-up 3.5bb), up to a third of the stack. */
export const ISO_RANGE = { min: 2.5, max: 4, maxHu: 4.5 };

/**
 * The plan for one hero decision: which model scores it, at which node, and the hero's action in that model — or why
 * it is not covered. The model depends on the spot, not on the hero's action: first in, the preflop grid from
 * PF_EFF_MIN (it has the min-raise), push/fold below; facing a shove, push/fold at the real stacks when it covers the
 * shover's depth, else the grid.
 */
export function planSpot(hand: ParsedHand, s: HeroPreflopSpot): HhPlan {
  const no = (reason: string): Uncovered => ({ model: null, reason });
  const n = s.stacksBb.length;
  const h = s.heroIndex;
  if (n < 2 || n > 9) return no(`Bàn ${n} người: mô hình có từ 2 đến 9 người`);
  // Our open 3-bet by the BB, everyone else folded: the one 3-bet the model knows. Elsewhere its 3-bet ranges are too wide.
  const reraise = s.raisesBefore === 2 && s.opener?.index === h ? s.threeBet : null;
  if (s.raisesBefore >= 2 && !reraise) return no(s.raisesBefore > 2 ? 'Gặp 4-bet trở lên: chưa chấm được' : 'Có người open và người khác 3-bet trước bạn: chưa có mô hình');
  if (reraise && (reraise.index !== n - 1 || s.limpsBefore || s.callsBefore)) return no('Gặp 3-bet: hiện chỉ chấm được khi người 3-bet là BB và không ai khác vào pot (mô hình chưa có call open ở các vị trí khác)');
  const vsLimp = behindSbLimp(s);
  if (s.limpsBefore > 0 && !vsLimp) return no('Pot đã có người limp: chỉ chấm BB gặp SB limp');
  if (s.callsBefore > 0) return no('Đã có người call open trước bạn: pot nhiều người, chưa có mô hình');
  if (s.action === 'check' && !vsLimp) return no('Check ở BB: không có quyết định preflop');
  // Dead blind / button: the hand's labels are not the model's seat order (no SB posted, …).
  const labels = positionLabels(n);
  if (labels[h] !== s.position || (n >= 3 && !hand.actions.some((a) => a.type === 'sb'))) {
    return no('Bàn có dead blind (không ai post SB): thứ tự vị trí khác mô hình, chưa chấm');
  }
  const cls = classOf(s.heroCards[0], s.heroCards[1]);
  const allIn = s.action === 'raise' && (s.allIn || (s.toBb ?? 0) >= ALLIN_SHARE * s.effStackBb);
  const o = !reraise && s.opener && { ...s.opener, allIn: s.opener.allIn || s.opener.toBb >= ALLIN_SHARE * Math.min(s.stacksBb[s.opener.index], s.stackBb) };
  const situation: HhSituation = vsLimp ? 'vsLimp' : !o ? 'rfi' : o.allIn ? 'vsJam' : 'vsRaise';
  const sbFirst = situation === 'rfi' && h === n - 2;
  if (!o && !reraise && s.action === 'call' && !sbFirst) return no('Limp: mô hình chỉ cho SB limp, các vị trí khác open raise / shove / fold');
  const bountyNote = isBountyHand(hand) ? [BOUNTY_NOTE] : [];
  const eff = reraise ? Math.min(s.stackBb, s.stacksBb[n - 1]) : o ? Math.min(s.stackBb, s.stacksBb[o.index]) : vsLimp ? Math.min(s.stackBb, s.stacksBb[n - 2]) : s.effStackBb;

  // Push/fold: first in below PF_EFF_MIN (shove / fold), or call / fold vs one shove, at the real stacks and ante.
  if (!vsLimp && !reraise && (!o || o.allIn)) {
    const pfAction = s.action === 'fold' ? 'fold' : !o ? (allIn ? 'play' : null) : s.action === 'call' || allIn ? 'play' : null;
    const node: StudyNode = o ? { action: 'call', hero: h, opener: o.index } : { action: 'open', hero: h, opener: h };
    const stacks = s.stacksBb.map((x) => Math.min(MAX_STACK_BB, x));
    const anteBb = hand.ante / hand.bb;
    const wanted = o ? true : eff < PF_EFF_MIN;
    if (wanted && pushFoldSkip(stacks, node) === null && anteBb <= 2) {
      if (!pfAction) return no(`${s.action === 'call' ? 'Limp' : 'Min-raise'} ở ${fmt(eff)}bb hiệu dụng: mô hình push/fold chỉ có shove hoặc fold`);
      const ante: MultiGame['ante'] = !(anteBb > 0) ? { type: 'none', amount: 0 } : { type: hand.bbAnte ? 'bb' : 'classic', amount: anteBb };
      return {
        model: 'pushfold', situation, cls, notes: sbFirst ? [...bountyNote, 'Push/fold: chưa tính phương án limp của SB'] : bountyNote, game: { stacks, ante, mode: 'chipEV' }, node, action: pfAction,
        modelLabel: `Push/fold · stack thật · ${anteText(ante)}`,
      };
    }
  }

  // Preflop CFR+: uniform stacks at the nearest grid stack, grid antes and open sizes.
  const notes: string[] = [];
  if (eff < PF_EFF_MIN) {
    return no(o && !o.allIn
      ? `Gặp open raise ở ${fmt(eff)}bb hiệu dụng: chưa có mô hình (push/fold chỉ có open shove và call shove)`
      : `Stack hiệu dụng ${fmt(eff)}bb ở vị trí này: chưa có mô hình`);
  }
  if (eff > PF_EFF_MAX) return no(`Stack hiệu dụng ${fmt(eff)}bb: sâu hơn ${PF_EFF_MAX}bb chưa có lời giải`);
  const stackBb = nearest(PF_GRID.stacks, eff);
  notes.push(Math.abs(stackBb - eff) >= 0.5 ? `Stack hiệu dụng ${fmt(eff)}bb → lời giải ${stackBb}bb, mọi stack bằng nhau` : 'Lời giải coi mọi stack bằng nhau');
  // 3–5 handed: the 6-max game with the early seats folded (exact for BB / no ante: the opener's sub-game depends only on the seats behind).
  const gn = n >= 3 && n < 6 ? 6 : n;
  const ante = gridAnte(hand, notes);
  if (gn !== n) {
    notes.push(`Bàn ${n} người: dùng lời giải 6-max, coi các ghế đầu đã fold${ante.type === 'classic' ? ' (pot có 6 ante thay vì ' + n + ')' : ''}`);
  }
  const tooDeep = (kind: 'vsJam' | 'vs3betJam') => (stackBb > JAM_DEALT_MAX[kind]!
    ? no(`Gặp all-in ở ${fmt(eff)}bb: ngoài đời hiếm ai shove sâu như vậy, range của lời giải không đáng tin nên không chấm`) : null);
  const deepShove = o && o.allIn ? tooDeep('vsJam') : reraise && (reraise.allIn || reraise.toBb >= ALLIN_SHARE * eff) ? tooDeep('vs3betJam') : null;
  if (deepShove) return deepShove;
  const shift = gn - n;
  // The model's SB open is openBb + 1 (3+ handed): snap the SB's raise-to minus 1.
  const sizeOf = (toBb: number, index: number, who: string): number | null => {
    const sb = n >= 3 && index === n - 2;
    const base = sb ? toBb - 1 : toBb;
    const g = nearest(PF_GRID.opens, base);
    if (Math.abs(g - base) > OPEN_SNAP_MAX) return null;
    if (Math.abs(g - base) > 0.15) notes.push(`${who} open ${fmt(toBb)}bb → lời giải open ${fmt(sb ? g + 1 : g)}bb`);
    return g;
  };
  const action: PfAction = s.action === 'fold' ? 'fold' : allIn ? 'allin' : s.action === 'call' || s.action === 'check' ? 'call' : 'raise';
  if (vsLimp && action === 'raise') {
    const to = s.toBb ?? 0, size = isoSize(n);
    if (to < ISO_RANGE.min || to > Math.min(n === 2 ? ISO_RANGE.maxHu : ISO_RANGE.max, eff / 3 + 0.25)) return no(`Raise ${fmt(to)}bb sau limp: lời giải chỉ có cỡ ${fmt(size)}bb`);
    if (Math.abs(to - size) > 0.25) notes.push(`Bạn raise ${fmt(to)}bb → lời giải raise ${fmt(size)}bb`);
  }
  const openBb = reraise ? sizeOf(s.opener!.toBb, h, 'Bạn') : o ? (o.allIn ? PF_GRID.opens[0] : sizeOf(o.toBb, o.index, 'Đối thủ')) : action === 'raise' && !vsLimp ? sizeOf(s.toBb ?? 2, h, 'Bạn') : PF_GRID.opens[0];
  if (openBb === null) return no(`Cỡ open ${fmt(reraise ? s.opener!.toBb : o ? o.toBb : s.toBb ?? 0)}bb: lời giải chỉ có open ${n >= 3 && (o ? o.index : h) === n - 2 ? '3–3.5bb ở SB' : '2–2.5bb'}`);
  // Pots the SB opens: his strategy with the limp, the usual one at these antes.
  const sbLimp = vsLimp || (o ? o.index : h) === n - 2;
  notes.push(...bountyNote);
  if (reraise) {
    const seat = h + shift, jam = reraise.allIn || reraise.toBb >= ALLIN_SHARE * eff;
    const game: PreflopGame = { n: gn, stackBb, ante, openBb, ...(sbLimp ? { sbLimp: true } : {}) };
    const size = preflopSizes(game, seat).threeBet[gn - 1];
    if (!jam) {
      if (size === null) return no(`3-bet nhỏ ở ${fmt(eff)}bb: lời giải chỉ có 3-bet all-in`);
      if (Math.abs(reraise.toBb - size) > THREEBET_SNAP * size) return no(`3-bet lên ${fmt(reraise.toBb)}bb: lời giải chỉ có cỡ ${fmt(size)}bb`);
      if (Math.abs(reraise.toBb - size) > 0.5) notes.push(`3-bet ${fmt(reraise.toBb)}bb → lời giải 3-bet ${fmt(size)}bb`);
    }
    const kind = jam ? 'vs3betJam' : 'vs3bet';
    return {
      model: 'preflop', situation: kind, cls, notes, game, node: { kind, hero: seat, opener: seat, responder: gn - 1 }, action: jam && action === 'allin' ? 'call' : action,
      modelLabel: `Preflop ${stackBb}bb · ${gn === 2 ? 'heads-up' : `${gn}-max`} · ${anteText(ante)} · open ${fmt(sbLimp && gn > 2 ? openBb + 1 : openBb)}bb, 3-bet ${jam ? 'all-in' : `${fmt(size!)}bb`}`,
    };
  }
  const node: PreflopNode = vsLimp ? limpNode(gn, 'vsLimp') : o ? { kind: situation as 'vsRaise' | 'vsJam', hero: h + shift, opener: o.index + shift } : { kind: 'rfi', hero: h + shift, opener: h + shift };
  const modelLabel = `Preflop ${stackBb}bb · ${gn === 2 ? 'heads-up' : `${gn}-max`} · ${anteText(ante)}${(o && !o.allIn) || (action === 'raise' && !vsLimp) ? ` · open ${fmt(sbLimp && gn > 2 ? openBb + 1 : openBb)}bb` : ''}${sbLimp ? ' · SB có limp' : ''}`;
  return { model: 'preflop', situation, cls, notes, game: { n: gn, stackBb, ante, openBb, ...(sbLimp ? { sbLimp: true } : {}) }, node, action, modelLabel };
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
  const sc = softFold(scoreDecision(r, plan.cls, plan.action), r);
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
  // No solution to compare with (critic P-2, P-6): a hand the model never brings here, or an opponent's range that hardly exists.
  if (!reached(r, c)) return { model: null, reason: 'Lời giải không vào tình huống này với tay bài đó, nên không có số liệu để chấm' };
  if (r.rare || r.narrow) return { model: null, reason: 'Đối thủ hầu như không chơi kiểu này theo lời giải, nên không chấm được' };
  if (!stableClass(r, c)) return { model: null, reason: 'Lời giải cho tay này chưa ổn định, nên không chấm' };
  const { loss, low, ok } = pfLosses(r, c);
  const lossBb = loss[a];
  const freqChosen = r.freq[a][c];
  const notes = [...plan.notes];
  if (low === a) notes.push(CALL_LOW_NOTE);
  const doubt = ok.includes(a);
  if (doubt) notes.push(BLUR_NOTE);
  return { lossBb, freqChosen, grade: doubt ? 'correct' : gradeOf(lossBb, freqChosen), chosen: actionLabel(kind, plan.action), best: doubt ? `${actionLabel(kind, plan.action)} hoặc ${actionLabel(kind, r.actions[b])}` : actionLabel(kind, r.actions[b]), notes };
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
