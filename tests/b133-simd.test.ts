import { afterEach, describe, expect, it, vi } from 'vitest';
import { shippedTieMatrix } from './helpers';

// B-133: the SIMD sums (crates/pairsum) add in the order of the plain ones, so a solve gives the same bits with and without them.
describe('preflop solver: WebAssembly sums', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const solve = async () => {
    vi.resetModules();
    const { solvePreflopOpener } = await import('../src/lib/preflop');
    const t = performance.now();
    const r = solvePreflopOpener(shippedTieMatrix(), { n: 6, stackBb: 20, openBb: 2, ante: { type: 'bb', amount: 1 } }, 3, { maxIterations: 60 });
    return { r, ms: performance.now() - t };
  };
  it('the same strategies, EVs and exploitability as without WebAssembly', async () => {
    const sums = vi.spyOn(WebAssembly, 'Instance');
    const fast = await solve();
    expect(sums).toHaveBeenCalled();
    vi.stubGlobal('WebAssembly', undefined);
    const plain = await solve();
    expect(fast.r.exploitability).toBe(plain.r.exploitability);
    expect(fast.r).toEqual(plain.r);
  });
});
