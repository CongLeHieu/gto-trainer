import { writeFileSync } from 'node:fs';
import { classesToCombos, encodeInput } from '/home/user/gto-trainer/src/lib/postflop/postflop';
import { parseRange } from '/home/user/gto-trainer/src/lib/hands';
import { parseCards } from '/home/user/gto-trainer/src/lib/cards';
const NARROW = ['K9s-K5s, KTo-K9o, 88-77, 55, A8s, A5s, Q8s, J8s, T8s, 98s, 87s, 76s, 65s, 64s, 43s, QJs, JTs, T9s, 99, 66',
  'AA, KK, AKs, AKo, KQs, KQo, KJs, KJo, KTs, K8s, 88, 77, 55, A8s, A5s, 98s, 64s, 43s, QJs, JTs, T9s, Q9s, J9s, 96s, 86s'];
const WIDE = ['22-QQ, A2s-AQs, K2s-KQs, Q2s+, J4s+, T6s+, 95s+, 85s+, 74s+, 63s+, 53s+, 43s, A2o-AQo, K5o-KQo, Q8o+, J8o+, T8o+, 97o+, 86o+, 76o, 65o',
  '22-AA, A2s-AKs, K2s-KQs, Q5s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o-AKo, K8o-KQo, Q9o+, J9o+, T9o, 98o, 87o'];
const S: Record<number, number[]> = { 1: [0.75], 2: [0.33, 0.75] };
const mk = (r: string[], s: number, stack: number, board = 'Ks 8h 5d 2c') => encodeInput({ pot: 12, stack, board: parseCards(board),
  betSizes: [S[s], S[s]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 1, addAllin: true,
  ranges: [classesToCombos(parseRange(r[0])), classesToCombos(parseRange(r[1]))] });
const out: Record<string, Float64Array> = {
  'wide_s1_st30': mk(WIDE, 1, 30), 'wide_s2_st60': mk(WIDE, 2, 60), 'narrow_s1_st30': mk(NARROW, 1, 30),
  'wide_s2_st30': mk(WIDE, 2, 30), 'wide_s2_st60_mono': mk(WIDE, 2, 60, 'Ks 8s 5s 2s'),
};
for (const [k, v] of Object.entries(out)) writeFileSync(`/tmp/pfscripts/${k}.bin`, Buffer.from(v.buffer));
