// B-82: the Ranges editor keeps its work in progress across tab switches (module store), per account.
import { beforeEach, describe, expect, it } from 'vitest';
import { claimRangesWork, emptyWork, rangesWork } from '../src/components/RangesTab';
import { emptyRange } from '../src/lib/hands';

const painted = () => { const r = emptyRange(); r[0] = 1; return r; };
const reset = () => rangesWork.set({ ...emptyWork(), owner: null });

describe('B-82 Ranges work in progress', () => {
  beforeEach(reset);

  it('outlives the component: the store keeps range, brush, text and name', () => {
    rangesWork.set({ range: painted(), brush: 0.5, text: 'AA', name: 'my range' });
    claimRangesWork(null); // remount, still signed out
    expect(rangesWork.get()).toMatchObject({ range: painted(), brush: 0.5, text: 'AA', name: 'my range', owner: null });
  });

  it('signing in keeps the signed-out work so it can be saved', () => {
    rangesWork.set({ range: painted(), text: 'AA' });
    claimRangesWork('user-a');
    expect(rangesWork.get()).toMatchObject({ range: painted(), text: 'AA', owner: 'user-a' });
    claimRangesWork('user-a'); // same account again: unchanged
    expect(rangesWork.get().range).toEqual(painted());
  });

  it('signing out or switching account clears the previous account\'s work', () => {
    claimRangesWork('user-a');
    rangesWork.set({ range: painted(), text: 'AA', name: 'x' });
    claimRangesWork('user-b');
    expect(rangesWork.get()).toMatchObject({ range: emptyRange(), text: '', name: '', brush: 1, owner: 'user-b' });
    rangesWork.set({ range: painted() });
    claimRangesWork(null);
    expect(rangesWork.get()).toMatchObject({ range: emptyRange(), owner: null });
  });
});
