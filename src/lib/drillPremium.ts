// Premium dealing (B-60, also "Bàn của tôi"): only the drill run deals, so this stays in the lazy DrillRun chunk.
// Pure module.
import { DealtHand, hardClasses } from './drill';
import { DrillLevel, dealForLevel } from './drillLevel';
import { HAND_BY_LABEL, rangeWeight } from './hands';
import type { StudyReport } from './study';
import { dealWeighted } from './trainer';

/**
 * Premium dealing (B-60, also "Bàn của tôi"): at an ICM node where the hero plays at most PREMIUM_MAX_PLAY of the hands
 * (combo-weighted, rangeSummary.pct / 100) and folds at least one PREMIUM class (solver frequency ≤ 0.5), a hand is
 * dealt from PREMIUM with probability PREMIUM_SHARE — "fold AA on the bubble" is the decision such a node trains;
 * random cards would almost always be a trivial fold. A tight node that calls every premium (AA–TT, AK: clear calls) is
 * not one (QA B-58 P-3: "premium = call" would be a free pattern). Only WHICH hands are dealt changes, never the
 * grading; a premium deal counts as hard only when its class is (hardClasses), so clear premiums stay out of the
 * Cấp 2–4 hard-hand window.
 */
export const PREMIUM: readonly number[] = ['AA', 'KK', 'QQ', 'JJ', 'TT', 'AKs', 'AKo', 'AQs'].map((l) => HAND_BY_LABEL.get(l)!.index);
export const PREMIUM_SHARE = 0.5;
export const PREMIUM_MAX_PLAY = 0.05;

type DealReport = Parameters<typeof hardClasses>[0] & Partial<Pick<StudyReport, 'freq' | 'mode'>>;

/** `f` once per report object (a solved node's report never changes; dealing calls these per hand). */
function perReport<R extends object, T>(f: (r: R) => T): (r: R) => T {
  const cache = new WeakMap<R, T>();
  return (r) => {
    if (!cache.has(r)) cache.set(r, f(r));
    return cache.get(r)!;
  };
}

/** The node deals premium hands (ICM, combo-weighted play share ≤ PREMIUM_MAX_PLAY, folds a premium). */
export const premiumNode = perReport((r: Partial<Pick<StudyReport, 'freq' | 'mode'>>): boolean =>
  r.mode === 'icm' && !!r.freq && rangeWeight(r.freq) <= PREMIUM_MAX_PLAY && PREMIUM.some((h) => r.freq![h] <= 0.5));
const hardSet = perReport((r: DealReport) => new Set(hardClasses(r)));

/**
 * `deal()` or, at a premium node, with probability PREMIUM_SHARE a premium hand (prem; hard when hardClasses has it).
 * No PRNG draw at other nodes, so their dealing is unchanged.
 */
export function dealPremium(r: DealReport, deal: () => DealtHand, rand: () => number = Math.random): DealtHand {
  if (premiumNode(r) && rand() < PREMIUM_SHARE) {
    const d = dealWeighted(PREMIUM, 1, rand);
    return { ...d, hard: hardSet(r).has(d.cls), prem: true };
  }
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
