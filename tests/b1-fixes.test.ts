// Regression tests for the QA round B-1 fixes (see qa/reports/B-1/fixer.md).
import { describe, it, expect } from 'vitest';
import {
  defaultPlayersLeft, defaultSettings, deserializeSettings, MAX_CUSTOM_PLACES, MAX_FIELD_SIZE, MAX_PASTE_CHARS, parsePayoutTable,
  presetPayouts, readStoredSettings, satellitePayouts, serializeSettings, SETTINGS_VERSION, sitePreset, smallFieldPayouts,
  syncAction, TournamentSettings, validateSettings, withCustomPayouts, withEventType, withFieldSize, withPayoutPreset, withStage,
  withTableSize, PAYOUT_CURVES, generatePayouts,
} from '../src/lib/tournament';
import { KeyValueStore, LEGACY_KEY, loadAccountCopy, migrateLegacyCopy, readLocalCopy, storageKey } from '../src/lib/settingsStorage';
import { ok, round, sum } from './helpers';

const sat = () => withEventType(defaultSettings(), 'satellite');

describe('R-1: invalid / huge satellite seats never crash', () => {
  it('NaN seats are stored for validation, the old table is kept', () => {
    const s = sat();
    const t = withPayoutPreset(s, 'satellite', NaN);
    expect(Number.isNaN(t.seats)).toBe(true);
    expect(t.payouts).toBe(s.payouts);
    expect(validateSettings(t)).toContain('Satellite phải có số ghế (seat) nguyên ≥ 1');
  });
  it('a huge seat count does not allocate (no OOM) and is reported', () => {
    const t0 = performance.now();
    const t = withPayoutPreset(sat(), 'satellite', 1e9);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(t.payouts.length).toBe(100);
    expect(validateSettings(t)).toContain('Số ghế satellite phải ít hơn số người chơi');
  });
  it('satellitePayouts guards NaN / Infinity', () => {
    expect(satellitePayouts(NaN)).toEqual([1]);
    expect(satellitePayouts(-3)).toEqual([1]);
    expect(satellitePayouts(Infinity).length).toBe(1);
  });
});

describe('R-2: no payout regeneration above MAX_FIELD_SIZE or for non-integers', () => {
  it('1e9 entries: instant, table kept, error reported', () => {
    const s = withPayoutPreset(defaultSettings(), 'top20');
    const t0 = performance.now();
    const t = withFieldSize(s, 1e9);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(t.payouts).toBe(s.payouts);
    expect(validateSettings(t).some((m) => m.startsWith('Số người chơi'))).toBe(true);
    expect(withFieldSize(s, 1000.5).payouts).toBe(s.payouts);
    expect(presetPayouts('top20', MAX_FIELD_SIZE + 1)).toBeNull();
  });
});

describe('payout paste parsing (T-1, T-2, T-3, P-4, P-5, R-7)', () => {
  it('single-line amounts with thousands separators', () => {
    expect(round(ok(parsePayoutTable('$1,200 $800 $500')).payouts)).toEqual([0.48, 0.32, 0.2]);
    expect(round(ok(parsePayoutTable('1,000 500 250')).payouts, 4)).toEqual([0.5714, 0.2857, 0.1429]);
    expect(round(ok(parsePayoutTable('50,30,20')).payouts)).toEqual([0.5, 0.3, 0.2]);
  });
  it('amounts of a million or more', () => {
    const r = ok(parsePayoutTable('1. $1,234,567\n2. $800,000\n3. $500,000'));
    expect(r.payouts[0]).toBeCloseTo(1234567 / 2534567, 12);
  });
  it('vi-VN amounts and decimal commas', () => {
    expect(round(ok(parsePayoutTable('1. 12.000.000 đ\n2. 6.000.000 đ\n3. 2.000.000 đ')).payouts)).toEqual([0.6, 0.3, 0.1]);
    expect(round(ok(parsePayoutTable('1. 1.200 VND\n2. 600 VND\n3. 200 VND')).payouts)).toEqual([0.6, 0.3, 0.1]);
    expect(round(ok(parsePayoutTable('50%\n30,5%\n19,5%')).payouts, 4)).toEqual([0.5, 0.305, 0.195]);
    expect(round(ok(parsePayoutTable('1.234,56\n1.000,00')).payouts, 6)).toEqual(round([1234.56 / 2234.56, 1000 / 2234.56]));
  });
  it('place ranges are expanded (hyphen and en dash)', () => {
    const r = ok(parsePayoutTable('1-2: 500\n3–5: 200'));
    expect(round(r.payouts, 6)).toEqual(round([500, 500, 200, 200, 200].map((x) => x / 1600)));
    expect(ok(parsePayoutTable('1st 30%\n2nd 20%\n3rd 15%\n4th-5th 10%\n6–9. 3.75%')).payouts.length).toBe(9);
  });
  it('non-contiguous or reversed places are errors, not silent misreads', () => {
    expect('error' in parsePayoutTable('1: 50%\n3: 30%')).toBe(true);
    expect('error' in parsePayoutTable('1: 50%\n2: 30%\n5-3: 5%')).toBe(true);
  });
  it('% tables summing below 100 warn; above 100 are errors', () => {
    const r = ok(parsePayoutTable('1. 20%\n2. 12.5%\n3. 9%'));
    expect(r.warning).toMatch(/chưa đủ 100%/);
    expect(ok(parsePayoutTable('1. 50%\n2. 30%\n3. 20%')).warning).toBeUndefined();
    expect('error' in parsePayoutTable('60%\n50%')).toBe(true);
  });
  it('caps: huge place ranges / too many lines / too much text are rejected without allocating', () => {
    const t0 = performance.now();
    expect(parsePayoutTable('1-1000000000: 1')).toEqual({ error: expect.stringMatching(/tối đa/) });
    expect(performance.now() - t0).toBeLessThan(50);
    expect('error' in parsePayoutTable(Array(MAX_CUSTOM_PLACES + 1).fill('1').join('\n'))).toBe(true);
    expect(ok(parsePayoutTable(Array(MAX_CUSTOM_PLACES).fill('1').join('\n'))).payouts.length).toBe(MAX_CUSTOM_PLACES);
    expect('error' in parsePayoutTable('1 '.repeat(MAX_PASTE_CHARS))).toBe(true);
  });
  it('fractions with a dot are not mistaken for a "1." place prefix', () => {
    expect(round(ok(parsePayoutTable('0.5\n0.3\n0.2')).payouts)).toEqual([0.5, 0.3, 0.2]);
  });
  it('custom tables longer than MAX_CUSTOM_PLACES do not validate', () => {
    const s = withCustomPayouts(withFieldSize(defaultSettings(), MAX_FIELD_SIZE), Array(MAX_CUSTOM_PLACES + 1).fill(1 / (MAX_CUSTOM_PLACES + 1)));
    expect(validateSettings(s).some((m) => m.includes('tối đa'))).toBe(true);
  });
});

describe('satellite seats (T-4, R-6, P-3)', () => {
  it('seats survive switching to a custom table', () => {
    const c = withPayoutPreset(sat(), 'custom');
    expect(c.seats).toBe(100);
    expect(validateSettings({ ...c, payouts: Array(10).fill(0.1) })).toEqual([]);
  });
  it('default seats follow the field size; user seats are kept', () => {
    const t = withFieldSize(sat(), 50);
    expect(t.seats).toBe(5);
    expect(t.payouts.length).toBe(5);
    expect(validateSettings(t)).toEqual([]);
    const u = withFieldSize(withPayoutPreset(sat(), 'satellite', 7), 50);
    expect(u.seats).toBe(7);
  });
  it('leaving a satellite drops seats even with a custom table', () => {
    const c = withEventType({ ...withPayoutPreset(sat(), 'custom'), payouts: [0.5, 0.5] }, 'freezeout');
    expect(c.seats).toBeUndefined();
    expect(validateSettings(c)).toEqual([]);
  });
});

describe('payout realism (P-1, P-2)', () => {
  const ft = (t: number[]) => sum(t.slice(0, 9));
  it('1st-place share shrinks with paid places (top15)', () => {
    const at = (n: number) => presetPayouts('top15', n)!;
    expect(at(100)[0]).toBeGreaterThanOrEqual(0.22);
    expect(at(100)[0]).toBeLessThanOrEqual(0.25);
    expect(at(1000)[0]).toBeGreaterThanOrEqual(0.14);
    expect(at(1000)[0]).toBeLessThanOrEqual(0.16);
    expect(at(10000)[0]).toBeGreaterThanOrEqual(0.11);
    expect(at(10000)[0]).toBeLessThanOrEqual(0.13);
    expect(ft(at(10000))).toBeGreaterThanOrEqual(0.36);
    expect(ft(at(10000))).toBeLessThanOrEqual(0.4);
  });
  it('every generated curve stays strictly decreasing and sums to 1 across field sizes', () => {
    for (const k of Object.keys(PAYOUT_CURVES) as (keyof typeof PAYOUT_CURVES)[]) {
      for (const n of [46, 47, 60, 99, 250, 777, 3000, 25000, MAX_FIELD_SIZE]) {
        const t = generatePayouts(n, PAYOUT_CURVES[k]);
        expect(Math.abs(sum(t) - 1), `${k} ${n}`).toBeLessThan(1e-9);
        expect(t.every((x, i) => i === 0 || x < t[i - 1]), `${k} ${n}`).toBe(true);
      }
    }
    expect(presetPayouts('winnerHeavy', 10000)![0]).toBeGreaterThan(presetPayouts('top15', 10000)![0]);
    expect(presetPayouts('flat', 10000)![0]).toBeLessThan(presetPayouts('top15', 10000)![0]);
  });
  it('standard small-field / SNG tables', () => {
    expect(presetPayouts('top15', 2)).toEqual([1]);
    expect(presetPayouts('top15', 3)).toEqual([1]);
    expect(presetPayouts('top15', 6)).toEqual([0.65, 0.35]);
    expect(presetPayouts('top10', 9)).toEqual([0.5, 0.3, 0.2]);
    expect(presetPayouts('top15', 18)).toEqual([0.4, 0.3, 0.2, 0.1]);
    expect(presetPayouts('winnerHeavy', 45)).toEqual([0.3, 0.2, 0.15, 0.12, 0.1, 0.08, 0.05]);
    expect(Math.abs(sum(smallFieldPayouts(45)) - 1)).toBeLessThan(1e-12);
  });
  it('Sit & Go: at most two tables', () => {
    const s = withEventType(sitePreset('stars'), 'sng');
    expect(s.fieldSize).toBe(9);
    expect(validateSettings(s)).toEqual([]);
    expect(validateSettings({ ...s, fieldSize: 19, payouts: presetPayouts('top15', 19)! })).toContain('Sit & Go chỉ 1–2 bàn: tối đa 18 người chơi');
    expect(validateSettings(withFieldSize(s, 18))).toEqual([]);
  });
});

describe('ICM inputs (P-6, P-7)', () => {
  it('stage defaults for players left', () => {
    const s = defaultSettings(); // 1000 entries, 150 paid, 8-max
    expect(withStage(s, 'early').playersLeft).toBe(1000);
    expect(withStage(s, 'nearBubble').playersLeft).toBe(165);
    expect(withStage(s, 'bubble').playersLeft).toBe(151);
    expect(withStage(s, 'ftBubble').playersLeft).toBe(9);
    expect(withStage(s, 'finalTable').playersLeft).toBe(8);
    expect(defaultPlayersLeft(withFieldSize(s, 6), 'finalTable')).toBe(6);
    expect(withStage(sat(), 'bubble').playersLeft).toBe(101);
    for (const st of ['early', 'mid', 'nearBubble', 'bubble', 'itm', 'ftBubble', 'finalTable'] as const) {
      expect(validateSettings(withStage(s, st)), st).toEqual([]);
    }
  });
  it('field size / payouts changes keep players left consistent', () => {
    const s = withStage(defaultSettings(), 'bubble');
    expect(withFieldSize(s, 100).playersLeft).toBe(16);
    expect(withCustomPayouts(s, [0.5, 0.3, 0.2]).playersLeft).toBe(4);
  });
  it('validation of players left, seats, stack depth and per-seat bounties', () => {
    const e = (p: Partial<TournamentSettings>) => validateSettings({ ...defaultSettings(), ...p });
    expect(e({ playersLeft: 1 })).toContain('Số người còn lại phải là số nguyên từ 2 đến số người chơi');
    expect(e({ playersLeft: 1001 })).toContain('Số người còn lại phải là số nguyên từ 2 đến số người chơi');
    expect(e({ playersLeft: 3, stacks: [10, 20, 30, 40] })).toContain('Số stack (4) nhiều hơn số người còn lại (3)');
    expect(e({ heroSeat: 9 })).toContain('Ghế của bạn phải từ 1 đến 8');
    expect(e({ stacks: [10, 20, 30], buttonSeat: 4 })).toContain('Ghế button phải từ 1 đến 3');
    expect(e({ avgStackBb: NaN })).toContain('Stack trung bình phải từ 1bb đến 1000bb');
    expect(e({ startingStackBb: 0 })).toContain('Stack khởi điểm phải từ 1bb đến 1000bb');
    expect(e({ stacks: [10, 20], bounties: [1, 2] })).toEqual([]);
    expect(e({ stacks: [10, 20], bounties: [1] })).toContain('Số bounty (1) phải bằng số stack (2)');
    expect(e({ bounties: [1, 0] })).toContain('Bounty từng ghế phải là số lớn hơn 0 (đơn vị: bounty khởi điểm)');
    expect(e({ eventType: 'freezeout', bounty: undefined, bounties: [1, 1] })).toContain('Bounty từng ghế chỉ dùng cho giải PKO/KO');
  });
  it('leaving a bounty event drops per-seat bounties; smaller table clamps seats', () => {
    expect(withEventType({ ...defaultSettings(), bounties: [1, 2] }, 'freezeout').bounties).toBeUndefined();
    const t = withTableSize({ ...defaultSettings(), heroSeat: 8, buttonSeat: 7 }, 6);
    expect([t.heroSeat, t.buttonSeat]).toEqual([6, 6]);
    expect(validateSettings(t)).toEqual([]);
  });
});

describe('ante cap (P-9), preset keys (R-8), rebuy vs re-entry (P-11)', () => {
  it('classic ante is capped at 0.5bb per player', () => {
    const e = (amount: number) => validateSettings({ ...defaultSettings(), ante: { type: 'classic', amount } });
    expect(e(0.5)).toEqual([]);
    expect(e(0.6)).toContain('Ante cổ điển (mỗi người) không quá 0.5bb');
    expect(validateSettings({ ...defaultSettings(), ante: { type: 'bb', amount: 1.5 } })).toEqual([]);
  });
  it('prototype keys are not payout preset ids', () => {
    for (const k of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(validateSettings({ ...defaultSettings(), payoutPreset: k as never })).toContain('Kiểu trả thưởng không hợp lệ');
      expect(deserializeSettings({ v: SETTINGS_VERSION, updatedAt: 1, settings: { ...defaultSettings(), payoutPreset: k } })).toBeNull();
      expect(deserializeSettings({ v: 1, settings: { ...defaultSettings(), payoutPreset: k } })).toBeNull();
    }
  });
  it('rebuy is a separate event type', () => {
    expect(validateSettings(withEventType(defaultSettings(), 'rebuy'))).toEqual([]);
  });
});

describe('serialization v2 (F-1) and migration from v1', () => {
  it('generated tables are not stored; 100k-entry settings stay tiny and round-trip', () => {
    const s = withFieldSize(withPayoutPreset(defaultSettings(), 'top20'), MAX_FIELD_SIZE);
    const json = JSON.stringify(serializeSettings(s, 123));
    expect(json.length).toBeLessThan(2000);
    expect(JSON.parse(json).settings.payouts).toBeUndefined();
    expect(deserializeSettings(json)).toEqual(s);
  });
  it('custom tables are stored rounded to 8 significant digits and still validate', () => {
    const r = ok(parsePayoutTable(Array.from({ length: 3000 }, (_, i) => String(3000 - i)).join('\n')));
    const s = withCustomPayouts(withFieldSize(defaultSettings(), 10000), r.payouts);
    const back = deserializeSettings(serializeSettings(s))!;
    expect(back).not.toBeNull();
    expect(back.payouts.every((x, i) => Math.abs(x - s.payouts[i]) <= 1e-7 * s.payouts[i])).toBe(true);
    expect(validateSettings(back)).toEqual([]);
  });
  it('readStoredSettings tells none / ok (with updatedAt) / future / invalid apart', () => {
    expect(readStoredSettings(null)).toEqual({ kind: 'none' });
    expect(readStoredSettings(serializeSettings(defaultSettings(), 42))).toMatchObject({ kind: 'ok', updatedAt: 42 });
    expect(readStoredSettings({ v: SETTINGS_VERSION + 1, settings: {} })).toEqual({ kind: 'future', version: SETTINGS_VERSION + 1 });
    expect(readStoredSettings('not json')).toEqual({ kind: 'invalid' });
    expect(readStoredSettings({ v: SETTINGS_VERSION, settings: {} })).toEqual({ kind: 'invalid' });
  });
  it('old v1 envelopes still load: new fields get defaults, generated tables use the current formula', () => {
    const { playersLeft: _p, startingStackBb: _s, avgStackBb: _a, heroSeat: _h, buttonSeat: _b, ...v1 } = defaultSettings();
    const old = { ...v1, payouts: [0.5, 0.3, 0.2], fieldSize: 1000 }; // whatever the old formula stored
    const r = readStoredSettings(JSON.stringify({ v: 1, settings: old }));
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.updatedAt).toBe(0);
    expect(r.settings).toEqual(defaultSettings());
    // a v1 custom table is kept as stored
    const c = readStoredSettings({ v: 1, settings: { ...v1, payoutPreset: 'custom', payouts: [0.6, 0.4] } });
    expect(c.kind === 'ok' && c.settings.payouts).toEqual([0.6, 0.4]);
    // v1 satellite
    const { seats, payouts, ...satRest } = sat();
    const sv = readStoredSettings({ v: 1, settings: { ...satRest, seats, payouts } });
    expect(sv.kind === 'ok' && sv.settings.seats).toBe(100);
  });
});

describe('sync decision (R-3, R-4, R-5)', () => {
  const okAt = (updatedAt: number) => ({ kind: 'ok' as const, settings: defaultSettings(), updatedAt });
  it('newer copy wins; unreadable or future remote rows are never overwritten automatically', () => {
    expect(syncAction(okAt(10), okAt(20))).toBe('pull');
    expect(syncAction(okAt(20), okAt(10))).toBe('push');
    expect(syncAction(okAt(10), okAt(10))).toBe('none');
    expect(syncAction({ kind: 'none' }, okAt(0))).toBe('pull');
    expect(syncAction(okAt(5), { kind: 'none' })).toBe('push');
    expect(syncAction({ kind: 'none' }, { kind: 'none' })).toBe('none');
    expect(syncAction(okAt(5), { kind: 'future', version: 9 })).toBe('blocked');
    expect(syncAction(okAt(5), { kind: 'invalid' })).toBe('blocked');
  });
});

describe('local copies per owner (account switch)', () => {
  const memStore = (init: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } => {
    const data = new Map(Object.entries(init));
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => { data.set(k, v); },
      removeItem: (k) => { data.delete(k); },
    };
  };
  const copy = (updatedAt: number, s: TournamentSettings = defaultSettings()) => JSON.stringify(serializeSettings(s, updatedAt));
  const stars = sitePreset('stars');

  it('keys: one per account, one for signed-out edits', () => {
    expect(storageKey('u1')).toBe('gto.tournamentSettings:u1');
    expect(storageKey(null)).toBe('gto.tournamentSettings:anon');
  });
  it('first sign-in adopts (moves) the signed-out copy; newer wins against the account copy', () => {
    const store = memStore({ [storageKey(null)]: copy(20, stars) });
    const local = loadAccountCopy(store, 'U');
    expect(local).toMatchObject({ kind: 'ok', updatedAt: 20, settings: stars });
    expect(store.getItem(storageKey(null))).toBeNull();
    expect(readLocalCopy(store, 'U')).toMatchObject({ kind: 'ok', updatedAt: 20 });
    expect(syncAction(local, { kind: 'ok', settings: defaultSettings(), updatedAt: 10 })).toBe('push');
    expect(syncAction(local, { kind: 'none' })).toBe('push');
    expect(syncAction(local, { kind: 'ok', settings: defaultSettings(), updatedAt: 30 })).toBe('pull');
  });
  it("an account's own copy wins over the signed-out copy, which is left alone", () => {
    const store = memStore({ [storageKey('U')]: copy(5), [storageKey(null)]: copy(50, stars) });
    expect(loadAccountCopy(store, 'U')).toMatchObject({ kind: 'ok', updatedAt: 5, settings: defaultSettings() });
    expect(readLocalCopy(store, null)).toMatchObject({ kind: 'ok', updatedAt: 50 });
  });
  it("another account's copy is never seen, so never pushed: pull the account copy, else nothing", () => {
    const store = memStore({ [storageKey('V')]: copy(99, stars) });
    const local = loadAccountCopy(store, 'U');
    expect(local).toEqual({ kind: 'none' });
    expect(syncAction(local, { kind: 'none' })).toBe('none');
    expect(syncAction(local, { kind: 'ok', settings: defaultSettings(), updatedAt: 1 })).toBe('pull');
    expect(syncAction(local, { kind: 'future', version: 9 })).toBe('blocked');
    expect(syncAction(local, { kind: 'invalid' })).toBe('blocked');
    expect(readLocalCopy(store, 'V')).toMatchObject({ kind: 'ok', updatedAt: 99 });
  });
  it('a copy adopted by one account is gone for the next account', () => {
    const store = memStore({ [storageKey(null)]: copy(20, stars) });
    loadAccountCopy(store, 'U');
    expect(loadAccountCopy(store, 'V')).toEqual({ kind: 'none' });
  });
  it('legacy unkeyed copy migrates once: by its ownerId, else as the signed-out copy', () => {
    const legacyOwned = JSON.stringify({ ...serializeSettings(stars, 7), ownerId: 'u1' });
    const a = memStore({ [LEGACY_KEY]: legacyOwned });
    migrateLegacyCopy(a);
    expect(a.getItem(LEGACY_KEY)).toBeNull();
    expect(readLocalCopy(a, 'u1')).toMatchObject({ kind: 'ok', updatedAt: 7, settings: stars });
    expect(readLocalCopy(a, null)).toEqual({ kind: 'none' });
    expect(loadAccountCopy(a, 'u2')).toEqual({ kind: 'none' }); // never handed to another account

    const b = memStore({ [LEGACY_KEY]: copy(7, stars) });
    migrateLegacyCopy(b);
    expect(readLocalCopy(b, null)).toMatchObject({ kind: 'ok', updatedAt: 7 });

    // an existing per-owner copy is not overwritten; unreadable legacy data reads as invalid (→ defaults)
    const c = memStore({ [LEGACY_KEY]: copy(1, stars), [storageKey(null)]: copy(2) });
    migrateLegacyCopy(c);
    expect(readLocalCopy(c, null)).toMatchObject({ kind: 'ok', updatedAt: 2, settings: defaultSettings() });
    const d = memStore({ [LEGACY_KEY]: 'not json' });
    migrateLegacyCopy(d);
    expect(d.getItem(LEGACY_KEY)).toBeNull();
    expect(readLocalCopy(d, null)).toEqual({ kind: 'invalid' });
  });
});
