// Reviewer repro for B-81 findings (asserts the CURRENT buggy behaviour; skipped in npm test).
// Run: B81_REPRO=1 npx vitest run --dir qa/scripts b81-reviewer-repro
import { describe, expect, it } from 'vitest';
import { claimRangesWork, emptyWork, rangesWork } from '../../src/components/RangesTab';
import { currentPending, deliverImport, importWork, loadedImport } from '../../src/components/RangeImport';
import { emptyRange } from '../../src/lib/hands';

const res = (name: string) => { const r = emptyRange(); r[0] = 1; return { range: r, caption: 'cap', note: null, name }; };
const painted = () => { const r = emptyRange(); r[5] = 1; return r; };

describe.skipIf(!process.env.B81_REPRO)('B-81 reviewer repro', () => {
  it('R-2: status "Đã nạp" survives Xoá lưới', () => {
    rangesWork.set({ ...emptyWork(), owner: null });
    importWork.set({ pending: null, loaded: null, status: '' });
    deliverImport(res('BTN open 25bb'));
    rangesWork.set({ range: emptyRange() }); // Xoá lưới
    expect(loadedImport()).toBeNull();
    expect(importWork.get().status).toMatch(/^Đã nạp BTN open 25bb/);
  });
  it('R-4: signing in drops the pending import although the work is kept', () => {
    rangesWork.set({ ...emptyWork(), range: painted(), owner: null });
    importWork.set({ pending: null, loaded: null, status: '' });
    deliverImport(res('BTN open 25bb'));
    claimRangesWork('user-a');
    expect(rangesWork.get().range[5]).toBe(1); // work kept
    expect(currentPending()).toBeNull(); // pending lost
  });
  it('R-3: result landing while away after sign-out is written to the old account, then wiped', () => {
    rangesWork.set({ ...emptyWork(), owner: null });
    claimRangesWork('user-a');
    importWork.set({ pending: null, loaded: null, status: '' });
    // user signs out while on another tab: RangesTab is unmounted, owner stays 'user-a'
    deliverImport(res('BTN open 25bb'));
    expect(rangesWork.get().name).toBe('BTN open 25bb');
    claimRangesWork(null); // RangesTab remount
    expect(rangesWork.get().range.every((x) => x === 0)).toBe(true);
    expect(loadedImport()).toBeNull();
    expect(importWork.get().status).toMatch(/^Đã nạp/); // says loaded, grid empty
  });
  it('R-5: auto-filled name is not refreshed by the next import', () => {
    rangesWork.set({ ...emptyWork(), owner: null });
    claimRangesWork('user-a');
    deliverImport(res('BTN open 25bb'));
    rangesWork.set({ range: emptyRange() });
    deliverImport(res('BB defend vs BTN 25bb'));
    expect(rangesWork.get().name).toBe('BTN open 25bb');
  });
});
