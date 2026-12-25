// B-66c: a decision moved to the account leaves the local history as it is stored now, not as this tab last saw it.
import { afterEach, expect, it, vi } from 'vitest';
import { appendLocal, removeLocal } from '../src/components/DrillTab';
import { DrillRecord, parseLocalHistory } from '../src/lib/drill';

const KEY = 'gto.drillHistory:anon';
const rec = (session_id: string) => ({
  session_id, stage: 'early', node: 'open', hand: 'AA', action: 'shove', grade: 'best', ev_loss_bb: 0, stake_bb: 1, ev_loss_icm: null,
  created_at: '2026-12-25T00:00:00.000Z', spot: {},
}) as unknown as DrillRecord;

afterEach(() => { vi.unstubAllGlobals(); });

it('removeLocal keeps the decisions another tab stored, and does not write back those it removed', () => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } });
  const stored = () => parseLocalHistory(m.get(KEY) ?? null).map((r) => r.session_id);
  const [a, b, other] = ['a', 'b', 'other'].map(rec);
  appendLocal(a);
  appendLocal(b);
  removeLocal(b);
  expect(stored()).toEqual(['a']);
  m.set(KEY, JSON.stringify([other])); // another tab moved `a` and stored its own hand
  removeLocal(b);
  expect(stored()).toEqual(['other']);
});
