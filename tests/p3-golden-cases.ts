// Fixed inputs of the preflop solver golden test (tests/p3-fix.test.ts; fixture written by qa/scripts/fx-p3-golden.ts).
import type { PreflopGame } from '../src/lib/preflop';

export const GOLDEN_CASES: { label: string; game: PreflopGame; k: number; iterations: number }[] = [
  { label: '8-max 25bb BB ante UTG', game: { n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k: 0, iterations: 120 },
  { label: 'HU 40bb BB ante', game: { n: 2, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k: 0, iterations: 150 },
  { label: '9-max 19bb classic 0.5 UTG', game: { n: 9, stackBb: 19, ante: { type: 'classic', amount: 0.5 }, openBb: 2 }, k: 0, iterations: 80 },
  { label: '6-max 60bb no ante CO, flats all', game: { n: 6, stackBb: 60, ante: { type: 'none', amount: 0 }, openBb: 2.5, flats: 'all' }, k: 2, iterations: 100 },
];
