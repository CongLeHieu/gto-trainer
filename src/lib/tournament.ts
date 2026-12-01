// Tournament (MTT) settings model: types, site + payout presets, validation and (de)serialization.
// Pure module — no DOM / storage access here (see components/TournamentSettings.tsx for persistence).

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
/** Classic (per-player) ante cap in bb. */
export const MAX_CLASSIC_ANTE = 0.5;
export const MAX_STACK_BB = 1000;

// Vietnamese labels with standard English poker terms.
export const EVENT_LABELS: Record<EventType, string> = {
  freezeout: 'Freezeout', reentry: 'Re-entry', rebuy: 'Rebuy', pko: 'PKO (Progressive KO)', ko: 'KO thường',
  satellite: 'Satellite', sng: 'Sit & Go (1 bàn)',
};
export const SPEED_LABELS: Record<Speed, string> = { regular: 'Regular', turbo: 'Turbo', hyper: 'Hyper' };
export const STAGE_LABELS: Record<Stage, string> = {
  early: 'Đầu giải (early)', mid: 'Giữa giải (mid)', nearBubble: 'Gần bubble', bubble: 'Bubble', itm: 'ITM (vừa vào tiền)',
  ftBubble: 'Bubble bàn cuối (còn 1 bàn + 1 người)', finalTable: 'Bàn cuối (final table)',
};
export const ANTE_LABELS: Record<AnteType, string> = { bb: 'BB ante', classic: 'Ante cổ điển (mỗi người)', none: 'Không ante' };
export const SITE_LABELS: Record<SitePresetId, string> = { gg: 'GGPoker', stars: 'PokerStars', wpt: 'WPT Global / ACR', live: 'Live (kiểu WSOP)' };
export const PAYOUT_LABELS: Record<PayoutPresetId, string> = {
  top10: 'Top 10% ITM', top12_5: 'Top 12.5% ITM', top15: 'Top 15% ITM (kiểu GG)', top20: 'Top 20% ITM',
  winnerHeavy: 'Dồn cho top (winner-heavy)', flat: 'Phẳng (flat)', satellite: 'Satellite (ghế bằng nhau)', custom: 'Tự nhập (dán bảng)',
};

// ---------------------------------------------------------------------------------------------
// Payout tables — generated from a small parametric formula instead of hard-coded arrays.
//
// Inputs: field size N, ITM fraction f, min-cash multiple c (min-cash as a multiple of the average
// prize-pool contribution, i.e. ≈ multiple of the net buy-in), curve exponent a and shift s.
//   P   = clamp(round(N·f), minPaid, N)    places paid; minPaid = 1 if N ≤ 3 else 3
//   m   = min(c / N, 0.5 / P)              min-cash share (capped so min-cashes use ≤ half the pool)
//   w_i = (i + s)^-a − (P + s)^-a          i = 1..P (strictly decreasing, w_P = 0)
//   p_i = m + (1 − P·m) · w_i / Σ w        prize share of place i (Σ p_i = 1, p_P = m)
// With f = 15%, c = 1.8, a = 2, s = 3 a 1,000-entry field pays 150 places, 1st ≈ 17% of the pool,
// 2nd ≈ 11%, 9th ≈ 2%, min-cash 1.8× buy-in — close to typical GGPoker-style structures.
// These are realistic approximations, NOT any site's official table; paste the real table if you have it.
// ---------------------------------------------------------------------------------------------

export interface PayoutCurve {
  itm: number;
  minCash: number;
  a: number;
  s: number;
}

export const PAYOUT_CURVES: Record<Exclude<PayoutPresetId, 'satellite' | 'custom'>, PayoutCurve> = {
  top10: { itm: 0.1, minCash: 2, a: 2, s: 3 },
  top12_5: { itm: 0.125, minCash: 1.9, a: 2, s: 3 },
  top15: { itm: 0.15, minCash: 1.8, a: 2, s: 3 },
  top20: { itm: 0.2, minCash: 1.5, a: 2, s: 3 },
  winnerHeavy: { itm: 0.125, minCash: 1.8, a: 2.4, s: 2 },
  flat: { itm: 0.2, minCash: 1.5, a: 1.5, s: 3 },
};

export function paidPlaces(fieldSize: number, itm: number): number {
  const minPaid = fieldSize <= 3 ? 1 : 3;
  return Math.min(fieldSize, Math.max(minPaid, Math.round(fieldSize * itm)));
}

/** Payout shares (sum 1, non-increasing) for a field of `fieldSize` entries using the formula above. */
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
  return w.map((x) => m + (rest * x) / total);
}

/** Satellite: `seats` equal prizes (any leftover cash for the next place is ignored). */
export function satellitePayouts(seats: number): number[] {
  const k = Math.max(1, Math.floor(seats));
  return Array(k).fill(1 / k);
}

/** Payouts for a preset; for 'custom' returns null (keep the user's table). */
export function presetPayouts(preset: PayoutPresetId, fieldSize: number, seats = defaultSeats(fieldSize)): number[] | null {
  if (preset === 'custom') return null;
  if (preset === 'satellite') return satellitePayouts(seats);
  return generatePayouts(fieldSize, PAYOUT_CURVES[preset]);
}

/** Default satellite seats: 1 seat per 10 entries (at least 1). */
export function defaultSeats(fieldSize: number): number {
  return Math.max(1, Math.round(fieldSize / 10));
}

export type ParsedPayouts = { payouts: number[]; note: string } | { error: string };

/**
 * Parses a pasted payout table. Accepts numbers separated by newlines, commas, semicolons or spaces;
 * lines like "1. 20%" or "1: $1,200" use the last number on the line. Interpretation:
 *  - sum ≈ 100 (±0.5) → percentages; sum ≈ 1 (±0.005) → fractions; anything else → prize amounts.
 * The result is normalized so it sums to exactly 1.
 */
export function parsePayoutTable(text: string): ParsedPayouts {
  const values: number[] = [];
  const lines = text.split(/\r?\n|;/).map((l) => l.trim()).filter(Boolean);
  // One value per line when there are several lines, otherwise split a single line on commas/spaces.
  const items = lines.length > 1 ? lines : (lines[0] ?? '').split(/[,\s]+(?=\S)/).filter(Boolean);
  for (const item of items) {
    const nums = item.replace(/(\d),(\d{3})\b/g, '$1$2').match(/\d+(?:\.\d+)?/g);
    if (!nums) return { error: `Không đọc được số trong dòng "${item.slice(0, 30)}"` };
    values.push(Number(nums[nums.length - 1]));
  }
  if (values.length === 0) return { error: 'Bảng trả thưởng trống' };
  if (values.some((v) => !(v > 0))) return { error: 'Mỗi giải thưởng phải lớn hơn 0' };
  const sum = values.reduce((a, b) => a + b, 0);
  const note = Math.abs(sum - 100) <= 0.5 ? 'Đọc như phần trăm' : Math.abs(sum - 1) <= 0.005 ? 'Đọc như tỉ lệ' : 'Đọc như số tiền, đã chuẩn hoá theo tổng';
  return { payouts: values.map((v) => v / sum), note };
}

// ---------------------------------------------------------------------------------------------
// Site presets (bundles of settings; every field stays editable). Approximate typical formats.
// ---------------------------------------------------------------------------------------------

const PKO_BOUNTY: BountySettings = { share: 0.5, progressive: 0.5 };
const KO_BOUNTY: BountySettings = { share: 0.5, progressive: 0 };

type SiteBundle = Omit<TournamentSettings, 'payouts' | 'seats' | 'stacks'>;

const SITE_BUNDLES: Record<SitePresetId, SiteBundle> = {
  gg: {
    site: 'gg', tableSize: 8, ante: { type: 'bb', amount: 1 }, eventType: 'pko', speed: 'regular', fieldSize: 1000,
    payoutPreset: 'top15', stage: 'mid', bounty: PKO_BOUNTY, open: { openBb: 2, sb: 'limpRaise' },
  },
  stars: {
    site: 'stars', tableSize: 9, ante: { type: 'bb', amount: 1 }, eventType: 'reentry', speed: 'regular', fieldSize: 1000,
    payoutPreset: 'top15', stage: 'mid', open: { openBb: 2.2, sb: 'limpRaise' },
  },
  wpt: {
    site: 'wpt', tableSize: 9, ante: { type: 'classic', amount: 0.125 }, eventType: 'reentry', speed: 'regular', fieldSize: 500,
    payoutPreset: 'top12_5', stage: 'mid', open: { openBb: 2.2, sb: 'raiseOnly' },
  },
  live: {
    site: 'live', tableSize: 9, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000,
    payoutPreset: 'top15', stage: 'mid', open: { openBb: 2.5, sb: 'raiseOnly' },
  },
};

export const SITE_PRESETS: SitePresetId[] = ['gg', 'stars', 'wpt', 'live'];

export function sitePreset(id: SitePresetId): TournamentSettings {
  const b = SITE_BUNDLES[id];
  return {
    ...b,
    ante: { ...b.ante },
    open: { ...b.open },
    ...(b.bounty ? { bounty: { ...b.bounty } } : {}),
    payouts: presetPayouts(b.payoutPreset, b.fieldSize)!,
  };
}

/** Default: GGPoker, 8-max, BB ante 1bb, PKO. */
export const defaultSettings = (): TournamentSettings => sitePreset('gg');

export const hasBounty = (e: EventType) => e === 'pko' || e === 'ko';

/**
 * Changes the event type keeping the rest consistent: bounty settings for PKO/KO, satellite payouts for satellite.
 */
export function withEventType(s: TournamentSettings, eventType: EventType): TournamentSettings {
  const next: TournamentSettings = { ...s, eventType };
  if (hasBounty(eventType)) next.bounty = { ...(eventType === 'pko' ? PKO_BOUNTY : KO_BOUNTY), share: s.bounty?.share ?? 0.5 };
  else delete next.bounty;
  if (eventType === 'satellite') return withPayoutPreset(next, 'satellite');
  if (s.payoutPreset === 'satellite') return withPayoutPreset(next, 'top15');
  return next;
}

/** Applies a payout preset (regenerating the table for the current field size). */
export function withPayoutPreset(s: TournamentSettings, preset: PayoutPresetId, seats?: number): TournamentSettings {
  const next: TournamentSettings = { ...s, payoutPreset: preset };
  if (preset === 'satellite') next.seats = seats ?? s.seats ?? defaultSeats(s.fieldSize);
  else delete next.seats;
  const p = presetPayouts(preset, s.fieldSize, next.seats);
  if (p) next.payouts = p;
  return next;
}

/** Changes the field size; preset payout tables are regenerated, custom ones are kept. */
export function withFieldSize(s: TournamentSettings, fieldSize: number): TournamentSettings {
  const next = { ...s, fieldSize };
  const p = Number.isFinite(fieldSize) && fieldSize >= 2 ? presetPayouts(s.payoutPreset, fieldSize, s.seats) : null;
  if (p) next.payouts = p;
  return next;
}

// ---------------------------------------------------------------------------------------------
// Validation (Vietnamese messages)
// ---------------------------------------------------------------------------------------------

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Returns a list of Vietnamese error messages; empty = valid. */
export function validateSettings(s: TournamentSettings): string[] {
  const err: string[] = [];
  if (!TABLE_SIZES.includes(s.tableSize)) err.push('Số ghế mỗi bàn phải là 2, 6, 7, 8 hoặc 9');
  if (!EVENT_TYPES.includes(s.eventType)) err.push('Loại giải không hợp lệ');
  if (!SPEEDS.includes(s.speed)) err.push('Tốc độ giải không hợp lệ');
  if (!STAGES.includes(s.stage)) err.push('Giai đoạn giải không hợp lệ');
  if (!SITE_PRESETS.includes(s.site)) err.push('Site không hợp lệ');
  if (!(s.payoutPreset in PAYOUT_LABELS)) err.push('Kiểu trả thưởng không hợp lệ');

  // Ante
  if (!s.ante || !['bb', 'classic', 'none'].includes(s.ante.type)) err.push('Loại ante không hợp lệ');
  else if (!isNum(s.ante.amount) || s.ante.amount < 0) err.push('Ante phải là số ≥ 0');
  else if (s.ante.type === 'none' && s.ante.amount !== 0) err.push('Không ante thì mức ante phải bằng 0');
  else if (s.ante.type !== 'none' && (s.ante.amount <= 0 || s.ante.amount > 2)) err.push('Mức ante phải lớn hơn 0 và không quá 2bb');

  // Field + payouts
  const fieldOk = isNum(s.fieldSize) && Number.isInteger(s.fieldSize) && s.fieldSize >= 2 && s.fieldSize <= MAX_FIELD_SIZE;
  if (!fieldOk) err.push(`Số người chơi phải là số nguyên từ 2 đến ${MAX_FIELD_SIZE.toLocaleString('vi-VN')}`);
  if (!Array.isArray(s.payouts) || s.payouts.length === 0) err.push('Bảng trả thưởng trống');
  else if (!s.payouts.every((p) => isNum(p) && p > 0)) err.push('Mỗi giải thưởng phải là số lớn hơn 0');
  else {
    const sum = s.payouts.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 1) > 1e-6) err.push(`Tổng giải thưởng phải bằng 100% (hiện tại ${(sum * 100).toFixed(4)}%)`);
    if (s.payouts.some((p, i) => i > 0 && p > s.payouts[i - 1] + 1e-12)) err.push('Giải thưởng phải giảm dần theo thứ hạng');
    if (fieldOk && s.payouts.length > s.fieldSize) err.push('Số giải trả thưởng không được nhiều hơn số người chơi');
  }
  if (s.eventType === 'satellite') {
    if (!isNum(s.seats) || !Number.isInteger(s.seats) || s.seats < 1) err.push('Satellite phải có số ghế (seat) nguyên ≥ 1');
    else if (fieldOk && s.seats >= s.fieldSize) err.push('Số ghế satellite phải ít hơn số người chơi');
    else if (s.payoutPreset === 'satellite' && Array.isArray(s.payouts) && s.payouts.length !== s.seats) err.push('Bảng trả thưởng satellite phải có đúng số ghế');
  }

  // Stacks vs table size
  if (s.stacks !== undefined) {
    if (!Array.isArray(s.stacks) || s.stacks.length < 2) err.push('Cần ít nhất 2 stack');
    else {
      if (s.stacks.length > s.tableSize) err.push(`Số stack (${s.stacks.length}) nhiều hơn số ghế của bàn (${s.tableSize})`);
      if (!s.stacks.every((x) => isNum(x) && x > 0)) err.push('Mỗi stack phải là số bb lớn hơn 0');
    }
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

  // Open size
  if (!s.open || !isNum(s.open.openBb) || s.open.openBb < 2 || s.open.openBb > 5) err.push('Open size phải từ 2bb đến 5bb');
  else if (!['raiseOnly', 'limpRaise'].includes(s.open.sb)) err.push('Chiến lược SB không hợp lệ');
  return err;
}

// ---------------------------------------------------------------------------------------------
// Serialization (localStorage / Supabase jsonb)
// ---------------------------------------------------------------------------------------------

export const SETTINGS_VERSION = 1;

export function serializeSettings(s: TournamentSettings): string {
  return JSON.stringify({ v: SETTINGS_VERSION, settings: s });
}

/** Parses stored settings (string or already-parsed object). Returns null if malformed or invalid. */
export function deserializeSettings(raw: unknown): TournamentSettings | null {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object' || (obj as { v?: unknown }).v !== SETTINGS_VERSION) return null;
    const s = (obj as { settings?: unknown }).settings;
    if (!s || typeof s !== 'object') return null;
    const settings = s as TournamentSettings;
    return validateSettings(settings).length === 0 ? settings : null;
  } catch {
    return null;
  }
}

/** Short one-line summary for the header button, e.g. "GGPoker · 8-max · PKO · 1,000 người". */
export function summarize(s: TournamentSettings): string {
  const ev = s.eventType === 'pko' ? 'PKO' : s.eventType === 'ko' ? 'KO' : EVENT_LABELS[s.eventType].split(' ')[0];
  const table = s.tableSize === 2 ? 'HU' : `${s.tableSize}-max`;
  return `${SITE_LABELS[s.site].split(' ')[0]} · ${table} · ${ev} · ${s.fieldSize.toLocaleString('en-US')} người`;
}
