// The lab's postflop spots: form fields (text, as typed) to a solver config, the samples, and the solve target and limits
// per first street. Pure, so the lab page, the worker, the benchmark and the tests all use the same spots.
import { assertNoCardConflict, parseCards } from '../cards';
import { parseRange } from '../hands';
import { classesToCombos, PostflopConfig, Street, streetOf, StreetSizes } from './postflop';

// BB's flop check-call range on K85r (QA P4-1 P-2: flatted Kx such as KQo / KJo, 8x, 5x, pairs, draws) and BTN's 50 %
// c-bet range (value, draws and some air that gives up), both illustrative
const OOP_RANGE = 'KQs, KJs, KTs, K9s, KQo, KJo, K7s-K3s, A8s, Q8s, J8s, T8s, 98s, 87s, 86s, A5s, 65s, TT, 99, 77, 66, 55, 22, 76s, 64s, 43s, A4s';
const IP_RANGE = 'AA, KK, QQ, JJ, AKs, AKo, KQs, KJs, KTs, K9s, KQo, 88, 55, A8s, 76s, 64s, 43s, 97s, QJs, QTs, JTs, J9s, T9s, A4s-A2s, AQo';

// BB's flat and BTN's opening range at about 35 bb, before the flop; illustrative too
const BB_FLAT = '22-99, A2s-ATs, K2s-KJs, Q4s+, J6s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o-ATo, K2o-KQo, Q8o+, J8o+, T8o+, 98o, 87o, 76o';
const BTN_OPEN = '22+, A2s+, K4s+, Q6s+, J7s+, T7s+, 97s+, 86s+, 76s, 65s, 54s, A2o+, K7o+, Q9o+, J9o+, T9o';

/** Sizes of the streets after the first one: empty = the same as the first street. */
const SAME_LATER = { laterOopBets: '', laterIpBets: '', laterMaxRaises: '' };

/**
 * Sample spots (QA P4-0 P-9, P4-1 P-2 / P-4): one MTT line, BB (OOP) against BTN (IP) in a single-raised pot, on the
 * flop, on the turn after a c-bet and a call (ranges picked by hand, not taken from the flop solve) and, after the turn
 * checks through, on the river (which keeps the turn ranges for simplicity). The flop tree is kept small so that it solves in about a minute or less on a desktop: one
 * c-bet size and one raise to about 3x on the flop, one size without raises later.
 */
export const PRESETS = {
  flop: {
    board: 'Ks 8h 5d', pot: '5.9', stack: '32.8', oop: BB_FLAT, ip: BTN_OPEN,
    oopBets: '50', ipBets: '50', raises: '50', maxRaises: '1', addAllin: false, donk: false, oopRaised: false,
    laterOopBets: '66', laterIpBets: '66', laterMaxRaises: '0',
  },
  turn: {
    board: 'Ks 8h 5d 7c', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '33', ipBets: '50, 100', raises: '100', maxRaises: '1', addAllin: true, donk: true, oopRaised: false, ...SAME_LATER,
  },
  river: {
    board: 'Ks 8h 5d 7c 2s', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '33, 75', ipBets: '33, 75, 150', raises: '100', maxRaises: '2', addAllin: true, donk: true, oopRaised: false, ...SAME_LATER,
  },
};
export type SpotForm = typeof PRESETS.flop;

/**
 * Solve target and limits per first street (QA P4-0 R-5: a long solve stops at the deadline and still shows its result).
 * A turn tree holds 48 rivers and a flop tree over 2,000: their targets are looser and their deadlines longer.
 * `step`: iterations between two checks (and progress messages). `iterations`: what a spot typically needs to reach the target, for the time estimate.
 */
export const SOLVE_LIMITS: Record<Street, { target: number; maxMs: number; step: number; iterations: number }> = {
  flop: { target: 0.5, maxMs: 180_000, step: 10, iterations: 60 },
  turn: { target: 0.3, maxMs: 60_000, step: 25, iterations: 150 },
  river: { target: 0.1, maxMs: 20_000, step: 25, iterations: 300 },
};

/** "33, 75" -> [0.33, 0.75] (percent of pot). */
function parseSizes(s: string): number[] {
  const v = s.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (v.some((x) => !(x > 0 && x <= 1000))) throw new Error(`Size cược không hợp lệ: "${s}" (nhập % pot, ví dụ 33, 75)`);
  if (v.length > 4) throw new Error('Tối đa 4 size cược mỗi người');
  return v.map((x) => x / 100);
}

function raiseCount(s: string): number {
  const n = Number(s);
  if (!s.trim() || !Number.isInteger(n) || n < 0 || n > 4) throw new Error('Số lần raise: 0–4');
  return n;
}

function positive(s: string, name: string, min = 0): number {
  const x = s.trim() ? Number(s) : NaN;
  if (!(x > min) || !Number.isFinite(x) || x > 10000) throw new Error(`${name} không hợp lệ`);
  return x;
}

/** Config of a filled-in form; throws a message for the user when a field is not valid. */
export function spotConfig(form: SpotForm): PostflopConfig {
  const board = parseCards(form.board);
  if (!streetOf(board)) throw new Error('Board cần 3 lá (giải từ flop), 4 lá (từ turn) hoặc 5 lá (chỉ river)');
  assertNoCardConflict([['Board', board]]);
  const raise = parseSizes(form.raises);
  const first: StreetSizes = { betSizes: [parseSizes(form.oopBets), parseSizes(form.ipBets)], raiseSizes: [raise, raise], maxRaises: raiseCount(form.maxRaises) };
  const street = streetOf(board);
  // an empty later field keeps the first street's value
  const later: StreetSizes = street === 'river' ? first : {
    betSizes: [form.laterOopBets.trim() ? parseSizes(form.laterOopBets) : first.betSizes[0], form.laterIpBets.trim() ? parseSizes(form.laterIpBets) : first.betSizes[1]],
    raiseSizes: first.raiseSizes,
    maxRaises: form.laterMaxRaises.trim() ? raiseCount(form.laterMaxRaises) : first.maxRaises,
  };
  return {
    pot: positive(form.pot, 'Pot'),
    stack: positive(form.stack, 'Stack', -1e-9),
    board,
    ...later,
    streets: { [street]: first },
    allinThreshold: 0.1,
    addAllin: form.addAllin,
    donk: form.donk,
    oopRaised: form.oopRaised,
    ranges: [classesToCombos(parseRange(form.oop)), classesToCombos(parseRange(form.ip))],
  };
}
