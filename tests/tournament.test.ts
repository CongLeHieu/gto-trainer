import { describe, it, expect } from 'vitest';
import {
  defaultSettings, sitePreset, SITE_PRESETS, PAYOUT_CURVES, generatePayouts, presetPayouts, paidPlaces, satellitePayouts,
  parsePayoutTable, validateSettings, serializeSettings, deserializeSettings, withEventType, withPayoutPreset, withFieldSize,
  TournamentSettings, PayoutPresetId,
} from '../src/lib/tournament';

import { nonIncreasing, sum } from './helpers';

describe('tournament site presets (GG, Stars, WPT, live)', () => {
  it('default (nothing saved) is a GG table, 8-max, BB ante 1bb, as a freezeout; the GG preset stays a PKO (UX-3b)', () => {
    const s = defaultSettings();
    expect(s.site).toBe('gg');
    expect(s.tableSize).toBe(8);
    expect(s.ante).toEqual({ type: 'bb', amount: 1 });
    expect(s.eventType).toBe('freezeout');
    expect(s.bounty).toBeUndefined();
    expect(validateSettings(s)).toEqual([]);
    expect(sitePreset('gg')).toEqual({ ...s, eventType: 'pko', bounty: { share: 0.5, progressive: 0.5 } });
    // settings saved as a PKO (by the default of older versions too) are read back as they are
    expect(deserializeSettings(serializeSettings(sitePreset('gg'), 1))).toEqual(sitePreset('gg'));
  });

  it('every site preset is valid and independent (no shared mutable objects)', () => {
    for (const id of SITE_PRESETS) {
      const s = sitePreset(id);
      expect(validateSettings(s), id).toEqual([]);
      expect(s.site).toBe(id);
    }
    const a = sitePreset('gg');
    a.ante.amount = 2;
    a.bounty!.share = 0.9;
    expect(sitePreset('gg').ante.amount).toBe(1);
    expect(sitePreset('gg').bounty!.share).toBe(0.5);
    expect(sitePreset('wpt').ante.type).toBe('classic');
  });

  it('every payout preset sums to 1, is non-increasing, positive, for many field sizes', () => {
    const presets: PayoutPresetId[] = ['top10', 'top12_5', 'top15', 'top20', 'winnerHeavy', 'flat', 'satellite'];
    for (const p of presets) for (const n of [2, 3, 6, 9, 18, 45, 100, 500, 1000, 5000, 10000]) {
      const t = presetPayouts(p, n)!;
      expect(Math.abs(sum(t) - 1)).toBeLessThan(1e-9);
      expect(nonIncreasing(t)).toBe(true);
      expect(t.every((x) => x > 0)).toBe(true);
      expect(t.length).toBeLessThanOrEqual(n);
      expect(validateSettings(withPayoutPreset(withFieldSize(sitePreset('gg'), n), p)), `${p} ${n}`).toEqual([]);
    }
    expect(presetPayouts('custom', 100)).toBeNull();
  });

  it('GG-style 15% for 1000 entries: 150 paid, winner 15–20%, min-cash 1.5–2x buy-in', () => {
    const t = generatePayouts(1000, PAYOUT_CURVES.top15);
    expect(t.length).toBe(150);
    expect(t[0]).toBeGreaterThan(0.15);
    expect(t[0]).toBeLessThan(0.2);
    const minCashMultiple = t[t.length - 1] * 1000;
    expect(minCashMultiple).toBeGreaterThanOrEqual(1.5);
    expect(minCashMultiple).toBeLessThanOrEqual(2);
    expect(t[1] / t[0]).toBeGreaterThan(0.5); // 2nd is a sizeable fraction of 1st
  });

  it('ITM fractions, winner-heavy vs flat', () => {
    expect(paidPlaces(1000, 0.1)).toBe(100);
    expect(paidPlaces(1000, 0.125)).toBe(125);
    expect(paidPlaces(1000, 0.2)).toBe(200);
    expect(paidPlaces(9, 0.15)).toBe(3);
    expect(paidPlaces(2, 0.15)).toBe(1);
    const heavy = presetPayouts('winnerHeavy', 1000)!;
    const flat = presetPayouts('flat', 1000)!;
    const std = presetPayouts('top15', 1000)!;
    expect(heavy[0]).toBeGreaterThan(std[0]);
    expect(flat[0]).toBeLessThan(std[0]);
    // 9-handed SNG ≈ 50/30/20
    const sng = presetPayouts('top15', 9)!;
    expect(sng.length).toBe(3);
    expect(sng[0]).toBeGreaterThan(0.45);
    expect(sng[0]).toBeLessThan(0.6);
  });

  it('satellite seats are equal prizes', () => {
    expect(satellitePayouts(4)).toEqual([0.25, 0.25, 0.25, 0.25]);
    const s = withEventType(sitePreset('gg'), 'satellite');
    expect(s.payoutPreset).toBe('satellite');
    expect(s.seats).toBe(100);
    expect(s.payouts.length).toBe(100);
    expect(s.bounty).toBeUndefined();
    expect(validateSettings(s)).toEqual([]);
    const back = withEventType(s, 'freezeout');
    expect(back.payoutPreset).toBe('top15');
    expect(back.seats).toBeUndefined();
  });

  it('field size change regenerates preset tables but keeps custom tables', () => {
    const s = withFieldSize(sitePreset('gg'), 100);
    expect(s.payouts.length).toBe(15);
    const c = { ...withPayoutPreset(s, 'custom'), payouts: [0.5, 0.3, 0.2] };
    expect(withFieldSize(c, 500).payouts).toEqual([0.5, 0.3, 0.2]);
  });
});

describe('custom payout paste', () => {
  it('percentages, fractions and amounts', () => {
    const p = parsePayoutTable('1. 50%\n2. 30%\n3. 20%');
    expect('payouts' in p && p.payouts).toEqual([0.5, 0.3, 0.2]);
    const f = parsePayoutTable('0.5, 0.3, 0.2');
    expect('payouts' in f && f.payouts).toEqual([0.5, 0.3, 0.2]);
    const a = parsePayoutTable('1: $1,200\n2: $600\n3: $200');
    expect('payouts' in a && a.payouts.map((x) => +x.toFixed(6))).toEqual([0.6, 0.3, 0.1]);
    if ('payouts' in a) expect(Math.abs(sum(a.payouts) - 1)).toBeLessThan(1e-12);
  });
  it('rejects junk with Vietnamese errors', () => {
    expect(parsePayoutTable('')).toEqual({ error: 'Bảng trả thưởng trống' });
    expect('error' in parsePayoutTable('abc\n50')).toBe(true);
    expect(parsePayoutTable('50 0 50')).toEqual({ error: 'Mỗi giải thưởng phải lớn hơn 0' });
  });
});

describe('validation', () => {
  const errs = (patch: Partial<TournamentSettings>) => validateSettings({ ...sitePreset('gg'), ...patch });

  it('payouts must sum to 1 within 1e-6', () => {
    expect(errs({ payouts: [0.5, 0.3, 0.2 + 5e-7] })).toEqual([]);
    const e = errs({ payouts: [0.5, 0.3, 0.21] });
    expect(e.some((m) => m.includes('Tổng giải thưởng phải bằng 100%'))).toBe(true);
    expect(errs({ payouts: [] })).toContain('Bảng trả thưởng trống');
    expect(errs({ payouts: [0.2, 0.8] })).toContain('Giải thưởng phải giảm dần theo thứ hạng');
    expect(errs({ fieldSize: 2, payouts: [0.5, 0.3, 0.2] })).toContain('Số giải trả thưởng không được nhiều hơn số người chơi');
  });

  it('table size vs stacks', () => {
    expect(errs({ stacks: [20, 30, 40] })).toEqual([]);
    expect(errs({ tableSize: 6, stacks: [10, 10, 10, 10, 10, 10, 10] })).toContain('Số stack (7) nhiều hơn số ghế của bàn (6)');
    expect(errs({ stacks: [10, -1] })).toContain('Mỗi stack phải là số bb lớn hơn 0');
    expect(errs({ tableSize: 5 as never })).toContain('Số ghế mỗi bàn phải là 2, 6, 7, 8 hoặc 9');
  });

  it('bounty ≥ 0', () => {
    expect(errs({ bounty: { share: -0.1, progressive: 0.5 } })).toContain('Tỉ lệ bounty phải ≥ 0');
    expect(errs({ bounty: { share: 0, progressive: 0.5 } })).toEqual([]);
    expect(errs({ bounty: undefined })).toContain('Giải PKO/KO cần thiết lập bounty');
    expect(errs({ eventType: 'freezeout', bounty: undefined })).toEqual([]);
  });

  it('ante, field size, open size', () => {
    expect(errs({ ante: { type: 'none', amount: 1 } })).toContain('Không ante thì mức ante phải bằng 0');
    expect(errs({ ante: { type: 'bb', amount: -1 } })).toContain('Ante phải là số ≥ 0');
    expect(errs({ ante: { type: 'classic', amount: 0.125 } })).toEqual([]);
    expect(errs({ fieldSize: 1.5 }).some((m) => m.startsWith('Số người chơi'))).toBe(true);
    expect(errs({ open: { openBb: 1, sb: 'raiseOnly' } })).toContain('Open size phải từ 2bb đến 5bb');
  });
});

describe('serialization', () => {
  it('round-trips every preset and edited settings', () => {
    const cases: TournamentSettings[] = SITE_PRESETS.map(sitePreset);
    cases.push({ ...withEventType(withFieldSize(sitePreset('gg'), 45), 'satellite'), stacks: [12.5, 30, 8], stage: 'bubble' });
    cases.push({ ...withPayoutPreset(sitePreset('gg'), 'custom'), payouts: [0.6, 0.4], tableSize: 2 });
    for (const s of cases) {
      expect(deserializeSettings(JSON.stringify(serializeSettings(s)))).toEqual(s); // localStorage string
      expect(deserializeSettings(serializeSettings(s))).toEqual(s); // jsonb from Supabase
    }
  });
  it('rejects malformed or invalid data', () => {
    expect(deserializeSettings('not json')).toBeNull();
    expect(deserializeSettings(null)).toBeNull();
    expect(deserializeSettings(JSON.stringify({ v: 999, settings: sitePreset('gg') }))).toBeNull();
    expect(deserializeSettings(JSON.stringify({ v: 1, settings: { ...sitePreset('gg'), payouts: [0.9] } }))).toBeNull();
    expect(deserializeSettings({ v: 1, settings: { ...sitePreset('gg'), ante: null } })).toBeNull();
  });
});
