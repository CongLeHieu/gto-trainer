// P3-1a simplify: computeLatest's cancel handle ({ ifWaiting }) and the shared helpers moved to light modules.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { nodePositions, settingsHero } from '../src/lib/chips';
import { signed } from '../src/lib/format';
import { clamp } from '../src/lib/num';

/** Minimal Worker stand-in (as tests/b4-simplify.test.ts): records posted messages; `reply` plays the worker's answer. */
class FakeWorker {
  static all: FakeWorker[] = [];
  posted: { id: number; [k: string]: unknown }[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: { id: number }) { this.posted.push(m); }
  terminate() { /* nothing to stop */ }
  reply(data: unknown) { this.onmessage!({ data }); }
}

describe('computeLatest: cancel({ ifWaiting }) (replaces the onStart callback)', () => {
  beforeAll(() => { vi.stubGlobal('Worker', FakeWorker); });
  afterAll(() => { vi.unstubAllGlobals(); });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('a waiting call is cancelled (never sent); a running one is not, and its result is delivered', async () => {
    const { computeLatest } = await import('../src/lib/compute');
    const w = FakeWorker.all[0];
    const got: unknown[] = [];
    const req = { kind: 'icm', stacks: [1, 2], payouts: [1], others: [] } as never;
    const a = computeLatest('t-simplify', req, (r) => got.push(['a', r]));
    const b = computeLatest('t-simplify', req, (r) => got.push(['b', r]));
    expect(w.posted).toHaveLength(1); // b waits behind a
    expect(a({ ifWaiting: true })).toBe(false); // a is running: not cancelled
    expect(b({ ifWaiting: true })).toBe(true); // b was waiting: removed
    w.reply({ id: w.posted[0].id, result: 7 });
    await flush();
    expect(w.posted).toHaveLength(1); // b never sent
    // a is no longer the channel's latest (b was), so its result is dropped by the latest-only rule.
    expect(got).toEqual([]);

    const c = computeLatest('t-simplify', req, (r) => got.push(['c', r]));
    expect(w.posted).toHaveLength(2);
    expect(c({ ifWaiting: true })).toBe(false);
    w.reply({ id: w.posted[1].id, result: 9 });
    await flush();
    expect(got).toEqual([['c', { result: 9 }]]);
  });

  it('a plain cancel drops a running call\'s result', async () => {
    const { computeLatest } = await import('../src/lib/compute');
    const w = FakeWorker.all[0];
    const got: unknown[] = [];
    const d = computeLatest('t-simplify-2', { kind: 'icm', stacks: [1], payouts: [1], others: [] } as never, (r) => got.push(r));
    expect(d()).toBe(true);
    w.reply({ id: w.posted[w.posted.length - 1].id, result: 1 });
    await flush();
    expect(got).toEqual([]);
  });
});

describe('shared helpers (chips.ts / format.ts / num.ts)', () => {
  it('nodePositions: first in = UTG..SB, facing = first responder..BB with the opener before the hero', () => {
    expect(nodePositions(8, true, 7.4, null)).toEqual({ hero: 6, opener: 6 });
    expect(nodePositions(8, true, -2, null)).toEqual({ hero: 0, opener: 0 });
    expect(nodePositions(8, false, 0, null)).toEqual({ hero: 1, opener: 0 });
    expect(nodePositions(8, false, 7, 0)).toEqual({ hero: 7, opener: 6 }); // opener the BB: clamped before the hero
    expect(nodePositions(8, false, 7, null, () => 5)).toEqual({ hero: 7, opener: 5 });
  });
  it('settingsHero: the hero seat\'s position, else the BTN', () => {
    expect(settingsHero({ heroSeat: 4 }, { seats: [4, 5, 6, 1, 2, 3] })).toBe(0);
    expect(settingsHero({ heroSeat: 9 }, { seats: [4, 5, 6, 1, 2, 3] })).toBe(3);
    expect(settingsHero({ heroSeat: 9 }, { seats: [1, 2] })).toBe(0);
  });
  it('signed: forceSign puts "+" on a value shown as zero; clamp', () => {
    expect(signed(-0.004, 2)).toBe('0.00');
    expect(signed(-0.004, 2, { forceSign: true })).toBe('+0.00');
    expect(signed(-0.006, 2, { forceSign: true })).toBe('−0.01');
    expect(signed(1.234, 2)).toBe('+1.23');
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });
});
