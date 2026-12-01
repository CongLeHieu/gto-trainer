// 5..7 card hand evaluator. Returns an integer; higher is better.
// Layout: category << 20 | five 4-bit kicker ranks.
export const CATEGORY_NAMES = [
  'High card', 'Pair', 'Two pair', 'Trips', 'Straight',
  'Flush', 'Full house', 'Quads', 'Straight flush',
];

const counts = new Int32Array(13);
const suitMasks = new Int32Array(4);

function highBit(m: number) {
  return 31 - Math.clz32(m);
}

/** Highest straight rank (0..12) in a 13-bit rank mask, or -1. Wheel => 3 ('5'). */
function straightHigh(mask: number): number {
  // shift left 1 so bit0 can hold an ace-low
  const m = (mask << 1) | ((mask >> 12) & 1);
  const s = m & (m >> 1) & (m >> 2) & (m >> 3) & (m >> 4);
  if (!s) return -1;
  return highBit(s) + 3; // bit index in shifted mask -> top rank
}

function topBits(mask: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) {
    const b = highBit(mask);
    v = (v << 4) | b;
    mask &= ~(1 << b);
  }
  return v;
}

export function evaluate(cards: ArrayLike<number>, len = cards.length): number {
  counts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < len; i++) {
    const c = cards[i];
    const r = c >> 2;
    counts[r]++;
    suitMasks[c & 3] |= 1 << r;
    rankMask |= 1 << r;
  }

  // Flush / straight flush
  for (let s = 0; s < 4; s++) {
    const sm = suitMasks[s];
    if (sm && (sm & (sm - 1)) && popcount(sm) >= 5) {
      const sh = straightHigh(sm);
      if (sh >= 0) return (8 << 20) | sh;
      return (5 << 20) | topBits(sm, 5);
    }
  }

  let quad = -1, trip1 = -1, trip2 = -1, pair1 = -1, pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = counts[r];
    if (n === 4) quad = r;
    else if (n === 3) { if (trip1 < 0) trip1 = r; else if (trip2 < 0) trip2 = r; }
    else if (n === 2) { if (pair1 < 0) pair1 = r; else if (pair2 < 0) pair2 = r; }
  }

  if (quad >= 0) return (7 << 20) | (quad << 4) | highBit(rankMask & ~(1 << quad));
  if (trip1 >= 0) {
    const p = Math.max(trip2, pair1);
    if (p >= 0) return (6 << 20) | (trip1 << 4) | p;
  }
  const sh = straightHigh(rankMask);
  if (sh >= 0) return (4 << 20) | sh;
  if (trip1 >= 0) return (3 << 20) | (trip1 << 8) | topBits(rankMask & ~(1 << trip1), 2);
  if (pair2 >= 0) {
    const rest = rankMask & ~(1 << pair1) & ~(1 << pair2);
    return (2 << 20) | (pair1 << 8) | (pair2 << 4) | highBit(rest);
  }
  if (pair1 >= 0) return (1 << 20) | (pair1 << 12) | topBits(rankMask & ~(1 << pair1), 3);
  return topBits(rankMask, 5);
}

function popcount(x: number) {
  x -= (x >> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
  return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export const categoryOf = (score: number) => CATEGORY_NAMES[score >> 20];
