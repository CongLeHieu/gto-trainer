// Tournament (MTT) settings model: types, site + payout presets, validation and (de)serialization.
// Pure module — no DOM / storage access here (see components/TournamentSettings.tsx for persistence).
import { fmtInt, fmtNum } from './format';
import { isInt, isNum, isObject } from './num';
import { lru } from './lru';

export type TableSize = 2 | 6 | 7 | 8 | 9;
export type AnteType = 'bb' | 'classic' | 'none';
export type EventType = 'freezeout' | 'reentry' | 'rebuy' | 'pko' | 'ko' | 'satellite' | 'sng';
export type Speed = 'regular' | 'turbo' | 'hyper';
export type Stage = 'early' | 'mid' | 'nearBubble' | 'bubble' | 'itm' | 'ftBubble' | 'finalTable';
export type SitePresetId = 'gg' | 'stars' | 'wpt' | 'live';
export type PayoutPresetId = 'top10' | 'top12_5' | 'top15' | 'top20' | 'winnerHeavy' | 'flat' | 'satellite' | 'custom';
export type SbStrategy = 'raiseOnly' | 'limpRaise';

export interface Ante {
  type: AnteType;
  /** In big blinds. BB ante: total paid by the BB (1 = 1bb). Classic: per player (e.g. 0.125). 0 when type = 'none'. */
  amount: number;
}

export interface BountySettings {
  /** Fraction of the buy-in that goes into bounties (PKO typically 0.5). */
  share: number;
  /** Fraction of a won bounty that is added to the winner's own head (PKO 0.5, standard KO 0). */
  progressive: number;
}

export interface OpenSize {
  /** Standard open-raise size in bb. */
  openBb: number;
  sb: SbStrategy;
}

export interface TournamentSettings {
  site: SitePresetId;
  tableSize: TableSize;
  ante: Ante;
  eventType: EventType;
  speed: Speed;
  /** Number of entries (players). */
  fieldSize: number;
  payoutPreset: PayoutPresetId;
  /**
   * Prize share per finishing place (1st first); fractions summing to 1.
   * For PKO / KO events these are shares of the NON-bounty part of the prize pool (bounties are separate, see `bounty`).
   * Generated from `payoutPreset` (+ fieldSize, seats) — only 'custom' tables are persisted as-is.
   */
  payouts: number[];
  /** Satellite events: number of equal seats awarded (kept for preset 'satellite' and for a custom table). */
  seats?: number;
  stage: Stage;
  /** Players still in the tournament (ICM uses payouts.slice(0, playersLeft)). Defaults follow `stage`. */
  playersLeft: number;
  /** Starting stack in bb (at level 1). */
  startingStackBb: number;
  /** Average stack of the remaining players in bb (approximate; defaults follow `stage`). */
  avgStackBb: number;
  /** Hero's seat, 1-based (1..stacks.length when stacks are given, else 1..tableSize). */
  heroSeat: number;
  /** Button seat, 1-based (same range as heroSeat). */
  buttonSeat: number;
  /** Optional chip stacks per seat in bb (e.g. final table); length ≤ tableSize. */
  stacks?: number[];
  /** PKO / KO: bounty per seat in units of the starting bounty (1 = untouched); same length as stacks. Default: 1 each. */
  bounties?: number[];
  /** Present for PKO / KO events. */
  bounty?: BountySettings;
  open: OpenSize;
}

export const TABLE_SIZES: TableSize[] = [9, 8, 7, 6, 2];
export const EVENT_TYPES: EventType[] = ['freezeout', 'reentry', 'rebuy', 'pko', 'ko', 'satellite', 'sng'];
export const SPEEDS: Speed[] = ['regular', 'turbo', 'hyper'];
export const STAGES: Stage[] = ['early', 'mid', 'nearBubble', 'bubble', 'itm', 'ftBubble', 'finalTable'];
export const FIELD_SIZES = [9, 18, 45, 100, 500, 1000, 5000, 10000];
export const MAX_FIELD_SIZE = 100000;
/** Longest custom (pasted) payout table we accept / store — real MTT tables are far shorter. */
export const MAX_CUSTOM_PLACES = 10000;
/** Longest pasted payout text (characters). */
export const MAX_PASTE_CHARS = 200000;
/** Ante amount (bb) set when the ante type is chosen, and the largest amount allowed per type. */
export const ANTE_DEFAULTS: Record<AnteType, number> = { bb: 1, classic: 0.125, none: 0 };
export const ANTE_MAX: Record<AnteType, number> = { bb: 2, classic: 0.5, none: 0 };
const MAX_STACK_BB = 1000;

const hasOwn = (o: object, k: unknown) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

// Vietnamese labels with standard English poker terms.
export const EVENT_LABELS: Record<EventType, string> = {
  freezeout: 'Freezeout', reentry: 'Re-entry', rebuy: 'Rebuy', pko: 'PKO (Progressive KO)', ko: 'KO thường',
  satellite: 'Satellite', sng: 'Sit & Go (1 bàn)',
};
export const STAGE_LABELS: Record<Stage, string> = {
  early: 'Đầu giải (early)', mid: 'Giữa giải (mid)', nearBubble: 'Gần bubble', bubble: 'Bubble', itm: 'ITM (vừa vào tiền)',
  ftBubble: 'Bubble bàn cuối (còn 1 bàn + 1 người)', finalTable: 'Bàn cuối (final table)',
};
export const ANTE_LABELS: Record<AnteType, string> = { bb: 'BB ante', classic: 'Ante cổ điển (mỗi người)', none: 'Không ante' };

/** Table size as text: "9-max", or `hu` for 2 seats ("Heads-up"; "HU" in the header summary, "heads-up" mid-sentence). */
export const tableLabel = (n: number, hu = 'Heads-up'): string => (n === 2 ? hu : `${n}-max`);

/** Ante with its amount: "Không ante", "BB ante 1bb", "Ante cổ điển 12.5% (0.125bb/người)". */
export const anteLabel = (a: Ante): string => (a.type === 'none' ? ANTE_LABELS.none
  : a.type === 'bb' ? `BB ante ${a.amount}bb` : `Ante cổ điển ${+(a.amount * 100).toFixed(1)}% (${a.amount}bb/người)`);
export const SB_LABELS: Record<SbStrategy, string> = { limpRaise: 'Limp hoặc raise', raiseOnly: 'Chỉ raise' };
export const SITE_LABELS: Record<SitePresetId, string> = { gg: 'GGPoker', stars: 'PokerStars', wpt: 'WPT Global / ACR', live: 'Live (kiểu WSOP)' };
export const PAYOUT_LABELS: Record<PayoutPresetId, string> = {
  top10: 'Top 10% ITM', top12_5: 'Top 12.5% ITM', top15: 'Top 15% ITM (kiểu GG)', top20: 'Top 20% ITM',
  winnerHeavy: 'Dồn cho top (winner-heavy)', flat: 'Phẳng (flat)', satellite: 'Satellite (ghế bằng nhau)', custom: 'Tự nhập (dán bảng)',
};

// ---------------------------------------------------------------------------------------------
// Payout tables — generated from a small parametric formula instead of hard-coded arrays.
//
// Inputs: field size N, ITM fraction f, min-cash multiple c (min-cash as a multiple of the average
// prize-pool contribution, i.e. ≈ multiple of the net buy-in), curve exponent a, shift s and a
// 1st-place multiplier k.
//   P   = clamp(round(N·f), minPaid, N)    places paid; minPaid = 1 if N ≤ 3 else 3
//   m   = min(c / N, 0.5 / P)              min-cash share (capped so min-cashes use ≤ half the pool)
//   w_i = (i + s)^-a − (P + s)^-a          i = 1..P (strictly decreasing, w_P = 0)
//   T   = k · F(P)                         target 1st-place share; F is log-linear in P through the anchors
//                                          (15 paid → 23.5%, 150 → 15.5%, 1,500 → 12%)
//   p_i = m + (1 − P·m) · ((1 − λ)·w_i / Σw + λ·[i = 1])   λ ≥ 0 chosen so p_1 = T (λ = 0 when the
//                                          power law alone already gives 1st ≥ T)
// The 1st-place share therefore shrinks as more places are paid, as in real MTTs (top15 with a = 1.4,
// s = 2: 1st ≈ 24% @100 entries, 15.5% @1k, 12% @10k; final table ≈ 38% of the pool @10k).
// Fields of ≤ 45 entries use standard SNG-style tables instead (see smallFieldPayouts).
// These are realistic approximations, NOT any site's official table; paste the real table if you have it.
// ---------------------------------------------------------------------------------------------

interface PayoutCurve {
  itm: number;
  minCash: number;
  a: number;
  s: number;
  /** Multiplier on the reference 1st-place share F(P) (1 = typical, > 1 = more top-heavy). */
  first: number;
}

export const PAYOUT_CURVES: Record<Exclude<PayoutPresetId, 'satellite' | 'custom'>, PayoutCurve> = {
  top10: { itm: 0.1, minCash: 2, a: 1.4, s: 2, first: 1 },
  top12_5: { itm: 0.125, minCash: 1.9, a: 1.4, s: 2, first: 1 },
  top15: { itm: 0.15, minCash: 1.8, a: 1.4, s: 2, first: 1 },
  top20: { itm: 0.2, minCash: 1.5, a: 1.4, s: 2, first: 1 },
  winnerHeavy: { itm: 0.125, minCash: 1.8, a: 1.6, s: 2, first: 1.3 },
  flat: { itm: 0.2, minCash: 1.5, a: 1.2, s: 2, first: 0.75 },
};

/** Reference 1st-place share by number of paid places: [paid places, share], interpolated in log10(places). */
const FIRST_SHARE_ANCHORS: [number, number][] = [[15, 0.235], [150, 0.155], [1500, 0.12]];

function referenceFirstShare(places: number): number {
  const L = Math.log10(Math.max(1, places));
  const a = FIRST_SHARE_ANCHORS;
  const [i, j] = L <= Math.log10(a[1][0]) ? [0, 1] : [1, 2];
  const [x0, y0] = [Math.log10(a[i][0]), a[i][1]];
  const [x1, y1] = [Math.log10(a[j][0]), a[j][1]];
  return y0 + ((L - x0) * (y1 - y0)) / (x1 - x0);
}

export function paidPlaces(fieldSize: number, itm: number): number {
  const minPaid = fieldSize <= 3 ? 1 : 3;
  return Math.min(fieldSize, Math.max(minPaid, Math.round(fieldSize * itm)));
}

/** Payout shares (sum 1, strictly decreasing) for a field of `fieldSize` entries using the formula above. */
export function generatePayouts(fieldSize: number, curve: PayoutCurve): number[] {
  const n = Math.max(1, Math.floor(fieldSize));
  const places = paidPlaces(n, curve.itm);
  if (places === 1) return [1];
  const m = Math.min(curve.minCash / n, 0.5 / places);
  const tail = (places + curve.s) ** -curve.a;
  const w: number[] = [];
  let total = 0;
  for (let i = 1; i <= places; i++) {
    const x = (i + curve.s) ** -curve.a - tail;
    w.push(x);
    total += x;
  }
  const rest = 1 - places * m;
  const f1 = w[0] / total;
  const target = (curve.first * referenceFirstShare(places) - m) / rest;
  const lambda = Math.min(0.9, Math.max(0, (target - f1) / (1 - f1)));
  return w.map((x, i) => m + rest * ((1 - lambda) * (x / total) + (i === 0 ? lambda : 0)));
}

/**
 * Standard small-field / Sit & Go tables (used by every generated preset when N ≤ 45):
 * 2–3 entries winner-takes-all; 4–6: 65/35; 7–10: 50/30/20; 11–27: 40/30/20/10; 28–45: 7 paid 30/20/15/12/10/8/5.
 */
export function smallFieldPayouts(fieldSize: number): number[] {
  const n = Math.floor(fieldSize);
  if (n <= 3) return [1];
  if (n <= 6) return [0.65, 0.35];
  if (n <= 10) return [0.5, 0.3, 0.2];
  if (n <= 27) return [0.4, 0.3, 0.2, 0.1];
  return [0.3, 0.2, 0.15, 0.12, 0.1, 0.08, 0.05];
}
const SMALL_FIELD_MAX = 45;

/** Field size accepted by the payout generator and validation: an integer 2..MAX_FIELD_SIZE. */
export const validField = (n: number) => Number.isInteger(n) && n >= 2 && n <= MAX_FIELD_SIZE;
export const FIELD_SIZE_ERROR = `Số người chơi phải là số nguyên từ 2 đến ${fmtInt(MAX_FIELD_SIZE)}`;
const validSeatCount = (k: unknown): k is number => typeof k === 'number' && Number.isInteger(k) && k >= 1 && k <= MAX_FIELD_SIZE;

/** Satellite: `seats` equal prizes (any leftover cash for the next place is ignored). Invalid seat counts → [1]. */
export function satellitePayouts(seats: number): number[] {
  const k = Number.isFinite(seats) ? Math.max(1, Math.min(Math.floor(seats), MAX_FIELD_SIZE)) : 1;
  return Array(k).fill(1 / k);
}

/**
 * Payouts for a preset. Returns null for 'custom' (keep the user's table) and when the inputs are out of
 * range (field size not an integer in 2..MAX_FIELD_SIZE, satellite seats not an integer in 1..fieldSize−1) —
 * callers then keep the previous table and validateSettings reports the bad input.
 */
export function presetPayouts(preset: PayoutPresetId, fieldSize: number, seats = defaultSeats(fieldSize)): number[] | null {
  if (preset === 'custom' || !validField(fieldSize)) return null;
  const key = `${preset}|${fieldSize}|${seats}`;
  const hit = payoutCache.get(key);
  if (hit) return hit;
  let p: number[] | null = null;
  if (preset === 'satellite') p = validSeatCount(seats) && seats < fieldSize ? satellitePayouts(seats) : null;
  else if (hasOwn(PAYOUT_CURVES, preset)) {
    p = fieldSize <= SMALL_FIELD_MAX ? smallFieldPayouts(fieldSize) : generatePayouts(fieldSize, PAYOUT_CURVES[preset as keyof typeof PAYOUT_CURVES]);
  }
  if (!p) return null;
  // Shared between callers (settings are treated as immutable): frozen so an accidental in-place edit throws.
  Object.freeze(p);
  payoutCache.set(key, p);
  return p;
}
/** presetPayouts results by (preset, fieldSize, seats): load, validation and every drawer edit ask for the same tables. */
const payoutCache = lru<string, number[]>(16);

/** Default satellite seats: 1 seat per 10 entries (at least 1). */
export function defaultSeats(fieldSize: number): number {
  return Math.max(1, Math.round(fieldSize / 10));
}

type ParsedPayouts = { payouts: number[]; note: string; warning?: string } | { error: string };

// "1." / "1:" / "1)" / "1st" / "4-5:" / "6–9 " place prefix (a "." must be followed by a space so "0.5" is a value).
const PLACE_PREFIX = /^(\d+)(?:st|nd|rd|th)?(?:\s*-\s*(\d+)(?:st|nd|rd|th)?)?(?:\s*[:)\]]\s*|\.\s+|\s+)/i;
// A single line that starts like a place ("1. …", "1: …", "1st …", "4-5 …") is one table row, not a list of values.
const LOOKS_LIKE_PLACE = /^\d+\s*(?:st|nd|rd|th|-|:|\)|\]|\.\s)/i;
/** Pasted or phone-typed long dashes ("77–99") as "-". */
export const plainDashes = (text: string): string => text.replace(/[\u2010-\u2015\u2212]/g, '-');

const isDigit = (c: number) => c >= 48 && c <= 57;
const isNumChar = (c: number) => isDigit(c) || c === 44 || c === 46; // digit , .

/** The last number token in `str` (digits with "," / "." inside, e.g. "1,200" or "12.000.000"), or null. Linear scan. */
function lastNumberToken(str: string): string | null {
  let end = str.length - 1;
  while (end >= 0 && !isDigit(str.charCodeAt(end))) end--;
  if (end < 0) return null;
  let start = end;
  while (start > 0 && isNumChar(str.charCodeAt(start - 1))) start--;
  while (!isDigit(str.charCodeAt(start))) start++;
  return str.slice(start, end + 1);
}

/** Parses one number token ("1,200", "12.000.000", "30,5", "1.234,56"). `dotThousands`: vi-VN style (dot groups, comma decimal). */
function parseNumberToken(t: string, dotThousands: boolean): number {
  const hasComma = t.includes(',');
  const firstDot = t.indexOf('.');
  if (!hasComma && (firstDot < 0 || (!dotThousands && firstDot === t.lastIndexOf('.')))) return Number(t); // plain "1234" / "12.5"
  const hasDot = firstDot >= 0;
  if (hasDot && hasComma) {
    const dec = t.lastIndexOf('.') > t.lastIndexOf(',') ? '.' : ',';
    const th = dec === '.' ? ',' : '.';
    const [intPart, frac, ...more] = t.split(dec);
    if (more.length) return NaN;
    return Number(`${intPart.split(th).join('')}.${frac}`);
  }
  const sep = hasDot ? '.' : ',';
  const parts = t.split(sep);
  const thousandsShape = /^\d{1,3}$/.test(parts[0]) && parts.slice(1).every((x) => /^\d{3}$/.test(x));
  if (parts.length > 2) return thousandsShape ? Number(parts.join('')) : NaN;
  const isThousands = thousandsShape && (sep === ',' ? !dotThousands : dotThousands);
  return Number(isThousands ? parts.join('') : parts.join('.'));
}

/**
 * Parses a pasted payout table.
 *  - One place per line ("1. 20%", "1: $1,200", "1st 12.000.000 đ", "4-5: 10%" = 10% for each of places 4 and 5),
 *    or a single line of values separated by spaces, ";" or ", ".
 *  - Currency symbols/words are ignored; thousands separators "1,200" / "12.000.000" and decimal commas "30,5" are
 *    understood (dot-grouped amounts or "đ"/"VND" switch to vi-VN style: dot = thousands, comma = decimal).
 *  - With "%": read as percentages (sum > 100 → error; sum < 100 → normalized with a warning that lower places may
 *    be missing). Without "%": sum ≈ 100 → percentages; ≈ 1 → fractions; otherwise prize amounts.
 * The result is normalized so it sums to exactly 1 and has at most MAX_CUSTOM_PLACES places.
 */
export function parsePayoutTable(text: string): ParsedPayouts {
  if (text.length > MAX_PASTE_CHARS) return { error: `Bảng dán quá dài (tối đa ${fmtInt(MAX_PASTE_CHARS)} ký tự)` };
  const norm = plainDashes(text);
  const dotThousands = /\d{1,3}(?:\.\d{3}){2,}(?![\d.,])/.test(norm) || /[đ₫]|\bvnd\b/i.test(norm);
  const lines = norm.split(/\r?\n|;/).map((l) => l.trim()).filter(Boolean);
  const single = lines.length === 1 && !LOOKS_LIKE_PLACE.test(lines[0]);
  // One value per line when there are several lines, otherwise split a single line on spaces / ", " (a comma inside
  // a number — "1,200" or the vi-VN decimal "30,5" — is kept).
  const items = single ? lines[0].split(dotThousands ? /\s+|,(?=\s)/ : /\s+|,(?!\d{3}(?![\d.]))/).filter(Boolean) : lines;
  const values: number[] = [];
  for (const item of items) {
    let count = 1;
    const m = single ? null : PLACE_PREFIX.exec(item);
    // A prefix only counts when a value follows it ("1." alone is the value 1).
    let tok = m ? lastNumberToken(item.slice(m[0].length)) : null;
    if (m && tok !== null) {
      const a = Number(m[1]);
      const b = m[2] !== undefined ? Number(m[2]) : a;
      if (a !== values.length + 1) return { error: `Thứ hạng không liên tục ở dòng "${item.slice(0, 30)}" (cần hạng ${values.length + 1})` };
      if (b < a) return { error: `Khoảng hạng không hợp lệ ở dòng "${item.slice(0, 30)}"` };
      count = b - a + 1;
    } else tok = lastNumberToken(item);
    if (values.length + count > MAX_CUSTOM_PLACES) return { error: `Bảng trả thưởng tối đa ${fmtInt(MAX_CUSTOM_PLACES)} hạng` };
    if (tok === null) return { error: `Không đọc được số trong dòng "${item.slice(0, 30)}"` };
    const v = parseNumberToken(tok, dotThousands);
    if (!Number.isFinite(v)) return { error: `Không đọc được số trong dòng "${item.slice(0, 30)}"` };
    for (let k = 0; k < count; k++) values.push(v);
  }
  if (values.length === 0) return { error: 'Bảng trả thưởng trống' };
  if (values.some((v) => !(v > 0))) return { error: 'Mỗi giải thưởng phải lớn hơn 0' };
  const sum = values.reduce((a, b) => a + b, 0);
  const payouts = values.map((v) => v / sum);
  const fmt = (x: number) => fmtNum(x, 2);
  if (norm.includes('%')) {
    if (sum > 100.5) return { error: `Tổng phần trăm là ${fmt(sum)}% — vượt quá 100%` };
    if (sum < 99.5) {
      return { payouts, note: 'Đọc như phần trăm', warning: `Bảng chưa đủ 100% (tổng ${fmt(sum)}%) — có thể thiếu các hạng dưới; đã chuẩn hoá theo tổng` };
    }
    return { payouts, note: 'Đọc như phần trăm' };
  }
  const note = Math.abs(sum - 100) <= 0.5 ? 'Đọc như phần trăm' : Math.abs(sum - 1) <= 0.005 ? 'Đọc như tỉ lệ' : 'Đọc như số tiền, đã chuẩn hoá theo tổng';
  return { payouts, note };
}

// ---------------------------------------------------------------------------------------------
// Site presets (bundles of settings; every field stays editable). Approximate typical formats.
// ---------------------------------------------------------------------------------------------

const PKO_BOUNTY: BountySettings = { share: 0.5, progressive: 0.5 };
const KO_BOUNTY: BountySettings = { share: 0.5, progressive: 0 };

type SiteBundle = Omit<TournamentSettings, 'payouts' | 'seats' | 'stacks' | 'bounties' | 'playersLeft' | 'avgStackBb'>;

// Approximate typical formats per site (not official structures). heroSeat / buttonSeat default to seat 1.
const BASE: Omit<SiteBundle, 'site' | 'open'> = {
  tableSize: 9, ante: { type: 'bb', amount: 1 }, eventType: 'reentry', speed: 'regular', fieldSize: 1000,
  payoutPreset: 'top15', stage: 'mid', startingStackBb: 100, heroSeat: 1, buttonSeat: 1,
};
const SITE_BUNDLES: Record<SitePresetId, SiteBundle> = {
  gg: { ...BASE, site: 'gg', tableSize: 8, eventType: 'pko', bounty: PKO_BOUNTY, open: { openBb: 2, sb: 'limpRaise' } },
  stars: { ...BASE, site: 'stars', open: { openBb: 2.2, sb: 'limpRaise' } },
  wpt: {
    ...BASE, site: 'wpt', ante: { type: 'classic', amount: 0.125 }, fieldSize: 500, payoutPreset: 'top12_5',
    open: { openBb: 2.2, sb: 'raiseOnly' },
  },
  live: { ...BASE, site: 'live', eventType: 'freezeout', open: { openBb: 2.5, sb: 'raiseOnly' } },
};

export const SITE_PRESETS: SitePresetId[] = ['gg', 'stars', 'wpt', 'live'];

// ---------------------------------------------------------------------------------------------
// Stage defaults (players left, average stack) — rough typical values, editable in the panel.
// ---------------------------------------------------------------------------------------------

/** Typical average stack (bb) of the remaining players per stage (approximate). */
const STAGE_AVG_STACK_BB: Record<Stage, number> = {
  early: 80, mid: 40, nearBubble: 30, bubble: 28, itm: 30, ftBubble: 30, finalTable: 30,
};

/** Paid places of the current settings (satellite: seats). */
export function paidCount(s: Pick<TournamentSettings, 'eventType' | 'seats' | 'payouts'>): number {
  return s.eventType === 'satellite' && validSeatCount(s.seats) ? s.seats : s.payouts?.length ?? 0;
}

type SeatInfo = Pick<TournamentSettings, 'eventType' | 'playersLeft' | 'payouts'>;

/**
 * Satellite: the number of equal top prizes of the payout table in use (the seats), 0 for other events. Read from the
 * payouts, not `seats`: a satellite may use a custom table with unequal places (QA FIX-2 R-1).
 */
export function equalSeats(s: Pick<SeatInfo, 'eventType' | 'payouts'>): number {
  const p = s.eventType === 'satellite' && Array.isArray(s.payouts) ? s.payouts : [];
  let k = 0;
  while (k < p.length && p[k] > 0 && Math.abs(p[k] - p[0]) <= 1e-9 * p[0]) k++;
  return k;
}

/**
 * Satellite where everyone left has a seat (B-20 / B-23): the first `playersLeft` prizes are equal, so every action has
 * the same $EV (ICM does not apply; chipEV still does).
 */
export const allSeated = (s: SeatInfo): boolean => { const k = equalSeats(s); return k > 0 && s.playersLeft <= k; };

/** The message shown wherever allSeated(s) disables ICM (drill config, table mode, Study, ICM tab, drawer). */
export const allSeatedMsg = (s: SeatInfo): string =>
  `ICM không áp dụng: mọi người còn lại (${s.playersLeft}) đều có ghế (${equalSeats(s)}) — mọi hành động có cùng $EV.`;

/** allSeatedMsg(s) when allSeated(s), else '' (the note / disabled-ICM title of the UI and the drill errors). */
/** The stage whose prize money a chip answer leaves out, or null (early and middle stages: chips are close enough). */
export const chipOnlyStage = (s: Pick<TournamentSettings, 'stage'>): string | null => (s.stage === 'early' || s.stage === 'mid' ? null : STAGE_LABELS[s.stage]);

export const seatedNote = (s: SeatInfo): string => (allSeated(s) ? allSeatedMsg(s) : '');

/**
 * Default players left for a stage: early = whole field, mid = half the field (above the money), near bubble ≈ paid + 10%,
 * bubble = paid + 1, ITM ≈ 75% of paid, FT bubble = one table + 1, final table = one table; clamped to 2..fieldSize.
 */
export function defaultPlayersLeft(s: TournamentSettings, stage: Stage = s.stage): number {
  const n = s.fieldSize;
  const paid = paidCount(s);
  const t = s.tableSize;
  const raw = {
    early: n,
    mid: Math.max(paid + 1, Math.round(n / 2)),
    nearBubble: Math.max(paid + 2, Math.round(paid * 1.1)),
    bubble: paid + 1,
    itm: Math.max(t + 2, Math.round(paid * 0.75)), // small fields: may be before the money, see itmNote
    ftBubble: t + 1,
    finalTable: t,
  }[stage];
  return Math.max(2, Math.min(n, raw));
}

/** In a small field the ITM preset (one table and two more) can still be before the money: the note that says so, else null. */
export const itmNote = (s: Pick<TournamentSettings, 'stage' | 'playersLeft' | 'eventType' | 'seats' | 'payouts'>): string | null =>
  s.stage === 'itm' && s.playersLeft > paidCount(s) ? `Còn ${s.playersLeft} người, ${paidCount(s)} giải: chưa vào tiền` : null;

/** Recomputes playersLeft from the stage (when the field / payouts / table change). Keeps the old value if the field is invalid. */
function withDefaultPlayersLeft(s: TournamentSettings): TournamentSettings {
  return validField(s.fieldSize) ? { ...s, playersLeft: defaultPlayersLeft(s) } : s;
}

export function sitePreset(id: SitePresetId): TournamentSettings {
  const b = SITE_BUNDLES[id];
  const s: TournamentSettings = {
    ...b,
    ante: { ...b.ante },
    open: { ...b.open },
    ...(b.bounty ? { bounty: { ...b.bounty } } : {}),
    payouts: presetPayouts(b.payoutPreset, b.fieldSize)!,
    playersLeft: 0,
    avgStackBb: STAGE_AVG_STACK_BB[b.stage],
  };
  s.playersLeft = defaultPlayersLeft(s);
  return s;
}

/**
 * Default (nothing saved yet): GGPoker table, 8-max, BB ante 1bb, as a freezeout. Not the site's PKO: some views do not
 * count bounties, so a newcomer would start on warnings (UX-3b).
 */
export const defaultSettings = (): TournamentSettings => withEventType(sitePreset('gg'), 'freezeout');

export const hasBounty = (e: EventType) => e === 'pko' || e === 'ko';

/**
 * Mean bounty (starting-bounty units) when `playersLeft` of `fieldSize` remain in a progressive KO that puts
 * `progressive` of each collected bounty on the winner's head: (field / left)^progressive (QA B-6 P-3). Each bust removes
 * (1 − progressive) of an average bounty from the heads, so their total falls as left^(1 − progressive). Matches the
 * critic's random-KO simulation (1000 runners, 50%: bubble ≈ 2.6, ITM ≈ 3, final table ≈ 11); standard KO (0) stays 1.
 * Also the default per-seat bounty when the settings have none (B-61).
 */
export function bountyMean(fieldSize: number, playersLeft: number, progressive: number): number {
  const ratio = fieldSize / playersLeft;
  return Number.isFinite(ratio) && ratio > 1 ? Math.pow(ratio, Math.min(1, Math.max(0, progressive))) : 1;
}

/** Default per-seat bounty of the settings (B-61): the stage's mean bounty (bountyMean), 1 without a bounty structure. */
export const defaultBountyUnits = (s: TournamentSettings): number => bountyMean(s.fieldSize, s.playersLeft, s.bounty?.progressive ?? 0);

/**
 * Changes the event type keeping the rest consistent: bounty settings for PKO/KO, satellite payouts for satellite,
 * a field of at most two tables for Sit & Go.
 */
export function withEventType(s: TournamentSettings, eventType: EventType): TournamentSettings {
  let next: TournamentSettings = { ...s, eventType };
  if (hasBounty(eventType)) next.bounty = { ...(eventType === 'pko' ? PKO_BOUNTY : KO_BOUNTY), share: s.bounty?.share ?? 0.5 };
  else { delete next.bounty; delete next.bounties; }
  if (eventType === 'sng' && !(next.fieldSize <= next.tableSize * 2)) next = setFieldSize(next, next.tableSize);
  if (eventType === 'satellite') next = setPayoutPreset(next, 'satellite');
  else if (s.payoutPreset === 'satellite') next = setPayoutPreset(next, 'top15');
  else if (s.eventType === 'satellite') delete next.seats;
  return withDefaultPlayersLeft(next);
}

/** withPayoutPreset without the players-left update. */
function setPayoutPreset(s: TournamentSettings, preset: PayoutPresetId, seats?: number): TournamentSettings {
  const next: TournamentSettings = { ...s, payoutPreset: preset };
  if (preset === 'satellite' || s.eventType === 'satellite') next.seats = seats ?? s.seats ?? defaultSeats(s.fieldSize);
  else delete next.seats;
  const p = presetPayouts(preset, s.fieldSize, next.seats);
  if (p) next.payouts = p;
  return next;
}

/**
 * Applies a payout preset (regenerating the table for the current field size). Satellite events keep `seats` for
 * every preset (including a custom table). An invalid `seats` (NaN, 0, ≥ field, huge) is stored as-is so validation
 * reports it, and the previous table is kept.
 */
export function withPayoutPreset(s: TournamentSettings, preset: PayoutPresetId, seats?: number): TournamentSettings {
  return withDefaultPlayersLeft(setPayoutPreset(s, preset, seats));
}

/** Replaces the payout table with a custom one (preset 'custom'). */
export function withCustomPayouts(s: TournamentSettings, payouts: number[]): TournamentSettings {
  return withDefaultPlayersLeft({ ...setPayoutPreset(s, 'custom'), payouts });
}

/** withFieldSize without the players-left update. */
function setFieldSize(s: TournamentSettings, fieldSize: number): TournamentSettings {
  const next = { ...s, fieldSize };
  if (!validField(fieldSize)) return next;
  if (s.eventType === 'satellite' && s.seats === defaultSeats(s.fieldSize)) next.seats = defaultSeats(fieldSize);
  const p = presetPayouts(s.payoutPreset, fieldSize, next.seats);
  if (p) next.payouts = p;
  return next;
}

/**
 * Changes the field size; preset payout tables are regenerated (only for an integer 2..MAX_FIELD_SIZE — anything
 * else is stored for validation to report, without regenerating), custom ones are kept. Satellite seats that were the
 * default for the old field follow the new field's default.
 */
export function withFieldSize(s: TournamentSettings, fieldSize: number): TournamentSettings {
  return withDefaultPlayersLeft(setFieldSize(s, fieldSize));
}

/** Changes the stage and resets players left / average stack to the stage defaults. */
export function withStage(s: TournamentSettings, stage: Stage): TournamentSettings {
  const next = { ...s, stage, avgStackBb: STAGE_AVG_STACK_BB[stage] ?? s.avgStackBb };
  return withDefaultPlayersLeft(next);
}

/** Changes the table size; hero / button seats are clamped to the new table. */
export function withTableSize(s: TournamentSettings, tableSize: TableSize): TournamentSettings {
  const clamp = (x: number) => (Number.isInteger(x) ? Math.min(Math.max(1, x), tableSize) : x);
  return withDefaultPlayersLeft({ ...s, tableSize, heroSeat: clamp(s.heroSeat), buttonSeat: clamp(s.buttonSeat) });
}

// ---------------------------------------------------------------------------------------------
// Validation (Vietnamese messages)
// ---------------------------------------------------------------------------------------------

/**
 * Errors of a payout table (one pass): non-empty, every prize > 0, sums to 1, non-increasing; with `s`, also no more
 * places than the field (when `fieldOk`) and the custom-table length cap.
 */
function payoutErrors(p: unknown, s?: TournamentSettings, fieldOk = false): string[] {
  if (!Array.isArray(p) || p.length === 0) return ['Bảng trả thưởng trống'];
  let sum = 0;
  let increasing = false;
  for (let i = 0; i < p.length; i++) {
    const x: unknown = p[i];
    if (!isNum(x) || x <= 0) return ['Mỗi giải thưởng phải là số lớn hơn 0'];
    sum += x;
    if (i > 0 && x > p[i - 1] + 1e-12) increasing = true;
  }
  const err: string[] = [];
  if (Math.abs(sum - 1) > 1e-6) err.push(`Tổng giải thưởng phải bằng 100% (hiện tại ${(sum * 100).toFixed(4)}%)`);
  if (increasing) err.push('Giải thưởng phải giảm dần theo thứ hạng');
  if (fieldOk && s && p.length > s.fieldSize) err.push('Số giải trả thưởng không được nhiều hơn số người chơi');
  if (s?.payoutPreset === 'custom' && p.length > MAX_CUSTOM_PLACES) err.push(`Bảng trả thưởng tự nhập tối đa ${fmtInt(MAX_CUSTOM_PLACES)} hạng`);
  return err;
}

/** Returns a list of Vietnamese error messages; empty = valid. */
export function validateSettings(s: TournamentSettings): string[] {
  const err: string[] = [];
  if (!TABLE_SIZES.includes(s.tableSize)) err.push('Số ghế mỗi bàn phải là 2, 6, 7, 8 hoặc 9');
  if (!EVENT_TYPES.includes(s.eventType)) err.push('Loại giải không hợp lệ');
  if (!SPEEDS.includes(s.speed)) err.push('Tốc độ giải không hợp lệ');
  if (!STAGES.includes(s.stage)) err.push('Giai đoạn giải không hợp lệ');
  if (!SITE_PRESETS.includes(s.site)) err.push('Site không hợp lệ');
  if (!hasOwn(PAYOUT_LABELS, s.payoutPreset)) err.push('Kiểu trả thưởng không hợp lệ');

  // Ante
  if (!s.ante || !hasOwn(ANTE_LABELS, s.ante.type)) err.push('Loại ante không hợp lệ');
  else if (!isNum(s.ante.amount) || s.ante.amount < 0) err.push('Ante phải là số ≥ 0');
  else if (s.ante.type === 'none' && s.ante.amount !== 0) err.push('Không ante thì mức ante phải bằng 0');
  else if (s.ante.type !== 'none' && (s.ante.amount <= 0 || s.ante.amount > ANTE_MAX.bb)) err.push(`Mức ante phải lớn hơn 0 và không quá ${ANTE_MAX.bb}bb`);
  else if (s.ante.type === 'classic' && s.ante.amount > ANTE_MAX.classic) err.push(`Ante cổ điển (mỗi người) không quá ${ANTE_MAX.classic}bb`);

  // Field + payouts
  const fieldOk = isNum(s.fieldSize) && validField(s.fieldSize);
  if (!fieldOk) err.push(FIELD_SIZE_ERROR);
  else if (s.eventType === 'sng' && TABLE_SIZES.includes(s.tableSize) && s.fieldSize > s.tableSize * 2) {
    err.push(`Sit & Go chỉ 1–2 bàn: tối đa ${s.tableSize * 2} người chơi`);
  }
  err.push(...payoutErrors(s.payouts, s, fieldOk));
  if (s.eventType === 'satellite') {
    if (!isInt(s.seats) || s.seats < 1) err.push('Satellite phải có số ghế (seat) nguyên ≥ 1');
    else if (fieldOk && s.seats >= s.fieldSize) err.push('Số ghế satellite phải ít hơn số người chơi');
    else if (s.payoutPreset === 'satellite' && Array.isArray(s.payouts) && s.payouts.length !== s.seats) err.push('Bảng trả thưởng satellite phải có đúng số ghế');
  }

  // Players left / stack depth (ICM inputs)
  if (!isInt(s.playersLeft) || s.playersLeft < 2 || (fieldOk && s.playersLeft > s.fieldSize)) err.push('Số người còn lại phải là số nguyên từ 2 đến số người chơi');
  if (!isNum(s.startingStackBb) || s.startingStackBb < 1 || s.startingStackBb > MAX_STACK_BB) err.push(`Stack khởi điểm phải từ 1bb đến ${MAX_STACK_BB}bb`);
  if (!isNum(s.avgStackBb) || s.avgStackBb < 1 || s.avgStackBb > MAX_STACK_BB) err.push(`Stack trung bình phải từ 1bb đến ${MAX_STACK_BB}bb`);

  // Stacks vs table size
  let seatsAtTable: number = TABLE_SIZES.includes(s.tableSize) ? s.tableSize : 9;
  if (s.stacks !== undefined) {
    if (!Array.isArray(s.stacks) || s.stacks.length < 2) err.push('Cần ít nhất 2 stack');
    else {
      seatsAtTable = s.stacks.length;
      if (s.stacks.length > s.tableSize) err.push(`Số stack (${s.stacks.length}) nhiều hơn số ghế của bàn (${s.tableSize})`);
      if (!s.stacks.every((x) => isNum(x) && x > 0)) err.push('Mỗi stack phải là số bb lớn hơn 0');
      if (isInt(s.playersLeft) && s.stacks.length > s.playersLeft) err.push(`Số stack (${s.stacks.length}) nhiều hơn số người còn lại (${s.playersLeft})`);
    }
  }
  for (const [seat, label] of [[s.heroSeat, 'Ghế của bạn'], [s.buttonSeat, 'Ghế button']] as const) {
    if (!isInt(seat) || seat < 1 || seat > seatsAtTable) err.push(`${label} phải từ 1 đến ${seatsAtTable}`);
  }

  // Bounty
  if (hasBounty(s.eventType)) {
    if (!s.bounty) err.push('Giải PKO/KO cần thiết lập bounty');
    else {
      if (!isNum(s.bounty.share) || s.bounty.share < 0) err.push('Tỉ lệ bounty phải ≥ 0');
      else if (s.bounty.share >= 1) err.push('Tỉ lệ bounty phải nhỏ hơn 100% buy-in');
      if (!isNum(s.bounty.progressive) || s.bounty.progressive < 0 || s.bounty.progressive > 1) err.push('Phần bounty cộng vào đầu mình phải từ 0 đến 100%');
    }
  }
  if (s.bounties !== undefined) {
    if (!hasBounty(s.eventType)) err.push('Bounty từng ghế chỉ dùng cho giải PKO/KO');
    else if (!Array.isArray(s.bounties) || !s.bounties.every((x) => isNum(x) && x > 0 && x <= 1000)) err.push('Bounty từng ghế phải là số lớn hơn 0 (đơn vị: bounty khởi điểm)');
    else if (Array.isArray(s.stacks)) {
      if (s.bounties.length !== s.stacks.length) err.push(`Số bounty (${s.bounties.length}) phải bằng số stack (${s.stacks.length})`);
    } else if (s.bounties.length > seatsAtTable) err.push(`Số bounty (${s.bounties.length}) nhiều hơn số ghế của bàn`);
  }

  // Open size
  if (!s.open || !isNum(s.open.openBb) || s.open.openBb < 2 || s.open.openBb > 5) err.push('Open size phải từ 2bb đến 5bb');
  else if (!hasOwn(SB_LABELS, s.open.sb)) err.push('Chiến lược SB không hợp lệ');
  return err;
}

// ---------------------------------------------------------------------------------------------
// Serialization (localStorage / Supabase jsonb)
//
// Envelope: { v, updatedAt (ms since epoch), settings }. Since v2 generated payout tables are NOT stored (they are
// regenerated from payoutPreset + fieldSize + seats on load); custom tables are stored rounded to 8 significant digits.
// v1 envelopes (no updatedAt, payouts always stored, no ICM fields) are migrated. Older local copies may carry an
// `ownerId` field (ignored here; see settingsStorage.ts).
// ---------------------------------------------------------------------------------------------

export const SETTINGS_VERSION = 2;
/** Size limit (characters of the JSON envelope) for the account copy; the DB check in supabase/schema.sql is a 2 MB backstop. */
export const MAX_SETTINGS_BYTES = 500000;

export interface SettingsEnvelope {
  v: number;
  updatedAt: number;
  settings: Omit<TournamentSettings, 'payouts'> & { payouts?: number[] };
}

/** A payout share as stored (8 significant digits): custom tables are saved this way, and tourneyPrint hashes it. */
export const storedPayout = (x: number): number => Number(x.toPrecision(8));

/** The stored envelope (stringify it for localStorage; Supabase takes the object as jsonb). */
export function serializeSettings(s: TournamentSettings, updatedAt: number = Date.now()): SettingsEnvelope {
  const { payouts, ...rest } = s;
  const settings = s.payoutPreset === 'custom' && Array.isArray(payouts) ? { ...rest, payouts: payouts.map(storedPayout) } : rest;
  return { v: SETTINGS_VERSION, updatedAt, settings };
}

export type StoredSettings =
  | { kind: 'none' }
  | { kind: 'ok'; settings: TournamentSettings; updatedAt: number }
  | { kind: 'future'; version: number }
  | { kind: 'invalid' };

/**
 * Reads a stored envelope (string or already-parsed jsonb) and tells apart: nothing stored, a valid copy (with its
 * updatedAt; 0 for v1), a copy written by a newer app version, and an unreadable / invalid copy. Never throws.
 * Order: migrate v1 → regenerate a non-custom payout table → validate once.
 */
export function readStoredSettings(raw: unknown): StoredSettings {
  try {
    if (raw === null || raw === undefined) return { kind: 'none' };
    const obj: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!isObject(obj)) return { kind: 'invalid' };
    const { v, settings: s, updatedAt } = obj;
    if (typeof v === 'number' && v > SETTINGS_VERSION) return { kind: 'future', version: v };
    if ((v !== 1 && v !== SETTINGS_VERSION) || !isObject(s)) return { kind: 'invalid' };
    let settings = { ...s } as unknown as TournamentSettings;
    const generated = settings.payoutPreset !== 'custom';
    if (v === 1) {
      // v1 stored every table (generated ones from an older formula): it must still have been a valid table.
      if (generated && payoutErrors(settings.payouts).length) return { kind: 'invalid' };
      // Fill the fields added after v1 with their defaults (playersLeft below, once the table is final).
      settings = { ...settings, startingStackBb: 100, heroSeat: 1, buttonSeat: 1, avgStackBb: STAGE_AVG_STACK_BB[settings.stage] ?? 40 };
    }
    if (generated) {
      const p = hasOwn(PAYOUT_LABELS, settings.payoutPreset) ? presetPayouts(settings.payoutPreset, settings.fieldSize, settings.seats) : null;
      if (!p) return { kind: 'invalid' };
      settings.payouts = p;
    }
    if (v === 1) settings.playersLeft = defaultPlayersLeft(settings);
    if (validateSettings(settings).length) return { kind: 'invalid' };
    return { kind: 'ok', settings, updatedAt: isNum(updatedAt) ? updatedAt : 0 };
  } catch {
    return { kind: 'invalid' };
  }
}

/** Parses stored settings (string or already-parsed object). Returns null if missing, malformed, invalid or from a newer version. */
export function deserializeSettings(raw: unknown): TournamentSettings | null {
  const r = readStoredSettings(raw);
  return r.kind === 'ok' ? r.settings : null;
}

type SyncAction = 'pull' | 'push' | 'none' | 'blocked';

/**
 * Sign-in / reload sync between this account's local copy and its account copy: the newer `updatedAt` wins.
 *  - remote written by a newer app version or unreadable → 'blocked' (never overwrite it automatically);
 *  - no remote row → 'push' the local copy (if there is one);
 *  - otherwise pull when the remote copy is newer (or there is no readable local copy), push when the local one is newer.
 * Local copies are stored per account (settingsStorage.ts), so another account's copy never reaches this decision.
 */
export function syncAction(local: StoredSettings, remote: StoredSettings): SyncAction {
  if (remote.kind === 'future' || remote.kind === 'invalid') return 'blocked';
  if (remote.kind === 'none') return local.kind === 'ok' ? 'push' : 'none';
  if (local.kind !== 'ok' || remote.updatedAt > local.updatedAt) return 'pull';
  return remote.updatedAt < local.updatedAt ? 'push' : 'none';
}

export const eventShort = (e: EventType): string => (e === 'pko' ? 'PKO' : e === 'ko' ? 'KO' : EVENT_LABELS[e].split(' ')[0]);
export const fieldLabel = (s: Pick<TournamentSettings, 'fieldSize'>): string => `${fmtInt(s.fieldSize)} người`;

/** Short one-line summary for the header button, e.g. "GGPoker · 8-max · PKO · 1,000 người". */
export function summarize(s: TournamentSettings): string {
  return `${SITE_LABELS[s.site].split(' ')[0]} · ${tableLabel(s.tableSize, 'HU')} · ${eventShort(s.eventType)} · ${fieldLabel(s)}`;
}
