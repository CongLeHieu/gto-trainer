import { parseRange } from './hands';

// Approximate 6-max, 100bb cash, raise-first-in (RFI) ranges.
// These are simplified study ranges (close to commonly published solver outputs),
// NOT exact solver output. Replace them with your own solves via the Range editor.
export const POSITIONS = ['UTG', 'HJ', 'CO', 'BTN', 'SB'] as const;
export type Position = (typeof POSITIONS)[number];

const RFI_TEXT: Record<Position, string> = {
  UTG: '22+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, 76s, 65s, AJo+, KQo, ATo:0.5, KJo:0.5, K8s:0.5, 54s:0.5, 22:0.5, 33:0.75',
  HJ: '22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 86s+, 75s+, 64s+, 54s, ATo+, KJo+, QJo, K7s:0.5, Q8s:0.5, A9o:0.5, KTo:0.5',
  CO: '22+, A2s+, K5s+, Q8s+, J8s+, T7s+, 97s+, 86s+, 75s+, 64s+, 54s, A8o+, KTo+, QTo+, JTo, K4s:0.5, Q6s:0.5, A7o:0.5, A5o, K9o:0.5, T9o:0.5',
  BTN: '22+, A2s+, K2s+, Q3s+, J5s+, T6s+, 96s+, 85s+, 74s+, 63s+, 53s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o, 87o:0.5, 97o:0.5, K7o:0.5, Q8o:0.5, J8o:0.5, Q2s:0.5, J4s:0.5, 42s:0.5, 76o:0.25',
  SB: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 74s+, 63s+, 53s+, 43s, A2o+, K7o+, Q9o+, J9o+, T8o+, 98o, Q8o:0.5, J8o:0.5, K6o:0.5, 87o:0.5, Q3s:0.5, J5s:0.5',
};

export const RFI_RANGES: Record<Position, number[]> = Object.fromEntries(
  POSITIONS.map((p) => [p, parseRange(RFI_TEXT[p])]),
) as Record<Position, number[]>;

export const RFI_TEXTS = RFI_TEXT;
