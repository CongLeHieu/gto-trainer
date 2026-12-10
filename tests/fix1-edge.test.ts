// FIX-1 tester edge cases (qa/reports/FIX-1/tester.md): B-7 serializer boundaries and stability, B-8 parser corner
// syntax, B-11 crash recovery corner cases, B-19 storage with shipped entries and the "none" ante key, B-63 at 9-max /
// 3-max and with explicit openers.
import { describe, it, expect } from 'vitest';
import { emptyRange, HAND_BY_LABEL, parseRange, rangeToString } from '../src/lib/hands';
import { createWorkerClient } from '../src/lib/workerClient';
import { chartKey, encodeChartFile, isShipped, SHIPPED_KEYS, SHIPPED_SETUPS } from '../src/lib/nashChart';
import { CHART_STORAGE_KEY, STORED_CHARTS, storedCharts, storeChart } from '../src/lib/chartStorage';
import type { KeyValueStore } from '../src/lib/settingsStorage';
import { defaultOpenerOf, preflopNode, PreflopNodeKind } from '../src/lib/preflopStudy';
import { facingHeroNote, nonShippedChart, shippedChart } from './helpers';

const AA = HAND_BY_LABEL.get('AA')!.index;
const KK = HAND_BY_LABEL.get('KK')!.index;
const withAA = (f: number) => { const r = emptyRange(); r[AA] = f; return r; };
const exportOf = (f: number) => rangeToString(withAA(f));

describe('B-7 edge: rangeToString boundaries', () => {
  it('3- and 4-decimal outputs have trailing zeros trimmed and never read 0', () => {
    expect(exportOf(0.001)).toBe('AA:0.001');
    expect(exportOf(0.003)).toBe('AA:0.003');
    expect(exportOf(0.0001)).toBe('AA:0.0001');
    expect(exportOf(0.00005)).toBe('AA:0.0001');
    expect(exportOf(1e-12)).toBe('AA:0.0001');
    expect(exportOf(Number.MIN_VALUE)).toBe('AA:0.0001');
    for (const f of [1e-9, 0.00002, 0.0004, 0.0012, 0.0045, 0.00449]) {
      const s = exportOf(f);
      expect(s, String(f)).toMatch(/^AA:0\.\d{1,4}$/);
      expect(s, String(f)).not.toMatch(/0$/);
      expect(parseRange(s)[AA], String(f)).toBeGreaterThan(0);
    }
  });

  it('several tiny classes in one range survive one round trip', () => {
    const r = emptyRange();
    r[AA] = 0.0003;
    r[KK] = 0.004;
    const back = parseRange(rangeToString(r));
    expect(back[AA]).toBeCloseTo(0.0003, 6);
    expect(back[KK]).toBeCloseTo(0.004, 6);
  });

  // An exported string should be a fixed point: export → import → export gives the same text. Just below 0.005 the
  // 4-decimal branch writes "0.005", which re-imports as 0.005 and then exports with 2 decimals as "0.01" (the value
  // doubles on the second round trip).
  it('export → import → export is stable for the 4-decimal branch (0.00495 .. 0.004999)', () => {
    for (const f of [0.00495, 0.00499, 0.004999]) {
      const once = exportOf(f);
      const twice = rangeToString(parseRange(once));
      expect(twice, `${f}: ${once} → ${twice}`).toBe(once);
    }
  });

  it('export → import → export is stable for typical frequencies', () => {
    for (const f of [0.0001, 0.0049, 0.004, 0.01, 0.25, 0.5, 0.75, 0.99, 1]) {
      const once = exportOf(f);
      expect(rangeToString(parseRange(once)), once).toBe(once);
    }
  });
});

describe('B-8 edge: parseFreq corner syntax', () => {
  it('accepts leading zeros, "1.%" (= 1%), ".5%", "100.0%", many decimals', () => {
    const ok: [string, number][] = [['0050%', 0.5], ['00.5', 0.5], ['1.%', 0.01], ['.5%', 0.005], ['100.0%', 1], ['0.123456789', 0.123456789], ['1.0000', 1], ['0.%', 0]];
    for (const [s, v] of ok) expect(parseRange(`AA:${s}`)[AA], s).toBeCloseTo(v, 12);
  });

  it('rejects non-ASCII digits, ".", ".%", "%5", "100.01%", "1.0001", NaN, a second ":" and a space-free sign', () => {
    for (const s of ['٠.5', '０.5', '.', '.%', '%5', '100.01%', '1.0001', 'NaN', '0.5:0.5', '0.5%:', '−0.5', '5 0%'.replace(' ', ' '), '0_5', '1n']) {
      expect(() => parseRange(`AA:${s}`), s).toThrow(/Tần suất không hợp lệ/);
    }
  });

  it('the error names the raw token; other tokens before it are not partially applied to the result', () => {
    expect(() => parseRange('KK, AA:0x1')).toThrow(/AA:0x1/);
  });

  it('frequency syntax applies to every token form (plus, dash, suited/offsuit)', () => {
    const r = parseRange('A2s+:.5, 22-44:50%, AKo:1.');
    expect(r[HAND_BY_LABEL.get('A5s')!.index]).toBe(0.5);
    expect(r[HAND_BY_LABEL.get('33')!.index]).toBe(0.5);
    expect(r[HAND_BY_LABEL.get('AKo')!.index]).toBe(1);
    expect(() => parseRange('A2s+:1e0')).toThrow(/Tần suất không hợp lệ/);
    expect(() => parseRange('22-44:0x1')).toThrow(/Tần suất không hợp lệ/);
  });
});

/** Worker stand-in (as in tests/fix1.test.ts) plus progress replies and the preventDefault spy. */
class FakeWorker {
  static all: FakeWorker[] = [];
  posted: { id: number; [k: string]: unknown }[] = [];
  terminated = 0;
  prevented = 0;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: { id: number }) { this.posted.push(m); }
  terminate() { this.terminated++; }
  reply(id: number, result: unknown) { this.onmessage!({ data: { id, result } }); }
  progress(id: number, d: number, t: number) { this.onmessage!({ data: { id, progress: [d, t] } }); }
  fireError(message = 'boom') { this.onerror!({ message, preventDefault: () => { this.prevented++; } }); }
}

describe('B-11 edge: crash recovery corner cases', () => {
  const client = (spawnImpl?: () => Worker) => {
    FakeWorker.all = [];
    let spawns = 0;
    const c = createWorkerClient<{ x: number }, number>(() => { spawns++; return spawnImpl ? spawnImpl() : new FakeWorker() as unknown as Worker; });
    return { c, spawns: () => spawns };
  };

  it('a crash with nothing pending (load error at startup) drops the worker; the first request spawns a fresh one', async () => {
    const { c, spawns } = client();
    const first = FakeWorker.all[0];
    first.fireError('load failed');
    expect(first.terminated).toBe(1);
    expect(first.prevented).toBe(1);
    const a = c.request({ x: 1 });
    expect(spawns()).toBe(2);
    expect(first.posted).toEqual([]);
    FakeWorker.all[1].reply(1, 7);
    await expect(a).resolves.toBe(7);
  });

  it('every pending request rejects with the same message; an empty message gets the default text', async () => {
    const { c } = client();
    const ps = [1, 2, 3].map((x) => c.request({ x }));
    FakeWorker.all[0].fireError('');
    for (const p of ps) await expect(p).rejects.toThrow('Worker lỗi: không tải/chạy được Web Worker');
    expect(FakeWorker.all[0].terminated).toBe(1);
  });

  it('late progress from the crashed worker does not reach the new request\'s onProgress', async () => {
    const { c } = client();
    const a = c.request({ x: 1 });
    const old = FakeWorker.all[0];
    old.fireError();
    await expect(a).rejects.toThrow();
    const seen: number[][] = [];
    const b = c.request({ x: 2 }, { onProgress: (d, t) => seen.push([d, t]) });
    old.progress(2, 1, 2);
    const fresh = FakeWorker.all[1];
    fresh.progress(2, 2, 2);
    fresh.reply(2, 9);
    await expect(b).resolves.toBe(9);
    expect(seen).toEqual([[2, 2]]);
  });

  it('two crashes in a row: each spawns a fresh worker; the third one answers', async () => {
    const { c, spawns } = client();
    for (let i = 0; i < 2; i++) {
      const p = c.request({ x: i });
      FakeWorker.all[FakeWorker.all.length - 1].fireError(`crash ${i}`);
      await expect(p).rejects.toThrow(`Worker lỗi: crash ${i}`);
    }
    const p = c.request({ x: 9 });
    expect(spawns()).toBe(3);
    const w = FakeWorker.all[2];
    w.reply(w.posted[0].id, 42);
    await expect(p).resolves.toBe(42);
  });

  it('an abort signal fired after a crash changes nothing (the request already rejected)', async () => {
    const { c, spawns } = client();
    const ctl = new AbortController();
    const a = c.request({ x: 1 }, { signal: ctl.signal });
    FakeWorker.all[0].fireError();
    await expect(a).rejects.toThrow('Worker lỗi: boom');
    ctl.abort(new Error('late abort'));
    expect(spawns()).toBe(1);
    const b = c.request({ x: 2 });
    FakeWorker.all[1].reply(2, 3);
    await expect(b).resolves.toBe(3);
  });

  it('terminate() after a crash is harmless; the next request spawns again', async () => {
    const { c, spawns } = client();
    FakeWorker.all[0].fireError();
    expect(() => c.terminate()).not.toThrow();
    expect(FakeWorker.all[0].terminated).toBe(1);
    const p = c.request({ x: 1 });
    expect(spawns()).toBe(2);
    FakeWorker.all[1].reply(1, 1);
    await expect(p).resolves.toBe(1);
  });

  it('a respawn that throws rejects that request; the following request tries again', async () => {
    let fail = false;
    const { c, spawns } = client(() => { if (fail) throw new Error('no worker'); return new FakeWorker() as unknown as Worker; });
    FakeWorker.all[0].fireError();
    fail = true;
    await expect(c.request({ x: 1 })).rejects.toThrow('no worker');
    fail = false;
    const p = c.request({ x: 2 });
    expect(spawns()).toBe(3);
    FakeWorker.all[1].reply(2, 2);
    await expect(p).resolves.toBe(2);
  });

  it('an abort whose respawn throws rejects the aborted request and fails the others (none left pending)', async () => {
    let fail = false;
    const { c, spawns } = client(() => { if (fail) throw new Error('no worker'); return new FakeWorker() as unknown as Worker; });
    const ctl = new AbortController();
    const a = c.request({ x: 1 }, { signal: ctl.signal });
    const b = c.request({ x: 2 });
    fail = true;
    expect(() => ctl.abort(new Error('stop'))).not.toThrow();
    await expect(a).rejects.toThrow('stop');
    await expect(b).rejects.toThrow('no worker');
    fail = false;
    const p = c.request({ x: 3 });
    expect(spawns()).toBe(3);
    FakeWorker.all[1].reply(3, 3);
    await expect(p).resolves.toBe(3);
  });
});

const mem = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } satisfies KeyValueStore & { m: Map<string, string> };
};

describe('B-19 edge: shipped entries in storage', () => {
  it('no shipped key is ever read back, whatever the stored list holds', () => {
    const s = mem();
    const file = encodeChartFile(shippedChart('8|bb|1'));
    s.setItem(CHART_STORAGE_KEY, JSON.stringify([...SHIPPED_KEYS].map((key) => ({ key, file }))));
    const get = storedCharts(s);
    for (const k of SHIPPED_KEYS) expect(get(k), k).toBeUndefined();
  });

  it('hand-stored shipped entries do not count against STORED_CHARTS: a write keeps STORED_CHARTS non-shipped charts', () => {
    const s = mem();
    const file = encodeChartFile(shippedChart('8|bb|1'));
    const ns = Array.from({ length: STORED_CHARTS }, (_, i) => nonShippedChart(0.3 + i / 20));
    s.setItem(CHART_STORAGE_KEY, JSON.stringify([
      { key: '8|bb|1', file }, { key: '9|none|0', file },
      ...ns.slice(0, STORED_CHARTS - 1).map((c) => ({ key: chartKey(c), file: encodeChartFile(c) })),
    ]));
    storeChart(ns[STORED_CHARTS - 1], s);
    const keys: string[] = JSON.parse(s.getItem(CHART_STORAGE_KEY)!).map((e: { key: string }) => e.key);
    expect(keys).toEqual(ns.map(chartKey));
    const get = storedCharts(s);
    for (const c of ns) expect(get(chartKey(c))).toEqual(c);
  });

  it('a "none" ante with a stray amount has the shipped key (amount ignored) and is not stored', () => {
    const noneSetup = SHIPPED_SETUPS.find((x) => x.ante.type === 'none')!;
    const setup = { n: noneSetup.n, ante: { type: 'none' as const, amount: 0.7 } };
    expect(isShipped(setup)).toBe(true);
    const s = mem();
    storeChart({ ...nonShippedChart(), n: setup.n, ante: setup.ante } as ReturnType<typeof nonShippedChart>, s);
    expect(s.m.has(CHART_STORAGE_KEY)).toBe(false);
  });

  it('a corrupt stored list next to shipped entries still yields nothing and a write repairs it', () => {
    const s = mem();
    s.setItem(CHART_STORAGE_KEY, '[{"key":"8|bb|1","file":null},null,7,{"key":3}]');
    expect(storedCharts(s)('8|bb|1')).toBeUndefined();
    const c = nonShippedChart();
    storeChart(c, s);
    expect(JSON.parse(s.getItem(CHART_STORAGE_KEY)!).map((e: { key: string }) => e.key)).toEqual([chartKey(c)]);
  });
});

describe('B-63 edge: facing-node defaults at other table sizes and with explicit openers', () => {
  const node = (n: number, kind: PreflopNodeKind, heroFromBb: number | null, heroDefault: number, openerFromBb: number | null = null) =>
    preflopNode(n, { kind, heroFromBb, openerFromBb }, heroDefault);

  it('9-max and 6-max: a UTG hero faces as the BB (vs BTN raise, vs SB jam)', () => {
    expect(node(9, 'vsRaise', null, 0)).toEqual({ kind: 'vsRaise', hero: 8, opener: 6 });
    expect(node(9, 'vsJam', null, 0)).toEqual({ kind: 'vsJam', hero: 8, opener: 7 });
    expect(node(6, 'vsRaise', 5, 3)).toEqual({ kind: 'vsRaise', hero: 5, opener: 3 });
    expect(node(6, 'vsJam', 5, 3)).toEqual({ kind: 'vsJam', hero: 5, opener: 4 });
  });

  it('an explicit opener is kept when the UTG hero becomes the BB', () => {
    expect(node(8, 'vsRaise', 7, 5, 2)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 }); // BTN opener
    expect(node(8, 'vsJam', 7, 5, 6)).toEqual({ kind: 'vsJam', hero: 7, opener: 1 }); // UTG+1 jams
  });

  it('a BB hero picked explicitly: vsJam faces the SB, vsRaise the BTN (no note)', () => {
    expect(node(8, 'vsJam', 0, 5)).toEqual({ kind: 'vsJam', hero: 7, opener: 6 });
    expect(facingHeroNote(8, { kind: 'vsJam', heroFromBb: 0, openerFromBb: null }, 5)).toBeNull();
  });

  it('an out-of-table heroFromBb is clamped into the table first (beyond UTG → UTG → BB)', () => {
    expect(node(8, 'vsRaise', 12, 5)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 });
    expect(node(8, 'vsRaise', -2, 5)).toEqual({ kind: 'vsRaise', hero: 7, opener: 5 });
    expect(facingHeroNote(8, { kind: 'vsRaise', heroFromBb: 12, openerFromBb: null }, 5)).toBe('UTG không gặp open → BB');
  });

  it('defaultOpenerOf: vsJam with the BB → SB; else the seat before; heads-up → 0', () => {
    expect(defaultOpenerOf(8, 'vsJam', 7)).toBe(6);
    expect(defaultOpenerOf(8, 'vsRaise', 7)).toBe(5);
    expect(defaultOpenerOf(8, 'vsJam', 5)).toBe(4);
    expect(defaultOpenerOf(3, 'vsJam', 2)).toBe(1);
    expect(defaultOpenerOf(3, 'vsRaise', 2)).toBe(0);
    expect(defaultOpenerOf(2, 'vsJam', 1)).toBe(0);
    expect(defaultOpenerOf(2, 'vsRaise', 1)).toBe(0);
  });

  it('facingHeroNote uses the table\'s labels (9-max, 3-max)', () => {
    expect(facingHeroNote(9, { kind: 'vsRaise', heroFromBb: null, openerFromBb: null }, 0)).toBe('UTG không gặp open → BB');
    expect(facingHeroNote(3, { kind: 'vsJam', heroFromBb: null, openerFromBb: null }, 0)).toMatch(/^\S+ không gặp open → BB$/);
  });
});
