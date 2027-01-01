import { describe, expect, it } from 'vitest';
import { checkChips, heroPreflopSpots, parseHandHistories } from '../src/lib/handHistory';
import { SAMPLE_HANDS } from '../src/lib/sampleHands';

describe('sample hands of Soi hand', () => {
  const r = parseHandHistories(SAMPLE_HANDS);
  it('three hands, one decision each, no errors', () => {
    expect(r.errors).toEqual([]);
    expect(r.hands.map((h) => heroPreflopSpots(h).length)).toEqual([1, 1, 1]);
  });
  it('the chips add up', () => { for (const h of r.hands) expect(checkChips(h)).toEqual([]); });
});
