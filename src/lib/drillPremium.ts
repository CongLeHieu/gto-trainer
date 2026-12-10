// Premium dealing (B-60, also "Bàn của tôi"): only the drill run deals, so this stays in the lazy DrillRun chunk.
// Pure module.
import { DealtHand } from './drill';
import { DrillLevel, dealForLevel } from './drillLevel';
import { HAND_BY_LABEL, rangeWeight } from './hands';
import type { StudyReport } from './study';
import { dealWeighted } from './trainer';

/**
 * Premium dealing (B-60, also "Bàn của tôi"): at an ICM node where the hero plays at most PREMIUM_MAX_PLAY of the hands
 * (combo-weighted, rangeSummary.pct / 100), a hand is dealt from PREMIUM with probability PREMIUM_SHARE — "fold AA on
 * the bubble" is the decision such a node trains; random cards would almost always be a trivial fold. Only WHICH hands
 * are dealt changes, never the grading.
 */
export const PREMIUM: readonly number[] = ['AA', 'KK', 'QQ', 'JJ', 'TT', 'AKs', 'AKo', 'AQs'].map((l) => HAND_BY_LABEL.get(l)!.index);
export const PREMIUM_SHARE = 0.5;
export const PREMIUM_MAX_PLAY = 0.05;
/** Combo-weighted play frequency of the node. */
export const playShare = (r: Pick<StudyReport, 'freq'>): number => rangeWeight(r.freq);
/** The node deals premium hands (ICM, plays ≤ PREMIUM_MAX_PLAY). */
export const premiumNode = (r: Partial<Pick<StudyReport, 'freq' | 'mode'>>): boolean => r.mode === 'icm' && !!r.freq && playShare(r as Pick<StudyReport, 'freq'>) <= PREMIUM_MAX_PLAY;

/**
 * `deal()` or, at a premium node, with probability PREMIUM_SHARE a premium hand (hard, prem). No PRNG draw at other
 * nodes, so their dealing is unchanged.
 */
export function dealPremium(r: Partial<Pick<StudyReport, 'freq' | 'mode'>>, deal: () => DealtHand, rand: () => number = Math.random): DealtHand {
  if (premiumNode(r) && rand() < PREMIUM_SHARE) return { ...dealWeighted(PREMIUM, 1, rand), hard: true, prem: true };
  return deal();
}


/**
 * The hand of a solved spot at a level: Cấp 1 dealForLevel (clear hands); Tự chọn and Cấp 2–4 dealForLevel with premium
 * dealing at ICM nodes that play ≤ 5%.
 */
export function dealAt(r: Parameters<typeof dealForLevel>[0], level: DrillLevel | null, hardShare: number, rand: () => number = Math.random): DealtHand {
  if (level === 1) return dealForLevel(r, 1, hardShare, rand);
  return dealPremium(r, () => dealForLevel(r, level, hardShare, rand), rand);
}
