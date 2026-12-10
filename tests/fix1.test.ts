// FIX-1 (docs/BACKLOG.md): regression tests for the range string round trip (B-7), strict frequencies (B-8), the dead
// worker replaced (B-11), shipped Nash charts winning over stored copies (B-19), the Preflop Study facing-node defaults
// (B-63) and the grid footer copy (P3-1b P-6).
import { describe, it, expect } from 'vitest';
import { emptyRange, HAND_BY_LABEL, parseRange, rangeToString } from '../src/lib/hands';
import { createWorkerClient } from '../src/lib/workerClient';
import { chartKey, isShipped, SHIPPED_KEYS, SHIPPED_SETUPS } from '../src/lib/nashChart';
import { CHART_STORAGE_KEY, storedCharts, storeChart } from '../src/lib/chartStorage';
import { encodeChartFile } from '../src/lib/nashChart';
import type { KeyValueStore } from '../src/lib/settingsStorage';
import { facingHeroNote, gridFooterText, preflopNode, PreflopNodeKind, settingsHeroPosition } from '../src/lib/preflopStudy';
import { defaultSettings } from '../src/lib/tournament';
import { nonShippedChart, shippedChart } from './helpers';

const AA = HAND_BY_LABEL.get('AA')!.index;
const withAA = (f: number) => { const r = emptyRange(); r[AA] = f; return r; };

describe('B-7: rangeToString keeps small frequencies', () => {
  it('the 4-decimal branch is clamped to 0.0049, so export → import → export is a fixed point (FIX-1 T-2)', () => {
    expect(rangeToString(withAA(0.00495))).toBe('AA:0.0049');
    expect(rangeToString(withAA(0.004999))).toBe('AA:0.0049');
    expect(rangeToString(parseRange('AA:0.0049'))).toBe('AA:0.0049');
  });

  it('exact strings: label only ≥ 0.999, 2 decimals unless they read 0.00, else up to 4 (floor 0.0001)', () => {
    expect(rangeToString(withAA(1))).toBe('AA');
    expect(rangeToString(withAA(0.999))).toBe('AA');
    expect(rangeToString(withAA(0.996))).toBe('AA:1.00');
    expect(rangeToString(withAA(0.25))).toBe('AA:0.25');
    expect(rangeToString(withAA(0.005))).toBe('AA:0.01');
    expect(rangeToString(withAA(0.0049))).toBe('AA:0.0049');
    expect(rangeToString(withAA(0.004))).toBe('AA:0.004');
    expect(rangeToString(withAA(0.00004))).toBe('AA:0.0001');
    expect(rangeToString(withAA(0))).toBe('');
  });

  it('round trip keeps every non-zero class (within 0.005, or 0.0001 below 0.005)', () => {
    for (const f of [0.00004, 0.004, 0.0049, 0.005, 0.25, 0.996]) {
      const back = parseRange(rangeToString(withAA(f)))[AA];
      expect(back).toBeGreaterThan(0);
      expect(Math.abs(back - f)).toBeLessThanOrEqual(f >= 0.005 ? 0.005 : 0.0001 + 1e-12);
    }
  });
});

describe('B-8: parseFreq accepts plain decimals only', () => {
  it('valid frequencies', () => {
    const cases: [string, number][] = [['0.5', 0.5], ['.5', 0.5], ['1', 1], ['1.', 1], ['50%', 0.5], ['12.5%', 0.125], ['0', 0], ['100%', 1]];
    for (const [s, v] of cases) expect(parseRange(`AA:${s}`)[AA]).toBeCloseTo(v, 12);
    expect(parseRange('AA:0')[AA]).toBe(0); // clears the class, as before
    expect(parseRange('AA : 50 %')[AA]).toBe(0.5); // spaces still normalised
  });

  it('rejects hex / binary / octal / exponents / Infinity / signs / junk with the Vietnamese error', () => {
    for (const s of ['0x1', '0b1', '0o1', '1e0', '1e-1', 'Infinity', '+0.5', '-0', '0.5.5', '%', '50%%', '', '1.5', '101%']) {
      expect(() => parseRange(`AA:${s}`), s).toThrow(/^Tần suất không hợp lệ trong AA:/);
    }
  });
});

/** Worker stand-in: records posted messages, plays replies / errors, counts terminate calls. */
class FakeWorker {
  static all: FakeWorker[] = [];
  posted: { id: number; [k: string]: unknown }[] = [];
  terminated = 0;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: { id: number }) { this.posted.push(m); }
  terminate() { this.terminated++; }
  reply(id: number, result: unknown) { this.onmessage!({ data: { id, result } }); }
  fireError(message = 'boom') { this.onerror!({ message, preventDefault: () => {} }); }
}

describe('B-11: a crashed worker is replaced', () => {
  const client = () => {
    FakeWorker.all = [];
    let spawns = 0;
    const c = createWorkerClient<{ x: number }, number>(() => { spawns++; return new FakeWorker() as unknown as Worker; });
    return { c, spawns: () => spawns };
  };

  it('onerror: pending rejects, the worker is terminated once, the next request spawns a fresh one that settles', async () => {
    const { c, spawns } = client();
    const a = c.request({ x: 1 });
    const old = FakeWorker.all[0];
    old.fireError();
    await expect(a).rejects.toThrow('Worker lỗi: boom');
    expect(old.terminated).toBe(1);
    const b = c.request({ x: 2 });
    expect(spawns()).toBe(2);
    const fresh = FakeWorker.all[1];
    expect(fresh.posted).toEqual([{ x: 2, id: 2 }]);
    // Late events of the old worker change nothing.
    old.reply(2, 999);
    old.fireError('late');
    old.onmessageerror!();
    expect(old.terminated).toBe(1);
    expect(fresh.terminated).toBe(0);
    fresh.reply(2, 20);
    await expect(b).resolves.toBe(20);
  });

  it('onmessageerror also replaces the worker', async () => {
    const { c, spawns } = client();
    const a = c.request({ x: 1 });
    FakeWorker.all[0].onmessageerror!();
    await expect(a).rejects.toThrow('Worker lỗi: không đọc được dữ liệu trả về');
    expect(FakeWorker.all[0].terminated).toBe(1);
    const b = c.request({ x: 2 });
    expect(spawns()).toBe(2);
    FakeWorker.all[1].reply(2, 5);
    await expect(b).resolves.toBe(5);
  });

  it('after an abort the replaced worker\'s late reply is ignored; the re-sent request settles from the fresh one', async () => {
    const { c } = client();
    const ctl = new AbortController();
    const a = c.request({ x: 1 }, { signal: ctl.signal });
    const b = c.request({ x: 2 });
    ctl.abort(new Error('stop'));
    await expect(a).rejects.toThrow('stop');
    const [old, fresh] = FakeWorker.all;
    old.reply(2, 999);
    fresh.reply(2, 20);
    await expect(b).resolves.toBe(20);
  });
});

/** In-memory KeyValueStore. */
const mem = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } satisfies KeyValueStore & { m: Map<string, string> };
};

describe('B-19: shipped charts always win over stored copies', () => {
  const shipped = shippedChart('8|bb|1');
  const handStore = (s: ReturnType<typeof mem>, entries: { key: string; file: unknown }[]) => s.setItem(CHART_STORAGE_KEY, JSON.stringify(entries));

  it('SHIPPED_KEYS holds every shipped setup; isShipped uses it', () => {
    expect(SHIPPED_KEYS.size).toBe(SHIPPED_SETUPS.length);
    for (const s of SHIPPED_SETUPS) expect(SHIPPED_KEYS.has(chartKey(s))).toBe(true);
    expect(isShipped({ n: 6, ante: { type: 'bb', amount: 0.5 } })).toBe(false);
    expect(isShipped({ n: 8, ante: { type: 'bb', amount: 1 } })).toBe(true);
  });

  it('a shipped key stored by hand is not read back', () => {
    const s = mem();
    handStore(s, [{ key: '8|bb|1', file: encodeChartFile(shipped) }]);
    expect(storedCharts(s)('8|bb|1')).toBeUndefined();
  });

  it('storeChart of a shipped chart leaves storage unchanged', () => {
    const s = mem();
    storeChart(shipped, s);
    expect(s.m.has(CHART_STORAGE_KEY)).toBe(false);
    const c = nonShippedChart();
    storeChart(c, s);
    const before = s.getItem(CHART_STORAGE_KEY);
    storeChart(shipped, s);
    expect(s.getItem(CHART_STORAGE_KEY)).toBe(before);
  });

  it('a write drops a hand-stored shipped entry; non-shipped keys behave as before', () => {
    const s = mem();
    handStore(s, [{ key: '8|bb|1', file: encodeChartFile(shipped) }]);
    const c = nonShippedChart();
    storeChart(c, s);
    const keys = JSON.parse(s.getItem(CHART_STORAGE_KEY)!).map((e: { key: string }) => e.key);
    expect(keys).toEqual(['6|bb|0.5']);
    expect(storedCharts(s)('6|bb|0.5')).toEqual(c);
  });
});

describe('B-63: Preflop Study facing-node defaults', () => {
  const node = (n: number, kind: PreflopNodeKind, heroFromBb: number | null, heroDefault: number) =>
    preflopNode(n, { kind, heroFromBb, openerFromBb: null }, heroDefault);

  it('8-max: a UTG hero (settings or picked) faces as the BB — vs the BTN raise, vs the SB jam', () => {
    for (const [fromBb, def] of [[null, 0], [7, 5]] as [number | null, number][]) {
      expect(node(8, 'vsRaise', fromBb, def)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 });
      expect(node(8, 'vsJam', fromBb, def)).toEqual({ kind: 'vsJam', hero: 7, opener: 6 });
      expect(node(8, 'rfi', fromBb, def)).toEqual({ kind: 'rfi', hero: 0, opener: 0 }); // RFI keeps UTG
    }
  });

  it('other heroes are kept: BTN vs CO, CO vs HJ; the default settings hero (seat 1) is the BTN', () => {
    expect(settingsHeroPosition(defaultSettings(), 8)).toBe(5);
    expect(node(8, 'vsRaise', null, 5)).toEqual({ kind: 'vsRaise', hero: 5, opener: 4 });
    expect(node(8, 'vsJam', null, 5)).toEqual({ kind: 'vsJam', hero: 5, opener: 4 });
    expect(node(8, 'vsRaise', 3, 5)).toEqual({ kind: 'vsRaise', hero: 4, opener: 3 });
    expect(node(8, 'vsJam', 3, 5)).toEqual({ kind: 'vsJam', hero: 4, opener: 3 });
    expect(node(8, 'vsRaise', 0, 5)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 }); // BB picked: vs BTN
  });

  it('heads-up and 3-handed', () => {
    for (const kind of ['vsRaise', 'vsJam'] as PreflopNodeKind[]) {
      expect(node(2, kind, null, 0)).toEqual({ kind, hero: 1, opener: 0 });
      expect(node(2, kind, 1, 0)).toEqual({ kind, hero: 1, opener: 0 });
    }
    expect(node(3, 'vsRaise', null, 0)).toEqual({ kind: 'vsRaise', hero: 2, opener: 0 }); // BB vs BTN
    expect(node(3, 'vsJam', null, 0)).toEqual({ kind: 'vsJam', hero: 2, opener: 1 }); // BB vs SB
    expect(node(3, 'vsJam', 1, 0)).toEqual({ kind: 'vsJam', hero: 1, opener: 0 }); // SB vs BTN
  });

  it('facingHeroNote: only when the shown hero differs from the requested one', () => {
    expect(facingHeroNote(8, { kind: 'vsRaise', heroFromBb: null, openerFromBb: null }, 0)).toBe('UTG không gặp open → BB');
    expect(facingHeroNote(8, { kind: 'vsJam', heroFromBb: 7, openerFromBb: null }, 5)).toBe('UTG không gặp open → BB');
    expect(facingHeroNote(8, { kind: 'rfi', heroFromBb: 7, openerFromBb: null }, 5)).toBeNull();
    expect(facingHeroNote(8, { kind: 'vsRaise', heroFromBb: null, openerFromBb: null }, 5)).toBeNull();
    expect(facingHeroNote(2, { kind: 'vsRaise', heroFromBb: null, openerFromBb: null }, 0)).toBe('SB không gặp open → BB');
  });

  it('facingHeroNote on RFI: a BB hero (from the settings or picked) is shown as SB with "BB không open → SB" (FIX-1 T-7)', () => {
    expect(facingHeroNote(8, { kind: 'rfi', heroFromBb: null, openerFromBb: null }, 7)).toBe('BB không open → SB');
    expect(facingHeroNote(8, { kind: 'rfi', heroFromBb: 0, openerFromBb: null }, 3)).toBe('BB không open → SB');
    expect(facingHeroNote(8, { kind: 'rfi', heroFromBb: 1, openerFromBb: null }, 3)).toBeNull();
    expect(facingHeroNote(2, { kind: 'rfi', heroFromBb: null, openerFromBb: null }, 1)).toBe('BB không open → SB');
  });
});

describe('P3-1b P-6: grid footer copy', () => {
  it('"khi fold tới {opener}"', () => {
    expect(gridFooterText(0.00071234, 'BTN', 310)).toBe('Dữ liệu tính sẵn · exploitability 0.0007 bb / khi fold tới BTN (sau làm tròn) · giải trước 310 vòng lặp');
    expect(gridFooterText(0.0505, 'SB', 310, false)).toMatch(/ \/ khi fold tới SB \(sau làm tròn\) .* — chưa đạt mục tiêu 0\.002 bb$/);
  });
});
