// The five hands a new visitor plays before anything else (RD-3). Each one goes against the first thought, and none is close: the
// numbers come from the push/fold solver on the app's default tournament and are shipped here, so the first hand needs no solve.
// tests/rd3-welcome.test.ts solves them again and fails when they drift.
import { parseCard } from './cards';
import { positionLabels } from './chips';
import { DrillAction, DrillGrade, gradeOf, pushFoldPrice } from './drill';
import type { StudyNode } from './study';

export interface WelcomeHand {
  node: StudyNode;
  /** Before blinds and antes, action order (UTG first). BB ante 1bb. */
  stacks: number[];
  left: number;
  hand: string;
  /** The hero's cards (cards.ts: rank * 4 + suit). */
  cards: [number, number];
  /** EV of all-in / call minus fold, bb at the hero's own chip value. */
  diff: number;
  freq: number;
  /** Equity when called (open) or against the shove (call). */
  equity: number;
  /** Open: how often somebody calls. */
  called?: number;
  /** Call: equity the call needs, prize money counted (ICM), nobody behind counted. */
  need?: number;
}

/** The tournament of the hands: the app's defaults. */
export const WELCOME_FIELD = 1000;
/** Places paid: they make a call dearer than the chips alone say (ICM). */
export const WELCOME_PAID = 150;
export const WELCOME_ANTE = { type: 'bb' as const, amount: 1 };

export const WELCOME_HANDS: WelcomeHand[] = [
  { node: { action: 'open', hero: 5, opener: 5 }, stacks: [90.5, 47.5, 20, 16.5, 32, 9.5, 37, 100], left: 321, hand: 'KJo', cards: [parseCard('Kc'), parseCard('Js')], diff: 1.06, freq: 1, equity: .462, called: .51 },
  { node: { action: 'call', hero: 7, opener: 6 }, stacks: [34, 61, 22, 18, 45, 28, 9, 24], left: 412, hand: 'K7o', cards: [parseCard('Kh'), parseCard('7s')], diff: 1.58, freq: 1, equity: .514, need: .432 },
  { node: { action: 'call', hero: 4, opener: 0 }, stacks: [11, 52, 27, 40, 9.5, 66, 19, 31], left: 287, hand: 'KQo', cards: [parseCard('Ks'), parseCard('Qd')], diff: -1.12, freq: 0, equity: .422, need: .466 },
  { node: { action: 'open', hero: 6, opener: 6 }, stacks: [41, 29, 73, 18, 36, 55, 7, 26], left: 365, hand: 'Q4o', cards: [parseCard('Qh'), parseCard('4c')], diff: .61, freq: 1, equity: .41, called: .62 },
  { node: { action: 'open', hero: 0, opener: 0 }, stacks: [11, 35, 24, 50, 17, 42, 29, 71], left: 246, hand: 'A8o', cards: [parseCard('Ad'), parseCard('8c')], diff: -.3, freq: 0, equity: .28, called: .37 },
];

export interface WelcomeResult { grade: DrillGrade; best: DrillAction; loss: number }

export function gradeWelcome(h: WelcomeHand, action: DrillAction): WelcomeResult {
  const best: DrillAction = h.diff >= 0 ? 'play' : 'fold', loss = action === best ? 0 : Math.abs(h.diff);
  return { grade: gradeOf(loss, action === 'play' ? h.freq : 1 - h.freq), best, loss };
}

const pc = (x: number) => `${Math.round(100 * x)}%`;
const bb = (x: number) => `${Math.abs(x).toFixed(1)}bb`;
const playName = (h: WelcomeHand) => (h.node.action === 'call' ? 'Call' : 'All-in');

/** The line under the grade: what the better move is worth. */
export function welcomeLine(h: WelcomeHand, action: DrillAction): string {
  const play = playName(h), { best, loss } = gradeWelcome(h, action);
  const [good, bad] = best === 'play' ? [play, 'fold'] : ['Fold', play.toLowerCase()];
  return loss ? `${action === 'play' ? play : 'Fold'} ở đây mất khoảng ${bb(h.diff)} so với ${good.toLowerCase()}.` : `${good} lời hơn ${bad} khoảng ${bb(h.diff)}.`;
}

/** Why, in two short sentences a new player can follow. */
export function welcomeWhy(h: WelcomeHand): string {
  const labels = positionLabels(h.stacks.length);
  if (h.node.action === 'call') {
    const shover = labels[h.node.opener], { pot, toCall } = pushFoldPrice({ stacks: h.stacks, ante: WELCOME_ANTE }, h.node);
    return h.diff > 0
      ? `${shover} đúng bài all-in rất rộng, nên ${h.hand} thắng khoảng ${pc(h.equity)}, mà call chỉ cần ${pc(h.need!)}. Gặp người chỉ all-in bài mạnh thì nên fold.`
      : `${h.hand} thắng khoảng ${pc(h.equity)} trước những tay ${shover} all-in. Tính riêng chip, call cần ${pc(toCall / (pot + toCall))}; tính cả tiền thưởng (ICM) cần ${pc(h.need!)}.`;
  }
  const behind = h.stacks.length - 1 - h.node.hero, free = pc(1 - h.called!);
  return h.diff > 0
    ? `Khoảng ${free} số lần không ai call, bạn ăn ngay blind và ante. Khi bị call, ${h.hand} vẫn thắng khoảng ${pc(h.equity)}.`
    : `Sau bạn còn ${behind} người. Khi có người call, ${h.hand} chỉ thắng khoảng ${pc(h.equity)}, số blind và ante ăn được không bù nổi.`;
}

/** What a real table also offers here, or what the solution leaves out. */
export function welcomeNote(h: WelcomeHand): string | null {
  if (h.node.action === 'open') return 'Chấm theo lời giải GTO chỉ có all-in và fold. Bàn thật còn raise nhỏ, limp.';
  return h.node.hero < h.stacks.length - 1 ? 'Số bb này đã tính cả việc người sau bạn có thể vào thêm.' : null;
}
