// QA round B-1 (tester): edge cases for src/lib/tournament.ts not covered by tests/tournament.test.ts.
// Tests marked "B-1 BUG" fail on purpose against the current code (see qa/reports/B-1/tester.md).
import { describe, it, expect } from 'vitest';
import {
  defaultSettings, deserializeSettings, generatePayouts, paidPlaces, parsePayoutTable, PAYOUT_CURVES, presetPayouts,
  serializeSettings, sitePreset, summarize, TournamentSettings, validateSettings, withEventType, withFieldSize, withPayoutPreset,
  MAX_FIELD_SIZE,
} from '../src/lib/tournament';

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const ok = (r: ReturnType<typeof parsePayoutTable>) => {
  if ('error' in r) throw new Error('unexpected parse error: ' + r.error);
  return r;
};
const round = (a: number[], d = 6) => a.map((x) => +x.toFixed(d));

describe('generatePayouts boundaries', () => {
  it('tiny fields: 2 and 3 entries pay 1 place, 4 entries pay 3', () => {
    expect(generatePayouts(2, PAYOUT_CURVES.top15)).toEqual([1]);
    expect(generatePayouts(3, PAYOUT_CURVES.top15)).toEqual([1]);
    expect(paidPlaces(4, 0.15)).toBe(3);
    const t = generatePayouts(4, PAYOUT_CURVES.top15);
    expect(t.length).toBe(3);
    expect(Math.abs(sum(t) - 1)).toBeLessThan(1e-12);
  });

  it('min-cash is capped so min-cashes use at most half of the pool', () => {
    // 20 entries, top20 -> 4 places; c/N = 1.5/20 = 0.075 < 0.5/4 -> uncapped
    const a = generatePayouts(20, PAYOUT_CURVES.top20);
    expect(a[a.length - 1]).toBeCloseTo(0.075, 12);
    // 9 entries, top15 -> 3 places; c/N = 0.2 > 0.5/3? no (0.1667) -> capped at 0.5/3
    const b = generatePayouts(9, PAYOUT_CURVES.top15);
    expect(b[2]).toBeCloseTo(0.5 / 3, 12);
  });

  it('max field size: sums to 1, strictly decreasing until min-cash, last = min-cash', () => {
    for (const k of Object.keys(PAYOUT_CURVES) as (keyof typeof PAYOUT_CURVES)[]) {
      const t = generatePayouts(MAX_FIELD_SIZE, PAYOUT_CURVES[k]);
      expect(Math.abs(sum(t) - 1), k).toBeLessThan(1e-9);
      expect(t.every((x, i) => i === 0 || x < t[i - 1]), k).toBe(true);
      expect(t[t.length - 1] * MAX_FIELD_SIZE, k).toBeCloseTo(PAYOUT_CURVES[k].minCash, 6);
    }
  });

  it('fractional and sub-1 field sizes do not crash', () => {
    expect(generatePayouts(0, PAYOUT_CURVES.top15)).toEqual([1]);
    expect(generatePayouts(9.9, PAYOUT_CURVES.top15).length).toBe(3);
  });
});

describe('parsePayoutTable edge syntax', () => {
  it('CRLF, tabs, blank lines and "1st" prefixes', () => {
    const r = ok(parsePayoutTable('1st\t50%\r\n\r\n2nd\t30%\r\n3rd\t20%\r\n'));
    expect(round(r.payouts)).toEqual([0.5, 0.3, 0.2]);
    expect(r.note).toBe('Đọc như phần trăm');
  });

  it('a single value is a winner-take-all table', () => {
    expect(ok(parsePayoutTable('100%')).payouts).toEqual([1]);
    expect(ok(parsePayoutTable('  42  ')).payouts).toEqual([1]);
  });

  it('semicolon-separated single line', () => {
    expect(round(ok(parsePayoutTable('50;30;20')).payouts)).toEqual([0.5, 0.3, 0.2]);
  });

  it('whitespace only is "empty"', () => {
    expect(parsePayoutTable('   \n \n')).toEqual({ error: 'Bảng trả thưởng trống' });
  });

  it('percent detection tolerance ±0.5 and fraction tolerance ±0.005', () => {
    expect(ok(parsePayoutTable('50\n30\n19.6')).note).toBe('Đọc như phần trăm');
    expect(ok(parsePayoutTable('0.5\n0.3\n0.204')).note).toBe('Đọc như tỉ lệ');
    expect(ok(parsePayoutTable('50\n30\n19')).note).toBe('Đọc như số tiền, đã chuẩn hoá theo tổng');
  });

  it('result always sums to exactly 1 (within 1e-12)', () => {
    const r = ok(parsePayoutTable('1: 3,333\n2: 3,333\n3: 3,334'));
    expect(Math.abs(sum(r.payouts) - 1)).toBeLessThan(1e-12);
  });

  // B-1 BUG (T-2): on a single line the thousands comma is treated as a separator: "$1,200, $600, $200" -> 4 places.
  it('single-line amounts with thousands separators', () => {
    const r = ok(parsePayoutTable('$1,200, $600, $200'));
    expect(round(r.payouts)).toEqual([0.6, 0.3, 0.1]);
  });

  // B-1 BUG (T-1): place ranges like "4-5: 10%" (how most sites print payout tables) are read as ONE place
  // and the table is silently renormalized as prize amounts. Expected: expand the range or return an error.
  it('place ranges "4-5: 10%" are expanded (or rejected), never silently mis-read', () => {
    const r = parsePayoutTable('1: 30%\n2: 20%\n3: 15%\n4-5: 10%\n6-9: 3.75%');
    if ('error' in r) return; // an explicit error is acceptable
    expect(r.payouts.length).toBe(9);
    expect(round(r.payouts, 4)).toEqual([0.3, 0.2, 0.15, 0.1, 0.1, 0.0375, 0.0375, 0.0375, 0.0375]);
  });

  // B-1 BUG (T-3): decimal comma (vi-VN / EU) "50,5%" is read as 5 -> wrong table instead of 50.5% or an error.
  it('decimal comma "50,5%" is read as 50.5 (or rejected)', () => {
    const r = parsePayoutTable('1. 50,5%\n2. 30%\n3. 19,5%');
    if ('error' in r) return;
    expect(round(r.payouts, 4)).toEqual([0.505, 0.3, 0.195]);
  });
});

describe('settings transitions', () => {
  it('pko -> ko keeps the bounty share, resets progressive to 0; ko -> freezeout drops bounty', () => {
    let s = defaultSettings();
    s = { ...s, bounty: { share: 0.4, progressive: 0.5 } };
    const ko = withEventType(s, 'ko');
    expect(ko.bounty).toEqual({ share: 0.4, progressive: 0 });
    expect(validateSettings(ko)).toEqual([]);
    const fo = withEventType(ko, 'freezeout');
    expect(fo.bounty).toBeUndefined();
    expect(validateSettings(fo)).toEqual([]);
  });

  it('withFieldSize with NaN / <2 keeps the old table', () => {
    const s = defaultSettings();
    expect(withFieldSize(s, NaN).payouts).toBe(s.payouts);
    expect(withFieldSize(s, 1).payouts).toBe(s.payouts);
    expect(validateSettings(withFieldSize(s, NaN)).length).toBeGreaterThan(0);
  });

  it('satellite: changing field size keeps seats and regenerates equal prizes', () => {
    const s = withPayoutPreset(withEventType(defaultSettings(), 'satellite'), 'satellite', 7);
    const t = withFieldSize(s, 50);
    expect(t.seats).toBe(7);
    expect(t.payouts).toEqual(Array(7).fill(1 / 7));
    expect(validateSettings(t)).toEqual([]);
    expect(validateSettings(withFieldSize(s, 7))).toContain('Số ghế satellite phải ít hơn số người chơi');
  });

  // B-1 BUG (T-4): choosing "Tự nhập" (custom) on a satellite deletes `seats`, but validation still requires seats,
  // and the drawer hides the seats input -> a satellite with a pasted table can never be saved.
  it('satellite with a custom (pasted) table is valid', () => {
    const sat = withEventType(defaultSettings(), 'satellite');
    const custom = { ...withPayoutPreset(sat, 'custom'), payouts: Array(10).fill(0.1) };
    expect(validateSettings(custom)).toEqual([]);
  });

  it('every site preset survives serialize -> deserialize unchanged', () => {
    for (const id of ['gg', 'stars', 'wpt', 'live'] as const) {
      const s = sitePreset(id);
      expect(deserializeSettings(serializeSettings(s))).toEqual(s);
      expect(deserializeSettings(JSON.parse(serializeSettings(s)))).toEqual(s); // already-parsed (Supabase jsonb)
    }
  });
});

describe('validation boundaries', () => {
  const errs = (patch: Partial<TournamentSettings>) => validateSettings({ ...defaultSettings(), ...patch });

  it('ante limits', () => {
    expect(errs({ ante: { type: 'bb', amount: 2 } })).toEqual([]);
    expect(errs({ ante: { type: 'bb', amount: 2.01 } })).toContain('Mức ante phải lớn hơn 0 và không quá 2bb');
    expect(errs({ ante: { type: 'classic', amount: 0 } })).toContain('Mức ante phải lớn hơn 0 và không quá 2bb');
    expect(errs({ ante: { type: 'none', amount: 0 } })).toEqual([]);
    expect(errs({ ante: { type: 'bb', amount: NaN } })).toContain('Ante phải là số ≥ 0');
  });

  it('open size limits', () => {
    expect(errs({ open: { openBb: 2, sb: 'raiseOnly' } })).toEqual([]);
    expect(errs({ open: { openBb: 5, sb: 'limpRaise' } })).toEqual([]);
    expect(errs({ open: { openBb: 5.01, sb: 'limpRaise' } })).toContain('Open size phải từ 2bb đến 5bb');
    expect(errs({ open: { openBb: NaN, sb: 'limpRaise' } })).toContain('Open size phải từ 2bb đến 5bb');
    expect(errs({ open: { openBb: 2.5, sb: 'x' as never } })).toContain('Chiến lược SB không hợp lệ');
  });

  it('field size limits', () => {
    expect(errs({ fieldSize: MAX_FIELD_SIZE, payouts: presetPayouts('top15', MAX_FIELD_SIZE)! })).toEqual([]);
    expect(errs({ fieldSize: MAX_FIELD_SIZE + 1 }).some((m) => m.startsWith('Số người chơi'))).toBe(true);
    expect(errs({ fieldSize: Infinity }).some((m) => m.startsWith('Số người chơi'))).toBe(true);
  });

  it('bounty limits', () => {
    expect(errs({ bounty: { share: 0.99, progressive: 1 } })).toEqual([]);
    expect(errs({ bounty: { share: 0.5, progressive: 1.01 } })).toContain('Phần bounty cộng vào đầu mình phải từ 0 đến 100%');
    expect(errs({ bounty: { share: NaN, progressive: 0.5 } })).toContain('Tỉ lệ bounty phải ≥ 0');
  });

  it('stacks: exactly tableSize is fine, NaN / Infinity rejected, empty array rejected', () => {
    expect(errs({ tableSize: 2, stacks: [10, 20] })).toEqual([]);
    expect(errs({ stacks: [10, NaN] })).toContain('Mỗi stack phải là số bb lớn hơn 0');
    expect(errs({ stacks: [10, Infinity] })).toContain('Mỗi stack phải là số bb lớn hơn 0');
    expect(errs({ stacks: [] })).toContain('Cần ít nhất 2 stack');
  });

  it('satellite seats must be a positive integer', () => {
    const sat = withEventType(defaultSettings(), 'satellite');
    expect(validateSettings({ ...sat, seats: 2.5 })).toContain('Satellite phải có số ghế (seat) nguyên ≥ 1');
    expect(validateSettings({ ...sat, seats: 0 })).toContain('Satellite phải có số ghế (seat) nguyên ≥ 1');
    expect(validateSettings({ ...sat, seats: 99 })).toContain('Bảng trả thưởng satellite phải có đúng số ghế');
  });

  it('payout sum tolerance is 1e-6 on both sides', () => {
    expect(errs({ payouts: [0.5, 0.3, 0.2 - 9e-7] })).toEqual([]);
    expect(errs({ payouts: [0.5, 0.3, 0.2 - 2e-6] }).some((m) => m.startsWith('Tổng giải thưởng'))).toBe(true);
  });
});

describe('deserializeSettings robustness (untrusted localStorage / jsonb)', () => {
  const wrap = (settings: unknown) => JSON.stringify({ v: 1, settings });
  it('rejects malformed shapes without throwing', () => {
    for (const raw of [null, undefined, 42, 'null', '[]', '{"v":1}', wrap(null), wrap([]), wrap('x'),
      wrap({ ...defaultSettings(), stacks: null }), wrap({ ...defaultSettings(), ante: 'x' }),
      wrap({ ...defaultSettings(), open: null }), wrap({ ...defaultSettings(), bounty: null }),
      wrap({ ...defaultSettings(), payouts: ['0.5', '0.5'] }), wrap({ ...defaultSettings(), tableSize: '8' })]) {
      expect(() => deserializeSettings(raw)).not.toThrow();
      expect(deserializeSettings(raw), String(raw)).toBeNull();
    }
  });
});

describe('summarize', () => {
  it('labels HU, satellite, SNG and large fields', () => {
    const s = withFieldSize({ ...defaultSettings(), tableSize: 2 }, 12345);
    expect(summarize(s)).toBe('GGPoker · HU · PKO · 12,345 người');
    expect(summarize(withEventType(sitePreset('live'), 'satellite'))).toBe('Live · 9-max · Satellite · 1,000 người');
    expect(summarize({ ...sitePreset('stars'), eventType: 'sng' })).toBe('PokerStars · 9-max · Sit · 1,000 người');
  });
});
