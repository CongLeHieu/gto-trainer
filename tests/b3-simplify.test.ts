// QA round B-3 simplify: shared helpers introduced by the cleanup (lru / lazy, effectiveChoice).
import { describe, it, expect } from 'vitest';
import { lazy, lru } from '../src/lib/lru';
import { effectiveChoice, gameFromSettings, PfChoice } from '../src/lib/pushfoldMulti';
import { sitePreset } from '../src/lib/tournament';

describe('lru', () => {
  it('evicts the least recently used entry; get refreshes', () => {
    const c = lru<string, number>(2);
    c.set('a', 1);
    c.set('b', 2);
    expect(c.get('a')).toBe(1); // a is now the most recent
    c.set('c', 3); // evicts b
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
    expect(c.get('c')).toBe(3);
    c.set('c', 4); // overwrite does not evict
    expect(c.get('a')).toBe(1);
    expect(c.get('c')).toBe(4);
  });
});

describe('lazy', () => {
  it('loads once, and retries after a failed load', async () => {
    let calls = 0;
    const get = lazy(async () => {
      if (++calls === 1) throw new Error('chunk');
      return calls;
    });
    await expect(get()).rejects.toThrow('chunk');
    expect(await get()).toBe(2);
    expect(await get()).toBe(2);
    expect(calls).toBe(2);
  });
});

describe('effectiveChoice', () => {
  const pko = { ...sitePreset('gg'), stacks: [0.8, 10, 12, 9, 15, 20, 1, 11] };
  const c: PfChoice = { mode: 'chipEV', stackSource: 'settings', uniformBb: 10, pko: true };
  it('keeps the choice (same object) when it applies', () => {
    expect(effectiveChoice(pko, c)).toBe(c);
    expect(gameFromSettings(pko, c).game.bounty).toBeDefined();
  });
  it("'settings' without per-seat stacks: uniform stacks and PKO off, in the game too", () => {
    const s = { ...pko, stacks: undefined };
    expect(effectiveChoice(s, c)).toEqual({ ...c, stackSource: 'uniform', pko: false });
    const sg = gameFromSettings(s, c);
    expect(sg.game.stacks.every((x) => x === 10)).toBe(true);
    expect(sg.game.bounty).toBeUndefined();
  });
});
