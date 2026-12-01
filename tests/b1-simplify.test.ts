// Regression tests for the B-1 /simplify cleanups (qa/reports/B-1/simplify.md).
import { describe, it, expect } from 'vitest';
import {
  ANTE_DEFAULTS, ANTE_MAX, defaultSettings, FIELD_SIZE_ERROR, presetPayouts, readStoredSettings, SB_LABELS, serializeSettings,
  SETTINGS_VERSION, validateSettings, validField, withCustomPayouts, withFieldSize, withPayoutPreset,
} from '../src/lib/tournament';

describe('presetPayouts memoization', () => {
  it('returns the same frozen table for the same (preset, fieldSize, seats)', () => {
    const a = presetPayouts('top20', 54321)!;
    expect(presetPayouts('top20', 54321)).toBe(a);
    expect(Object.isFrozen(a)).toBe(true);
    expect(presetPayouts('top15', 54321)).not.toBe(a);
    expect(presetPayouts('satellite', 100, 7)).not.toBe(presetPayouts('satellite', 100, 8));
    expect(presetPayouts('satellite', 100, 100)).toBeNull(); // invalid inputs are not cached as tables
  });
  it('settings built from a cached table can still be edited (copies, never in place)', () => {
    const s = withFieldSize(defaultSettings(), 2000);
    const c = withCustomPayouts(s, [0.6, 0.4]);
    expect(c.payouts).toEqual([0.6, 0.4]);
    expect(presetPayouts(s.payoutPreset, 2000)).toBe(s.payouts);
  });
});

describe('serializeSettings returns the envelope object', () => {
  it('is jsonb-ready and round-trips as an object or a string', () => {
    const s = withPayoutPreset(defaultSettings(), 'top20');
    const env = serializeSettings(s, 5);
    expect(env).toMatchObject({ v: SETTINGS_VERSION, updatedAt: 5 });
    expect(env.settings).not.toHaveProperty('payouts');
    expect(env).not.toHaveProperty('ownerId');
    expect(readStoredSettings(env)).toEqual({ kind: 'ok', settings: s, updatedAt: 5 });
    expect(readStoredSettings(JSON.stringify(env))).toEqual({ kind: 'ok', settings: s, updatedAt: 5 });
  });
  it('a legacy ownerId field is ignored when reading', () => {
    const env = { ...serializeSettings(defaultSettings(), 3), ownerId: 'u1' };
    expect(readStoredSettings(env)).toEqual({ kind: 'ok', settings: defaultSettings(), updatedAt: 3 });
  });
});

describe('readStoredSettings: v1 migrate → regenerate → validate once', () => {
  const { playersLeft: _p, startingStackBb: _s, avgStackBb: _a, heroSeat: _h, buttonSeat: _b, ...v1 } = defaultSettings();
  it('a v1 generated table is replaced and playersLeft follows the regenerated table', () => {
    const r = readStoredSettings({ v: 1, settings: { ...v1, payouts: [0.7, 0.3] } });
    expect(r).toEqual({ kind: 'ok', settings: defaultSettings(), updatedAt: 0 });
  });
  it('a v1 generated table that was not a valid table is still rejected', () => {
    expect(readStoredSettings({ v: 1, settings: { ...v1, payouts: [0.9] } })).toEqual({ kind: 'invalid' });
    expect(readStoredSettings({ v: 1, settings: { ...v1, payouts: [0.3, 0.7] } })).toEqual({ kind: 'invalid' });
    expect(readStoredSettings({ v: 1, settings: { ...v1, payouts: 'x' } })).toEqual({ kind: 'invalid' });
  });
});

describe('shared limits used by the validator and the drawer', () => {
  it('ante defaults are valid and the caps match the validator', () => {
    for (const type of ['bb', 'classic', 'none'] as const) {
      const at = (amount: number) => validateSettings({ ...defaultSettings(), ante: { type, amount } });
      expect(at(ANTE_DEFAULTS[type])).toEqual([]);
      expect(at(ANTE_MAX[type])).toEqual([]);
      if (type !== 'none') expect(at(ANTE_MAX[type] + 0.01)).not.toEqual([]);
    }
  });
  it('every SB strategy label is a valid strategy; others are rejected', () => {
    for (const sb of Object.keys(SB_LABELS)) {
      expect(validateSettings({ ...defaultSettings(), open: { openBb: 2, sb: sb as never } })).toEqual([]);
    }
    expect(validateSettings({ ...defaultSettings(), open: { openBb: 2, sb: 'toString' as never } })).toContain('Chiến lược SB không hợp lệ');
  });
  it('validField / FIELD_SIZE_ERROR match validateSettings', () => {
    for (const n of [1, 2, 2.5, 100000, 100001, NaN]) {
      expect(validField(n)).toBe(!validateSettings({ ...defaultSettings(), fieldSize: n }).includes(FIELD_SIZE_ERROR));
    }
  });
});

describe('single-pass payout validation keeps every message', () => {
  const v = (payouts: unknown) => validateSettings({ ...defaultSettings(), payouts: payouts as number[] });
  it('reports each problem', () => {
    expect(v([])).toContain('Bảng trả thưởng trống');
    expect(v([0.5, -0.5, 1])).toContain('Mỗi giải thưởng phải là số lớn hơn 0');
    expect(v([0.3, 0.3])).toContain('Tổng giải thưởng phải bằng 100% (hiện tại 60.0000%)');
    const both = v([0.2, 0.5]);
    expect(both).toContain('Giải thưởng phải giảm dần theo thứ hạng');
    expect(both.some((e) => e.startsWith('Tổng giải thưởng'))).toBe(true);
    expect(validateSettings({ ...defaultSettings(), fieldSize: 9, payoutPreset: 'custom', payouts: Array(10).fill(0.1) }))
      .toContain('Số giải trả thưởng không được nhiều hơn số người chơi');
  });
});
