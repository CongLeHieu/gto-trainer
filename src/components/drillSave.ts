// Saves the decisions of the push/fold drill and of the exercise "Gặp shove và call": the account or this browser, the
// history panel and this page's decision log (the daily plan counts from it).
import { logDecision } from './decisionLog';
import { appendLocal, historyStore, removeLocal } from './DrillTab';
import { onRestored, saveDrillDecision, SessionExpiredError } from '../lib/db';
import { DrillRecord, mergeHistoryRows } from '../lib/drill';

/** Saves `record` of user `uid` (undefined: signed out). `setErr`: why it was not saved, '' after a save. */
export function saveRecord(record: DrillRecord, uid: string | undefined, setErr: (e: string) => void): void {
  logDecision({ src: 'pushfold', uid: uid ?? '', rec: record });
  if (!uid) {
    appendLocal(record);
    // The session is still being restored: the decision moves to the account once it is known (B-66c).
    onRestored(async (id) => {
      if (!id || !await saveToAccount(id, record, setErr)) return;
      removeLocal(record);
      logDecision({ src: 'pushfold', uid: id, rec: record }); // the account's plan may have loaded before the save
    });
    return;
  }
  void saveToAccount(uid, record, setErr).then((ok) => { if (ok) setErr(''); });
}

/**
 * Saves a decision to account `uid` and shows it in its history; false (and the reason shown) when it was not saved. Never rejects.
 * A success leaves an earlier error up: hands moved after the restore are saved in a row, one of them may have failed.
 */
async function saveToAccount(uid: string, record: DrillRecord, setErr: (e: string) => void): Promise<boolean> {
  try {
    const saved = await saveDrillDecision(uid, record);
    // Merged by id: a history load that was in flight may already hold this row.
    if (saved && historyStore.get().key === uid) historyStore.set({ rows: mergeHistoryRows(historyStore.get().rows, [{ ...record, ...saved }]) });
    return true;
  } catch (e) {
    // Signed in here but the session is gone (expired): the decision was not saved (QA B-6 R-4).
    setErr(e instanceof SessionExpiredError
      ? 'Không lưu được kết quả: phiên đăng nhập đã hết hạn. Đăng nhập lại để lưu vào tài khoản.'
      : `Không lưu được kết quả: ${(e as Error).message}`);
    return false;
  }
}
