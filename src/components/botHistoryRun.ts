// The player's decisions against the bots (T-11e): kept in the account, signed out in this browser. What they are and what the plan reads from
// them: lib/play/botHistory.ts.
import { loadBotDecisions, onRestored, saveBotDecisions, SessionExpiredError } from '../lib/db';
import { Again, BotDecision, BOT_HISTORY_MAX, BOT_LOCAL_KEY, handDecisions, readBotHistory } from '../lib/play/botHistory';
import type { PlayView } from '../lib/play/playHand';
import { browserStore, readJson } from '../lib/settingsStorage';
import { newId } from '../lib/uuid';
import { moduleStore } from './moduleStore';

export const botHistory = moduleStore({
  /** Newest first. */
  rows: [] as BotDecision[],
  loading: false,
  err: '',
  /** The last hand could not be saved to the account. */
  saveErr: '',
  /** The list of hands on "Đấu bot" opens when that page shows (link on "Hôm nay"). */
  openList: false,
});

/** Whose history this is ('' signed out; null: not asked yet, or it failed to load). */
let user: string | null = null;
/** Who is playing, as the last view said. */
let player = '';
/** Hands finished since the account's history was asked for: a load in flight may miss them. */
let fresh: BotDecision[] = [];

const local = () => readBotHistory(readJson(BOT_LOCAL_KEY));
const newest = (rows: readonly BotDecision[]) => rows.slice(0, BOT_HISTORY_MAX);
/** Rows of hands `rows` does not have yet. */
const join = (rows: readonly BotDecision[], more: readonly BotDecision[]) => { const have = new Set(rows.map((r) => r.hand_id)); return newest([...more.filter((r) => !have.has(r.hand_id)), ...rows]); };

/** Who plays from now on; nothing is loaded for it. */
export function setBotPlayer(uid: string): void {
  if (player !== uid) botHistory.set({ saveErr: '' });
  player = uid;
}

/** Loads the history of `uid` ('' signed out) unless it is the one shown. */
export function loadBotHistory(uid: string): void {
  setBotPlayer(uid);
  if (user === uid) return;
  user = uid;
  fresh = [];
  if (!uid) { botHistory.set({ rows: local(), loading: false, err: '' }); return; }
  botHistory.set({ rows: [], loading: true, err: '' });
  loadBotDecisions(BOT_HISTORY_MAX, readBotHistory).then(
    (rows) => { if (user === uid) botHistory.set({ rows: join(rows, fresh), loading: false }); },
    (e: Error) => { if (user === uid) { user = null; botHistory.set({ loading: false, err: `Không tải được các ván với bot: ${e.message}` }); } },
  );
}

const show = (uid: string, rows: readonly BotDecision[]) => {
  if (user !== uid) return;
  fresh = [...rows, ...fresh];
  botHistory.set({ rows: join(botHistory.get().rows, rows) });
};

async function toAccount(uid: string, rows: readonly BotDecision[]): Promise<boolean> {
  try {
    await saveBotDecisions(uid, rows);
    show(uid, rows);
    botHistory.set({ saveErr: '' });
    return true;
  } catch (e) {
    botHistory.set({
      saveErr: e instanceof SessionExpiredError
        ? 'Không lưu được ván này: phiên đăng nhập đã hết hạn. Đăng nhập lại để lưu vào tài khoản.' : `Không lưu được ván này vào tài khoản: ${(e as Error).message}`,
    });
    return false;
  }
}

/** Keeps the graded decisions of a finished hand. `hidden`: against the unnamed opponent. */
export function saveBotHand(v: PlayView, hidden = false, again?: Again): void {
  const rows = handDecisions(v, newId(), hidden, new Date(), again);
  if (!rows.length) return;
  if (player) { void toAccount(player, rows); return; }
  browserStore.setItem(BOT_LOCAL_KEY, JSON.stringify(join(local(), rows)));
  show('', rows);
  // the session is still being restored: the hand moves to the account once it is known
  onRestored(async (uid) => {
    if (!uid || !await toAccount(uid, rows)) return;
    browserStore.setItem(BOT_LOCAL_KEY, JSON.stringify(local().filter((r) => r.hand_id !== rows[0].hand_id)));
  });
}
