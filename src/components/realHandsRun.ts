// The player's real hands in the training plan (T-8b): kept in the account, signed out in this browser, and only when the
// player says so in "Soi hand". What they are and what the plan reads from them: lib/realHands.ts.
import { deleteRealDecisions, loadRealDecisions, saveRealDecisions, SessionExpiredError } from '../lib/db';
import type { HhResult } from '../lib/hhAnalysis';
import { joinReal, readRealHands, REAL_LOCAL_KEY, REAL_MAX, RealDecision, realDecisions } from '../lib/realHands';
import { browserStore, readJson } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

/** `rows`: latest played first. */
export const realHistory = moduleStore({ rows: [] as RealDecision[], loading: false, err: '' });

/** Whose hands these are ('' signed out; null: not asked yet, or it failed). */
let user: string | null = null;
let pending: Promise<void> = Promise.resolve();

/** Loads the kept hands of `uid` ('' signed out) unless they are the shown ones. Never rejects: the plan goes on without them. */
export function loadReal(uid: string): Promise<void> {
  if (user === uid) return pending;
  user = uid;
  if (!uid) { realHistory.set({ rows: joinReal([], readRealHands(readJson(REAL_LOCAL_KEY))), loading: false, err: '' }); return (pending = Promise.resolve()); }
  realHistory.set({ rows: [], loading: true, err: '' });
  return (pending = loadRealDecisions(REAL_MAX, readRealHands).then(
    (rows) => { if (user === uid) realHistory.set({ rows: joinReal(rows, realHistory.get().rows), loading: false }); },
    (e: Error) => { if (user === uid) { user = null; realHistory.set({ loading: false, err: `Không tải được hand thật đã lưu: ${e.message}` }); } },
  ));
}

const keepLocal = (rows: readonly RealDecision[]) => { if (rows.length) browserStore.setItem(REAL_LOCAL_KEY, JSON.stringify(rows)); else browserStore.removeItem(REAL_LOCAL_KEY); };
const why = (e: unknown, what: string) => new Error(e instanceof SessionExpiredError ? `${what}: phiên đăng nhập đã hết hạn. Đăng nhập lại rồi thử lại.` : `${what}: ${(e as Error).message}`);

/** Keeps the scored decisions of an import; resolves to how many. */
export async function addReal(uid: string, results: readonly HhResult[]): Promise<number> {
  const rows = realDecisions(results);
  await loadReal(uid);
  if (uid) {
    try { await saveRealDecisions(uid, rows); } catch (e) { throw why(e, 'Không lưu được vào tài khoản'); }
  } else keepLocal(joinReal(readRealHands(readJson(REAL_LOCAL_KEY)), rows));
  if (user === uid) realHistory.set({ rows: joinReal(realHistory.get().rows, rows) });
  return rows.length;
}

/** Forgets every kept hand of `uid`. */
export async function clearReal(uid: string): Promise<void> {
  if (uid) {
    try { await deleteRealDecisions(uid); } catch (e) { throw why(e, 'Không xoá được'); }
  } else keepLocal([]);
  if (user === uid) realHistory.set({ rows: [], err: '' });
}
