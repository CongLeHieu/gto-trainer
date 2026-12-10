import { RANKS, makeCard } from './cards';

// The 169 starting-hand classes laid out on the usual 13x13 grid:
// row i / col j with rank index (12 - i). Diagonal = pairs, upper-right = suited, lower-left = offsuit.
export interface HandClass {
  index: number; // 0..168 (row * 13 + col)
  label: string; // "AKs", "QJo", "77"
  hi: number;
  lo: number;
  type: 'pair' | 'suited' | 'offsuit';
  combos: [number, number][];
}

export const HAND_CLASSES: HandClass[] = [];
for (let row = 0; row < 13; row++) {
  for (let col = 0; col < 13; col++) {
    const rRow = 12 - row;
    const rCol = 12 - col;
    const hi = Math.max(rRow, rCol);
    const lo = Math.min(rRow, rCol);
    let type: HandClass['type'];
    let label: string;
    const combos: [number, number][] = [];
    if (row === col) {
      type = 'pair';
      label = RANKS[hi] + RANKS[hi];
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) combos.push([makeCard(hi, a), makeCard(hi, b)]);
    } else if (col > row) {
      type = 'suited';
      label = RANKS[hi] + RANKS[lo] + 's';
      for (let s = 0; s < 4; s++) combos.push([makeCard(hi, s), makeCard(lo, s)]);
    } else {
      type = 'offsuit';
      label = RANKS[hi] + RANKS[lo] + 'o';
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) combos.push([makeCard(hi, a), makeCard(lo, b)]);
    }
    HAND_CLASSES.push({ index: row * 13 + col, label, hi, lo, type, combos });
  }
}

export const HAND_BY_LABEL = new Map(HAND_CLASSES.map((h) => [h.label, h]));

/** Class index for two concrete cards. */
export function classOf(c1: number, c2: number): number {
  const r1 = c1 >> 2, r2 = c2 >> 2;
  const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
  const row = 12 - hi, col = 12 - lo;
  if (hi === lo) return row * 13 + row;
  return (c1 & 3) === (c2 & 3) ? row * 13 + col : col * 13 + row;
}

/** A range = weight (0..1) per hand class. */
export type Range = Float32Array | number[];

export const emptyRange = () => new Array(169).fill(0);

/** Share of all 1326 starting hands in the range (combos-weighted, 0..1). */
export function rangeWeight(range: ArrayLike<number>): number {
  let combos = 0;
  for (const h of HAND_CLASSES) combos += range[h.index] * h.combos.length;
  return combos / 1326;
}

/** rangeWeight in % (0..100). */
export const rangePercent = (range: ArrayLike<number>): number => rangeWeight(range) * 100;

/** The frequency error of a range token (parseFreq and an extra ':'). */
const badFrequency = (raw: string) => new Error(`Tần suất không hợp lệ trong ${raw} (cần 0..1 hoặc 0%..100%)`);

/** A plain decimal ("1", "1.", "0.5", ".5"), optionally a percentage: no sign, exponent, hex/binary/octal or Infinity (B-8). */
const FREQ_RE = /^(\d+(\.\d*)?|\.\d+)(%?)$/;

/** Frequency after ':' — a number in [0,1] ("0.5") or a percentage in [0,100] ("50%"). */
function parseFreq(str: string, raw: string): number {
  const m = FREQ_RE.exec(str);
  if (!m) throw badFrequency(raw);
  const v = Number(m[1]);
  const f = m[3] ? v / 100 : v;
  if (!Number.isFinite(f) || f < 0 || f > 1) throw badFrequency(raw);
  return f;
}

/**
 * Parse a range string like "22+, A2s+, KTs+, AJo+, KQo, 76s, A5o:0.5, 55-88".
 * ":x" sets the frequency for that token (0..1, or "50%"). Tokens may be separated by commas,
 * semicolons or spaces. Frequencies are serialized by rangeToString with 2 decimals, 4 for frequencies below 0.005.
 */
export function parseRange(text: string): number[] {
  const range = emptyRange();
  const set = (label: string, f: number) => {
    const h = HAND_BY_LABEL.get(label);
    if (!h) throw new Error(`Không biết tay: ${label}`);
    range[h.index] = f;
  };
  // Allow spaces around '-' and ':' and before '%' ("A5s - A2s", "AA : 0.5", "AA:50 %"); separators: comma, semicolon, whitespace.
  const normalized = text.replace(/\s*([-:])\s*/g, '$1').replace(/\s+%/g, '%');
  for (const raw of normalized.split(/[,;\s]+/).filter(Boolean)) {
    const [tok, freqStr, extra] = raw.split(':');
    if (extra !== undefined) throw badFrequency(raw);
    const f = freqStr === undefined ? 1 : parseFreq(freqStr, raw);
    // Ranks are upper case, suitedness markers lower case. 'S'/'O' are never ranks, so this is safe
    // for dash ranges too ("a5s-a2s" -> "A5s-A2s").
    const t = tok.toUpperCase().replace(/[SO]/g, (c) => c.toLowerCase());
    const rk = (ch: string) => {
      const i = RANKS.indexOf(ch);
      if (i < 0) throw new Error(`Hạng bài không hợp lệ trong ${raw}`);
      return i;
    };
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^([2-9TJQKA])\1(\+)?$/))) {
      const r = rk(m[1]);
      const top = m[2] ? 12 : r;
      for (let x = r; x <= top; x++) set(RANKS[x] + RANKS[x], f);
    } else if ((m = t.match(/^([2-9TJQKA])\1-([2-9TJQKA])\2$/))) {
      const a = rk(m[1]), b = rk(m[2]);
      for (let x = Math.min(a, b); x <= Math.max(a, b); x++) set(RANKS[x] + RANKS[x], f);
    } else if ((m = t.match(/^([2-9TJQKA])([2-9TJQKA])([so])(\+)?$/))) {
      const hi = rk(m[1]), lo = rk(m[2]);
      if (lo >= hi) throw new Error(`Viết lá cao trước: ${raw}`);
      const top = m[4] ? hi - 1 : lo;
      for (let x = lo; x <= top; x++) set(RANKS[hi] + RANKS[x] + m[3], f);
    } else if ((m = t.match(/^([2-9TJQKA])([2-9TJQKA])([so])-([2-9TJQKA])([2-9TJQKA])\3$/))) {
      const hi = rk(m[1]);
      if (rk(m[4]) !== hi) throw new Error(`Range không hợp lệ: ${raw}`);
      const a = rk(m[2]), b = rk(m[5]);
      for (let x = Math.min(a, b); x <= Math.max(a, b); x++) set(RANKS[hi] + RANKS[x] + m[3], f);
    } else if ((m = t.match(/^([2-9TJQKA])([2-9TJQKA])$/)) && m[1] !== m[2]) {
      // both suited & offsuit
      const hi = rk(m[1]), lo = rk(m[2]);
      if (lo >= hi) throw new Error(`Viết lá cao trước: ${raw}`);
      set(RANKS[hi] + RANKS[lo] + 's', f);
      set(RANKS[hi] + RANKS[lo] + 'o', f);
    } else {
      throw new Error(`Không đọc được: ${raw}`);
    }
  }
  return range;
}

/**
 * A frequency token for rangeToString: 2 decimals, or up to 4 (floor 0.0001, trailing zeros trimmed) when 2 decimals
 * would round a non-zero frequency to "0.00", so it survives re-import (B-7). The 4-decimal value is clamped to
 * [0.0001, 0.0049]: rounding up to "0.005" would re-import into the 2-decimal branch and export as "0.01" (FIX-1 T-2).
 */
function freqToString(f: number): string {
  const two = f.toFixed(2);
  return two !== '0.00' ? two : Math.min(Math.max(f, 0.0001), 0.0049).toFixed(4).replace(/0+$/, '');
}

/** Serialize back to a compact list (one token per class, with frequency if < 1). */
export function rangeToString(range: Range): string {
  return HAND_CLASSES.filter((h) => range[h.index] > 0)
    .sort((a, b) => b.hi - a.hi || b.lo - a.lo)
    .map((h) => (range[h.index] >= 0.999 ? h.label : `${h.label}:${freqToString(+range[h.index])}`))
    .join(', ');
}
