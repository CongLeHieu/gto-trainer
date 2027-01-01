// Hand-history analysis (ROADMAP phase 7, part 2): each hero preflop decision of a parsed hand (handHistory.ts
// heroPreflopSpots) is mapped to the nearest spot the app can solve, then scored by EV loss like a drill answer.
//  - push/fold (multiway Nash at the hand's real stacks and antes, chipEV): open shove / fold, call / fold vs one shove;
//  - preflop CFR+ (15–60bb, uniform stacks, grid settings): open raise / all-in / fold, facing one open raise or shove; blind vs blind
//    with the SB's limp (B-46): the SB first in, the BB behind an SB limp; one cold caller, and a squeeze over him (B-47).
// Everything else (other limped pots, two callers, 4-bets, deep stacks, 10-max) is reported as not covered, with
// the reason, instead of being guessed. chipEV, unless the player says the payouts and the players left (HhSetup, B-100): then every
// decision is solved live at the hand's own stacks with ICM and / or the bounties.
import { okNote, CALL_LOW_NOTE, SOFT_NOTE, JAM_DEALT_MAX, pfLosses, reached, realOptions, stableClass } from './drillPreflop';
import { bountyOpen, heroHunted, softBounty, withBounty } from './unevenStacks';
import { type HhSetup, isBountyHand, setupGame, setupModel } from './hhSetup';
import { gradeOf, pushFoldSkip, scoreDecision, softFold, type DrillGrade } from './drill';
import type { HeroPreflopSpot, ParsedHand } from './handHistory';
import { positionLabels } from './chips';
import { classOf } from './hands';
import { isoSize, preflopGameErrors, preflopSizes, PREFLOP_MAX_STACK, SEAT_MIN_STACK, tableDepth, type PfAction, type PreflopGame } from './preflop';
import { PF_GRID } from './preflopGrid';
import { actionLabel, besideSeat, callNode, isCallKind, isCallVsJam, limpNode, nodeDepth, nodeSolution, shortBehind, villainOf, PF_NODE_GROUPS, preflopReport, type PreflopChoice, type PreflopNode, type PreflopReport } from './preflopStudy';
import type { PreflopSolution } from './preflopService';
import { preflopIcmFullChain, preflopIcmGameErrors, preflopModelName, laterBountiesOnly } from './preflopIcm';
import { bountyPayoff, MAX_STACK_BB, type MultiGame } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';

/** The lines over the open that a hand can be in. */
type ReraiseKind = 'vs3bet' | 'vs3betJam' | 'vsSqueeze' | 'vsSqueezeJam' | 'callVsSqueeze' | 'callVsSqueezeJam' | 'coldJam';
export type HhSituation = 'rfi' | 'vsRaise' | 'vsJam' | 'vsLimp' | 'vsCall' | ReraiseKind;
/** Study's names, so that a hand can be looked up there. */
export const SITUATION_LABELS = { ...Object.fromEntries(PF_NODE_GROUPS.flatMap(([, list]) => list)), rfi: 'Chưa ai vào pot' } as Record<HhSituation, string>;

interface PlanBase { situation: HhSituation; cls: number; notes: string[]; /** The game solved, for the UI ("Preflop 20bb · 6-max · BB ante 1bb · open 2bb"). */ modelLabel: string }
export type PushFoldPlan = PlanBase & { model: 'pushfold'; game: MultiGame; node: StudyNode; action: 'play' | 'fold' };
export type PreflopPlan = PlanBase & { model: 'preflop'; game: PreflopGame; node: PreflopNode; action: PfAction; /** No shipped solution is near: solved at the hand's own stacks only. */ ownOnly?: true };
export type Uncovered = { model: null; reason: string };
export type HhPlan = PushFoldPlan | PreflopPlan | Uncovered;

/** A raise-to at least this share of the starting stack counts as all-in (the rest would be committed anyway). */
export const ALLIN_SHARE = 0.85;
/** Effective stacks the preflop grid serves (snapped to PF_GRID.stacks); outside, the decision is not covered. */
export const PF_EFF_MIN = 13;
export const PF_EFF_MAX = 70;
/** From here to PF_EFF_MIN a min-raise first in and the answer to an open raise are solved live at the hand's stacks (the limits of "Stack lệch"). */
export const OWN_EFF_MIN = 10;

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

/** The model's line of a 3-bet or squeeze the hero faces, or why there is none. */
function reraiseLine(s: HeroPreflopSpot, jam: boolean): { kind: ReraiseKind; caller?: number } | string {
  const h = s.heroIndex, callers = s.callers;
  if (callers.length > 1) return 'Có từ hai người call trở lên: chưa có mô hình';
  const c = callers[0];
  // The model's opener and caller still have chips behind: a short stack all-in for the open makes a side pot it does not know.
  const committed = (i: number) => i !== h && s.opener!.toBb >= ALLIN_SHARE * s.stacksBb[i];
  if (committed(s.opener!.index) || (c && committed(c.index))) return 'Đã có người all-in trước cú 3-bet: chưa có mô hình';
  if (c && c.raises === 2) return 'Đã có người call 3-bet trước bạn: chưa có mô hình';
  if (s.opener!.index === h) return c ? { kind: jam ? 'vsSqueezeJam' : 'vsSqueeze', caller: c.index } : { kind: jam ? 'vs3betJam' : 'vs3bet' };
  if (c?.index === h) return s.openerFolded ? { kind: jam ? 'callVsSqueezeJam' : 'callVsSqueeze', caller: h } : 'Bạn call open rồi gặp squeeze, người open chưa fold: chưa có mô hình';
  if (c) return 'Đã có open, call và squeeze trước bạn: chưa có mô hình';
  if (s.openerFolded || h === s.threeBet!.index) return 'Chưa có mô hình cho diễn biến này';
  return jam ? { kind: 'coldJam', caller: s.threeBet!.index } : 'Gặp open và 3-bet: mô hình chỉ có fold hoặc all-in, thiếu call và 4-bet nhỏ, nên không chấm';
}

/** What the hero faced, for every decision (scored or not). */
export function situationLabel(s: HeroPreflopSpot): string {
  if (s.raisesBefore === 2 && s.threeBet) {
    const line = reraiseLine(s, s.threeBet.allIn);
    const who = s.stacksBb.length <= 9 ? ` của ${positionLabels(s.stacksBb.length)[s.threeBet.index]}` : '';
    return `${typeof line === 'string' ? s.opener!.index === s.heroIndex ? 'Gặp 3-bet' : 'Gặp open và 3-bet' : SITUATION_LABELS[line.kind]} ${fmt(s.threeBet.toBb)}bb${who}`;
  }
  if (s.raisesBefore >= 2) return 'Gặp 4-bet trở lên';
  if (behindSbLimp(s)) return SITUATION_LABELS.vsLimp;
  if (s.limpsBefore > 0) return s.opener ? 'Limp rồi có raise' : 'Có người limp';
  if (s.callsBefore > 0) return s.callsBefore === 1 ? SITUATION_LABELS.vsCall : 'Open và nhiều người call';
  return !s.opener ? SITUATION_LABELS.rfi : s.opener.allIn ? SITUATION_LABELS.vsJam : SITUATION_LABELS.vsRaise;
}

/** What the hero did, for a row without a score: "fold", "call 5.5bb", "raise lên 6bb". */
export const actionText = (s: HeroPreflopSpot): string =>
  s.action === 'raise' ? (s.allIn ? `all-in ${fmt(s.toBb ?? s.stackBb)}bb` : `raise lên ${fmt(s.toBb ?? 0)}bb`) : s.action === 'call' ? `call ${fmt(s.toCallBb)}bb` : s.action;

/** 3-bets (bb to) this far from the model's one size are not scored. */
export const THREEBET_SNAP = 0.3;

const anteText = (a: { type: string; amount: number }) =>
  a.type === 'none' ? 'không ante' : a.type === 'bb' ? `BB ante ${fmt(a.amount)}bb` : `ante ${fmt(a.amount * 100)}% bb`;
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
  const reraise = s.raisesBefore === 2 ? s.threeBet : null;
  if (s.raisesBefore >= 2 && !reraise) return no('Gặp 4-bet trở lên: chưa chấm được');
  const vsLimp = behindSbLimp(s);
  if (s.limpsBefore > 0 && !vsLimp) return no('Pot đã có người limp: chỉ chấm BB gặp SB limp');
  if (!reraise && s.callsBefore > 1) return no('Đã có từ hai người call open trước bạn: chưa có mô hình');
  const caller = !reraise && s.callsBefore === 1 ? s.callers[0].index : undefined;
  if (s.action === 'check' && !vsLimp) return no('Check ở BB: không có quyết định preflop');
  // Dead blind / button: the hand's labels are not the model's seat order (no SB posted, …).
  const labels = positionLabels(n);
  if (labels[h] !== s.position || (n >= 3 && !hand.actions.some((a) => a.type === 'sb'))) {
    return no('Bàn có dead blind (không ai post SB): thứ tự vị trí khác mô hình, chưa chấm');
  }
  const cls = classOf(s.heroCards[0], s.heroCards[1]);
  const allIn = s.action === 'raise' && (s.allIn || (s.toBb ?? 0) >= ALLIN_SHARE * s.effStackBb);
  const o = !reraise && s.opener && { ...s.opener, allIn: s.opener.allIn || s.opener.toBb >= ALLIN_SHARE * Math.min(s.stacksBb[s.opener.index], s.stackBb) };
  if (caller !== undefined && (o as { allIn: boolean }).allIn) return no('Đã có người call cú open all-in trước bạn: chưa có mô hình');
  if (caller !== undefined && s.opener!.toBb >= ALLIN_SHARE * s.stacksBb[caller]) return no('Người call open đã all-in: chưa có mô hình');
  const situation: HhSituation = vsLimp ? 'vsLimp' : caller !== undefined ? 'vsCall' : !o ? 'rfi' : o.allIn ? 'vsJam' : 'vsRaise';
  const action0 = allIn ? 'allin' : s.action;
  const sbFirst = situation === 'rfi' && h === n - 2;
  if (!o && !reraise && s.action === 'call' && !sbFirst) return no('Limp: mô hình chỉ cho SB limp, các vị trí khác open raise / shove / fold');
  const bountyNote = isBountyHand(hand) ? [BOUNTY_NOTE] : [];
  const eff = reraise ? Math.min(s.stackBb, s.stacksBb[reraise.index]) : o ? Math.min(s.stackBb, s.stacksBb[o.index]) : vsLimp ? Math.min(s.stackBb, s.stacksBb[n - 2]) : s.effStackBb;

  // Push/fold: first in below PF_EFF_MIN (shove / fold), or call / fold vs one shove, at the real stacks and ante.
  if (!vsLimp && !reraise && (!o || o.allIn)) {
    const pfAction = s.action === 'fold' ? 'fold' : !o ? (allIn ? 'play' : null) : s.action === 'call' || allIn ? 'play' : null;
    const node: StudyNode = o ? { action: 'call', hero: h, opener: o.index } : { action: 'open', hero: h, opener: h };
    const stacks = s.stacksBb.map((x) => Math.min(MAX_STACK_BB, x));
    const anteBb = hand.ante / hand.bb;
    const wanted = o ? true : eff < PF_EFF_MIN;
    const minRaise = !pfAction && s.action === 'raise' && eff >= OWN_EFF_MIN && eff < PF_EFF_MIN;
    if (wanted && !minRaise && pushFoldSkip(stacks, node) === null && anteBb <= 2) {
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
  const ownOnly = eff < PF_EFF_MIN && eff >= OWN_EFF_MIN && caller === undefined && !reraise && !vsLimp && (o ? !o.allIn : action0 === 'raise');
  if (eff < PF_EFF_MIN && !ownOnly) {
    return no(o && !o.allIn
      ? `Gặp open raise ở ${fmt(eff)}bb hiệu dụng: chưa có mô hình (dưới ${OWN_EFF_MIN}bb chỉ chấm open shove và call shove)`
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
  const jam = !!reraise && (reraise.allIn || reraise.toBb >= ALLIN_SHARE * eff);
  const line = reraise && reraiseLine(s, jam);
  if (typeof line === 'string') return no(line);
  const tooDeep = (kind: 'vsJam' | ReraiseKind) => (stackBb > (JAM_DEALT_MAX[kind] ?? Infinity)
    ? no(`Gặp all-in ở ${fmt(eff)}bb: ngoài đời hiếm ai shove sâu như vậy, range của lời giải không đáng tin nên không chấm`) : null);
  const deepShove = o && o.allIn ? tooDeep('vsJam') : line ? tooDeep(line.kind) : null;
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
  const openBb = reraise ? sizeOf(s.opener!.toBb, s.opener!.index, s.opener!.index === h ? 'Bạn' : 'Đối thủ') : o ? (o.allIn ? PF_GRID.opens[0] : sizeOf(o.toBb, o.index, 'Đối thủ')) : action === 'raise' && !vsLimp ? sizeOf(s.toBb ?? 2, h, 'Bạn') : PF_GRID.opens[0];
  if (openBb === null) return no(`Cỡ open ${fmt(reraise ? s.opener!.toBb : o ? o.toBb : s.toBb ?? 0)}bb: lời giải chỉ có open ${n >= 3 && (s.opener ? s.opener.index : h) === n - 2 ? '3–3.5bb ở SB' : '2–2.5bb'}`);
  // Pots the SB opens: his strategy with the limp, the usual one at these antes.
  const k = (s.opener ? s.opener.index : h) + shift, hero = h + shift;
  const sbLimp = vsLimp || k === gn - 2;
  notes.push(...bountyNote);
  const game: PreflopGame = { n: gn, stackBb, ante, openBb, ...(sbLimp ? { sbLimp: true } : {}) };
  if (reraise && line) {
    const j = reraise.index + shift, c = line.caller === undefined ? undefined : line.caller + shift, sizes = preflopSizes(game, k);
    const what = line.kind === 'vs3bet' || line.kind === 'vs3betJam' || line.kind === 'coldJam' ? '3-bet' : 'squeeze';
    const size = what === '3-bet' ? sizes.threeBet[j] : sizes.squeeze[c!][j];
    if (!jam) {
      if (size === null) return no(`${what} nhỏ ở ${fmt(eff)}bb: lời giải chỉ có ${what} all-in`);
      if (Math.abs(reraise.toBb - size) > THREEBET_SNAP * size) return no(`${what} lên ${fmt(reraise.toBb)}bb: lời giải chỉ có cỡ ${fmt(size)}bb`);
      if (Math.abs(reraise.toBb - size) > 0.5) notes.push(`${what} ${fmt(reraise.toBb)}bb → lời giải ${what} ${fmt(size)}bb`);
    }
    // The hero's own 4-bet: 34bb is not the 4-bet the solution knows.
    const four = line.kind === 'vs3bet' && action === 'raise' ? sizes.fourBet[j] : null, to = s.toBb ?? 0;
    if (four !== null) {
      if (Math.abs(to - four) > THREEBET_SNAP * four) return no(`Bạn 4-bet lên ${fmt(to)}bb: lời giải chỉ có cỡ ${fmt(four)}bb nên không chấm. Cỡ thường gặp ở đây khoảng ${fmt(four)}bb`);
      if (Math.abs(to - four) > 0.5) notes.push(`Bạn 4-bet ${fmt(to)}bb → lời giải 4-bet ${fmt(four)}bb`);
    }
    const node: PreflopNode = line.kind === 'coldJam' ? callNode('coldJam', k, j, hero) : isCallKind(line.kind) ? callNode(line.kind, k, c!, j) : { kind: line.kind, hero, opener: k, responder: j };
    return {
      model: 'preflop', situation: line.kind, cls, notes, game, node, action: jam && action === 'allin' ? 'call' : action,
      modelLabel: `Preflop ${stackBb}bb · ${gn === 2 ? 'heads-up' : `${gn}-max`} · ${anteText(ante)} · open ${fmt(sbLimp && gn > 2 ? openBb + 1 : openBb)}bb, ${what} ${jam ? 'all-in' : `${fmt(size!)}bb`}`,
    };
  }
  const node: PreflopNode = vsLimp ? limpNode(gn, 'vsLimp') : caller !== undefined ? callNode('vsCall', k, caller + shift, hero) : o ? { kind: situation as 'vsRaise' | 'vsJam', hero, opener: k } : { kind: 'rfi', hero, opener: hero };
  // The hero's own 3-bet or squeeze: 4bb over a 2bb open is not the 3-bet the solution knows.
  if (action === 'raise' && o && !o.allIn) {
    const sizes = preflopSizes(game, k), size = caller !== undefined ? sizes.squeeze[caller + shift][hero] : sizes.threeBet[hero], what = caller !== undefined ? 'squeeze' : '3-bet', to = s.toBb ?? 0;
    if (size !== null) {
      if (Math.abs(to - size) > THREEBET_SNAP * size) return no(`Bạn ${what} lên ${fmt(to)}bb: lời giải chỉ có cỡ ${fmt(size)}bb nên không chấm. Cỡ thường gặp ở đây khoảng ${fmt(size)}bb`);
      if (Math.abs(to - size) > 0.5) notes.push(`Bạn ${what} ${fmt(to)}bb → lời giải ${what} ${fmt(size)}bb`);
    }
  }
  const modelLabel = `Preflop ${stackBb}bb · ${gn === 2 ? 'heads-up' : `${gn}-max`} · ${anteText(ante)}${(o && !o.allIn) || (action === 'raise' && !vsLimp) ? ` · open ${fmt(sbLimp && gn > 2 ? openBb + 1 : openBb)}bb` : ''}${sbLimp ? ' · SB có limp' : ''}`;
  return { model: 'preflop', situation, cls, notes, game, node, action, modelLabel, ...(ownOnly ? { ownOnly: true as const } : {}) };
}

export interface HhScore {
  lossBb: number;
  /** How often the solver takes the hero's action with this hand. */
  freqChosen: number;
  grade: DrillGrade;
  /** Preflop solution: every action with this hand, how often it is played and its EV against folding (checking). */
  options?: { label: string; freq: number; ev: number }[];
  chosen: string;
  best: string;
  /** The best action itself (`best` may name two). */
  bestAction: PfAction;
  notes: string[];
  /** The loss is in bb-equivalents of an ICM answer. */
  icm?: true;
  /** Scored with the bounties, in chips. */
  bounty?: true;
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
    chosen: sc.action === 'play' ? play : 'Fold', best: sc.best === 'play' ? play : 'Fold', bestAction: sc.best === 'fold' ? 'fold' : plan.node.action === 'open' ? 'allin' : 'call',
  };
}

/** Scores a preflop plan from the preflop report of its node, or why it cannot be (an action the model lacks). */
export function scorePreflop(plan: PreflopPlan, r: PreflopReport): HhScore | Uncovered {
  const kind = plan.node.kind;
  const a = r.actions.indexOf(plan.action);
  if (a < 0) {
    return { model: null, reason: kind === 'vsCall' && plan.action === 'call' ? 'Mô hình chỉ cho BB call sau người đã call (các vị trí khác squeeze hoặc fold)' : `Lời giải không có ${plan.action === 'raise' && (kind === 'vsSqueeze' || kind === 'callVsSqueeze') ? '4-bet nhỏ' : `${actionLabel(kind, plan.action)}${plan.action === 'raise' && r.actions.includes('allin') ? ' nhỏ' : ''}`} ở đây` };
  }
  const c = plan.cls;
  const b = r.best[c];
  // No solution to compare with (critic P-2, P-6): a hand the model never brings here, or an opponent's range that hardly exists.
  // Facing an all-in the hand is only a price against his range: it has its EV also where the solution would have played it another way before (realism 5, P-3).
  const away = !reached(r, c), priced = away && isCallVsJam(kind);
  if (away && !priced) return { model: null, reason: 'Ở stack này lời giải chơi tay này theo hướng khác từ trước (ví dụ all-in thay vì call), nên không có số liệu để chấm' };
  if (r.rare || r.narrow) return { model: null, reason: 'Đối thủ hầu như không chơi kiểu này theo lời giải, nên không chấm được' };
  if (!priced && !stableClass(r, c)) return { model: null, reason: 'Lời giải cho tay này chưa ổn định, nên không chấm' };
  if (!realOptions(r.labels.length, plan.node)) return { model: null, reason: 'Bàn thật ở đây còn call được, mô hình thì không, nên không chấm' };
  const { loss, low, ok, soft } = pfLosses(r, c);
  const lossBb = loss[a];
  const freqChosen = priced ? 0 : r.freq[a][c];
  const notes = [...plan.notes];
  if (priced) notes.push('Lời giải thường không tới đây với tay này, nên chỉ so giá call với range all-in của đối thủ');
  if (low === a) notes.push(CALL_LOW_NOTE);
  if (soft.includes(a)) notes.push(SOFT_NOTE);
  const doubt = ok.includes(a);
  if (doubt) notes.push(okNote(r.evVsFold[b][c] - r.evVsFold[a][c]));
  const options = r.actions.map((x, i) => ({ label: actionLabel(kind, x, r.sizes[i]), freq: priced ? NaN : r.freq[i][c], ev: r.evVsFold[i][c] }));
  return { options, lossBb, freqChosen, grade: doubt ? 'correct' : gradeOf(lossBb, freqChosen), chosen: actionLabel(kind, plan.action), best: doubt ? `${actionLabel(kind, plan.action)} hoặc ${actionLabel(kind, r.actions[b])}` : actionLabel(kind, r.actions[b]), bestAction: r.actions[b], notes };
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
  preflop: (game: PreflopGame, opener: number, icm?: MultiGame) => Promise<PreflopSolution>;
}

export interface HhResult {
  hand: ParsedHand;
  spot: HeroPreflopSpot;
  plan: HhPlan;
  result: HhScore | Uncovered;
}

/** Stacks this close (share) to the solved uniform stack change nothing worth another solve. */
const EVEN_STACKS = 0.15;

/**
 * The plan at the hand's own stacks (B-48), or null when they are about even, every stack that still matters (from the opener on)
 * near the solved one (`always`: also then). A seat with less than the solver's shortest stack counts as that: closer than leaving the uniform answer. Solved live (seconds), so only for a decision the uniform solution calls an error.
 */
export function ownStacksPlan(plan: PreflopPlan, s: HeroPreflopSpot, always = false): PreflopPlan | null {
  const { game, node } = plan, n = s.stacksBb.length, shift = game.n - n, stacks = s.stacksBb.map((x) => Math.max(SEAT_MIN_STACK, Math.min(PREFLOP_MAX_STACK, x)));
  if (!always && !stacks.slice(node.opener - shift).some((x) => Math.abs(x - game.stackBb) > EVEN_STACKS * game.stackBb)) return null;
  const own: PreflopGame = { ...game, n, stackBb: tableDepth(stacks), stacks };
  if (preflopGameErrors(own).length) return null;
  const seat = (p: number) => p - shift;
  return {
    ...plan, game: own,
    node: { ...node, hero: seat(node.hero), opener: seat(node.opener), ...(node.responder === undefined ? {} : { responder: seat(node.responder) }), ...(node.caller === undefined ? {} : { caller: seat(node.caller) }) },
    notes: plan.notes.filter((x) => !/mọi stack bằng nhau/.test(x) && !/dùng lời giải 6-max/.test(x)),
    modelLabel: plan.modelLabel.replace(/^Preflop \S+bb · [^·]+/, `Preflop · stack thật · ${n === 2 ? 'heads-up' : `${n} người`} `),
  };
}

/** In a bounty event playing on where chips alone say fold may be right for the bounty of somebody the hero covers: not called an error. */
function bountyChase(hand: ParsedHand, s: HeroPreflopSpot, r: HhScore | Uncovered): HhScore | Uncovered {
  if (!('grade' in r) || !isBountyHand(hand) || r.grade === 'best' || r.grade === 'correct' || r.best !== 'Fold' || r.chosen === 'Fold') return r;
  const covers = s.stacksBb.some((x, i) => i !== s.heroIndex && x <= s.stackBb && (i > s.heroIndex || i === s.opener?.index || i === s.threeBet?.index || s.callers.some((c) => c.index === i)));
  return covers ? { model: null, reason: 'Giải bounty: theo chip thì nên fold, nhưng bạn có thể ăn bounty của người ít chip hơn nên không chấm' } : r;
}

/**
 * Push/fold knows one caller and nobody behind him: with a much shorter stack in between, or a call of a tiny shove with players still to
 * act, its answer is an artefact (72o "wins" by shoving into a 2bb blind that always calls).
 */
const TINY_SHOVE_BB = 4;
function pushFoldBlind(plan: PushFoldPlan): boolean {
  const { stacks } = plan.game, { hero, action, opener } = plan.node, n = stacks.length;
  if (action === 'call') return hero < n - 1 && stacks[opener] <= TINY_SHOVE_BB;
  return stacks.some((x, p) => p > hero && p < n - 1 && x <= stacks[hero] / 3 && stacks.slice(p + 1).some((y) => y > x));
}

const SHORT_BETWEEN: Uncovered = { model: null, reason: 'Có stack rất ngắn xen giữa: mô hình push/fold không cho người ngồi sau hành động tiếp nên không chấm' };
const NO_NODE: Uncovered = { model: null, reason: 'Với stack thật của bàn này, lời giải không có tình huống đó nên không chấm' };

/**
 * A fold that is right by more than this (bb) in chips is right with ICM and with a bounty to win too (bounties: the limits measured for the
 * exercise "Stack lệch"). From the early seats most hands are such folds, and a solve there takes 5 to 15 seconds.
 */
const SURE_FOLD = { rfi: 0.15, later: 0.3 }, SURE_FOLD_BOUNTY = { rfi: 0.25, later: 0.6 };
function sureFold(r: HhScore | Uncovered, kind: PreflopNode['kind'], bounty: boolean): boolean {
  if (!('options' in r) || !r.options || r.chosen !== 'Fold' || r.lossBb > 0) return false;
  const need = (bounty ? SURE_FOLD_BOUNTY : SURE_FOLD)[kind === 'rfi' ? 'rfi' : 'later'], others = r.options.filter((o) => o.label !== 'Fold');
  return others.length > 0 && others.every((o) => o.ev < -need);
}

/** Scores a covered decision with the payouts and bounties of the setup, at the hand's own stacks. */
async function analyzeWith(u: HhSetup, model: { icm: boolean; bounty: boolean }, hand: ParsedHand, spot: HeroPreflopSpot, first: PushFoldPlan | PreflopPlan, solvers: HhSolvers): Promise<{ plan: HhPlan; result: HhScore | Uncovered }> {
  const name = preflopModelName(model), left = model.icm ? `, còn ${u.playersLeft} người` : '';
  const plan = { ...first, modelLabel: `${first.modelLabel} · ${name}${left}`, notes: first.notes.filter((x) => x !== BOUNTY_NOTE) };
  const unit = (r: HhScore | Uncovered): HhScore | Uncovered => ('grade' in r ? { ...r, ...(model.icm ? { icm: true as const } : { bounty: true as const }) } : r);
  if (plan.model === 'pushfold') {
    if (pushFoldBlind(plan)) return { plan, result: SHORT_BETWEEN };
    const pay = setupGame(u, hand, plan.game.stacks, model);
    if ('reason' in pay) return { plan, result: { model: null, reason: pay.reason } };
    const game = { ...pay.game, ante: plan.game.ante };
    return { plan: { ...plan, game }, result: unit(scorePushFold(plan, await solvers.pushFold(game, plan.node))) };
  }
  const grid = first as PreflopPlan;
  if (!grid.ownOnly && grid.action === 'fold' && !preflopIcmFullChain(grid.game.n, grid.node.opener)) { // the shipped chip solution says at once which folds are beyond doubt
    const chips = await solvers.preflop(grid.game, grid.node.opener), quick = scorePreflop(grid, preflopReport(chips, grid.node, chips.equities));
    if ('grade' in quick && sureFold(quick, grid.node.kind, model.bounty)) return { plan: first, result: { ...quick, notes: [...quick.notes.filter((x) => x !== BOUNTY_NOTE), `Fold này rõ ràng nên chỉ so theo chip, không giải lại với ${name}`] } };
  }
  const own = ownStacksPlan(plan, spot, true);
  if (!own) return { plan, result: NO_NODE };
  if (own.action === 'allin' && shortBehind(own.game.stacks!, own.node, nodeDepth(own.game, own.node))) return { plan: own, result: { model: null, reason: 'Sau bạn có stack rất ngắn: mô hình coi all-in sâu ngang với raise nhỏ nên không chấm' } };
  const pay = setupGame(u, hand, own.game.stacks!, model);
  if ('reason' in pay) return { plan: own, result: { model: null, reason: pay.reason } };
  const { bounty } = pay.game, icm: MultiGame = { ...laterBountiesOnly(pay.game), ante: own.game.ante };
  if (model.icm && preflopIcmGameErrors(own.game, icm).length) return { plan: own, result: NO_NODE };
  const sol = await solvers.preflop(own.game, own.node.opener, model.icm ? icm : undefined);
  if (!nodeSolution(sol, own.node) || besideSeat(sol, own.node) !== null) return { plan: own, result: NO_NODE };
  const r = preflopReport(sol, own.node, sol.equities);
  if (!bounty) return { plan: own, result: unit(scorePreflop(own, r)) };
  // As the exercise "Stack lệch" (unevenStacks.ts): the bounty is added where a call wins it with the pot; elsewhere it makes the grade milder.
  const { stacks } = own.game, { hero } = own.node, covers = (p: number) => stacks![hero] >= stacks![p], unitBb = bountyPayoff({ bounty }, 1) / (sol.icm?.chipValue ?? 1);
  const paid = withBounty(r, covers, bounty.units[villainOf(own.node)] * unitBb), sc = scorePreflop(own, paid);
  if (!('grade' in sc)) return { plan: own, result: sc };
  const open = bountyOpen(paid, covers), chosen = paid.actions.indexOf(own.action);
  const soft = softBounty(
    { chosen, best: paid.best[own.cls], ev: [], freq: [], lossBb: sc.lossBb, losses: paid.actions.map(() => 0), stakeBb: 0, grade: sc.grade }, paid, own.cls,
    { open, hunted: heroHunted(paid, (p) => stacks![p] >= stacks![hero]), icm: model.icm, chip: paid === r ? null : r },
  );
  const notes = [...sc.notes, ...(paid !== r ? [`Đã cộng bounty của người shove (khoảng ${fmt(bounty.units[villainOf(own.node)] * unitBb)}bb nếu thắng)`] : open ? ['Pot còn đánh tiếp: bounty chưa được cộng, ngoài đời chơi rộng hơn một chút'] : []), ...(soft.bounty ? ['Chấm nhẹ đi vì phần bounty chưa chắc chắn'] : [])];
  return { plan: own, result: unit({ ...sc, lossBb: soft.lossBb, grade: soft.grade, notes }) };
}

/** Plans and scores one decision; `setup`: with the payouts and bounties the player gave. A failed solve becomes a not-covered result with the error as its reason. */
export async function analyzeSpot(hand: ParsedHand, spot: HeroPreflopSpot, solvers: HhSolvers, setup?: HhSetup): Promise<HhResult> {
  const plan = planSpot(hand, spot);
  const done = (result: HhScore | Uncovered, by: HhPlan = plan): HhResult => ({ hand, spot, plan: by, result: bountyChase(hand, spot, result) });
  if (plan.model === null) return done(plan);
  const model = setup ? setupModel(setup, hand) : null;
  try {
    if (setup && model) return { hand, spot, ...(await analyzeWith(setup, model, hand, spot, plan, solvers)) };
    if (plan.model === 'pushfold' && pushFoldBlind(plan)) return done(SHORT_BETWEEN);
    if (plan.model === 'pushfold') return done(scorePushFold(plan, await solvers.pushFold(plan.game, plan.node)));
    if (plan.ownOnly) {
      const own = ownStacksPlan(plan, spot, true), sol = own && await solvers.preflop(own.game, own.node.opener);
      if (!own || !sol || !nodeSolution(sol, own.node) || besideSeat(sol, own.node) !== null) return done(NO_NODE);
      return done(scorePreflop(own, preflopReport(sol, own.node, sol.equities)), own);
    }
    const sol = await solvers.preflop(plan.game, plan.node.opener);
    const first = scorePreflop(plan, preflopReport(sol, plan.node, sol.equities));
    // An error only counts at the stacks the hand was really played with.
    const own = 'grade' in first && first.grade !== 'best' && first.grade !== 'correct' ? ownStacksPlan(plan, spot) : null;
    // A deep all-in stays the error it is at equal stacks: with a short stack behind the model finds it as good as a raise.
    if (!own || ('chosen' in first && first.chosen.startsWith('All-in') && shortBehind(own.game.stacks, own.node, nodeDepth(own.game, own.node)))) return done(first);
    const real = await solvers.preflop(own.game, own.node.opener);
    // In the solution a very short seat is all-in beside the two; in the hand he folded.
    if (!nodeSolution(real, own.node) || besideSeat(real, own.node) !== null) return done(NO_NODE, own);
    return done(scorePreflop(own, preflopReport(real, own.node, real.equities)), own);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return done({ model: null, reason: `Lỗi khi giải: ${e instanceof Error ? e.message : String(e)}` });
  }
}
