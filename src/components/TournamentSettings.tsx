import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { useBackCloses } from './places';
import {
  defaultSettings, MAX_SETTINGS_BYTES, readStoredSettings, serializeSettings, StoredSettings, summarize, syncAction,
  TournamentSettings,
} from '../lib/tournament';
import { browserStore, loadAccountCopy, migrateLegacyCopy, readLocalCopy, storageKey } from '../lib/settingsStorage';
import { loadTournamentSettings, saveTournamentSettings } from '../lib/db';
import { ErrorBoundary } from './ErrorBoundary';
import { lazyRetry, Loading } from './lazyRetry';
import { useDismiss } from './useDismiss';

// The form (inputs, labels, paste parser wiring) is only needed when the user opens the dialog.
const loadDrawer = () => import('./TournamentSettingsDrawer');
const SettingsDrawer = lazyRetry(loadDrawer);

interface Ctx {
  settings: TournamentSettings;
  /** Persists locally and (when signed in) to Supabase. Resolves to the header's save status. */
  save: (s: TournamentSettings) => Promise<SaveStatus>;
  /** Bumped whenever the shown settings were replaced from outside the dialog (an open dialog reloads). */
  syncVersion: number;
  /** The settings dialog is open (it is modal: page shortcuts must ignore keys meanwhile). */
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  /** Field to focus when the dialog opens (set by openSettings from a tool, e.g. Study's "chưa nhập" link). */
  dialogFocus?: SettingsFocus;
  openSettings: (focus?: SettingsFocus) => void;
  opener: React.RefObject<HTMLElement | null>;
}

/** The header's save status: `warn` = not (fully) saved to the account; it stays until dismissed (FIX-1 R-4). */
export interface SaveStatus { text: string; warn: boolean }

const saved = (text: string, warn = false): SaveStatus => ({ text, warn });

/** A settings field that another tab can open the dialog on. */
export type SettingsFocus = 'stacks';

const TournamentCtx = createContext<Ctx | null>(null);

/** Current tournament settings for any tool (ICM, solver, study, drills). */
export function useTournamentSettings(): TournamentSettings {
  const c = useContext(TournamentCtx);
  if (!c) throw new Error('useTournamentSettings outside TournamentSettingsProvider');
  return c.settings;
}

/** Opens the settings dialog, optionally focused on one field. */
export function useOpenSettings(): (focus?: SettingsFocus) => void {
  const c = useContext(TournamentCtx);
  if (!c) throw new Error('useOpenSettings outside TournamentSettingsProvider');
  return c.openSettings;
}

/** Whether the (modal) tournament settings dialog is open. */
export function useSettingsDialogOpen(): boolean {
  return useContext(TournamentCtx)?.dialogOpen ?? false;
}

let shown: TournamentSettings | null = null;
/** The settings the provider shows now, for code that runs outside React (B-81a); null before the first render. */
export const currentSettings = () => shown;

export function TournamentSettingsProvider({ user, children }: { user: User | null; children: React.ReactNode }) {
  const [initial] = useState(() => { migrateLegacyCopy(browserStore); return readLocalCopy(browserStore, null); });
  const [settings, setSettings] = useState<TournamentSettings>(() => (initial.kind === 'ok' ? initial.settings : defaultSettings()));
  useLayoutEffect(() => { shown = settings; }, [settings]);
  const [syncVersion, setSyncVersion] = useState(0);
  const [dialog, setDialog] = useState<{ open: boolean; focus?: SettingsFocus }>({ open: false });
  const setDialogOpen = useCallback((open: boolean) => setDialog({ open }), []);
  // Element that opened the dialog from a tool (gets focus back on close).
  const opener = useRef<HTMLElement | null>(null);
  const openSettings = useCallback((focus?: SettingsFocus) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDialog({ open: true, focus });
  }, []);
  // Latest local copy of the current owner with its timestamp (the newer of local / account wins on sync).
  const local = useRef<StoredSettings>(initial);
  // Bumped on every local save so a slow sign-in sync never overwrites a newer local choice.
  const saveSeq = useRef(0);
  // Uploads run one after another so an older upsert can never land after a newer one.
  const uploads = useRef<Promise<unknown>>(Promise.resolve());
  // The account copy was written by a newer app version: never overwrite it from here.
  const remoteFuture = useRef(false);
  // Owner of the local copy that save() writes (null while signed out).
  const userId = useRef<string | null>(user?.id ?? null);
  userId.current = user?.id ?? null;

  const upload = useCallback((uid: string, envelope: unknown) => {
    const run = uploads.current.then(() => saveTournamentSettings(uid, envelope));
    uploads.current = run.catch(() => undefined);
    return run;
  }, []);

  /** Shows `s` and stores it as `owner`'s local copy; `replaced` = not the user's own edit (an open dialog reloads). */
  const commitLocal = useCallback((s: TournamentSettings, updatedAt: number, opts: { owner: string | null; replaced?: boolean }) => {
    const envelope = serializeSettings(s, updatedAt);
    const json = JSON.stringify(envelope);
    local.current = { kind: 'ok', settings: s, updatedAt };
    setSettings(s);
    browserStore.setItem(storageKey(opts.owner), json);
    if (opts.replaced) setSyncVersion((v) => v + 1);
    return { envelope, json };
  }, []);

  useEffect(() => {
    // A new (or no) account: forget what the previous account's copy looked like.
    remoteFuture.current = false;
    // Signing out keeps the shown settings; edits saved while signed out go to the signed-out copy.
    if (!user) return;
    const uid = user.id;
    // Show this account's own local copy (or the adopted signed-out copy, else defaults) — never another account's.
    const own = loadAccountCopy(browserStore, uid);
    local.current = own;
    setSettings(own.kind === 'ok' ? own.settings : defaultSettings());
    setSyncVersion((v) => v + 1);
    let cancelled = false;
    const seq = saveSeq.current;
    (async () => {
      try {
        const remote = readStoredSettings(await loadTournamentSettings(uid));
        if (cancelled) return;
        // Record a newer-version account copy even when a local save raced the sync, so later saves leave it alone.
        remoteFuture.current = remote.kind === 'future';
        if (seq !== saveSeq.current) return;
        const action = syncAction(local.current, remote);
        const l = local.current;
        if (action === 'pull' && remote.kind === 'ok') {
          commitLocal(remote.settings, remote.updatedAt, { owner: uid, replaced: true });
        } else if (action === 'push' && l.kind === 'ok') {
          await upload(uid, serializeSettings(l.settings, l.updatedAt));
        } else if (action === 'blocked') {
          console.warn(`tournament settings: account copy is ${remote.kind === 'future' ? 'from a newer app version' : 'unreadable'}; not overwritten`);
        }
      } catch (e) {
        console.warn('tournament settings sync failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id, upload, commitLocal]);

  const save = useCallback(async (s: TournamentSettings) => {
    saveSeq.current++;
    const uid = userId.current;
    const { envelope, json } = commitLocal(s, Date.now(), { owner: uid });
    if (json.length > MAX_SETTINGS_BYTES) return saved('Đã lưu trên máy này; thiết lập quá lớn để lưu lên tài khoản', true);
    if (remoteFuture.current) return saved('Đã lưu trên máy này; bản trên tài khoản do phiên bản mới hơn của ứng dụng lưu nên không bị ghi đè', true);
    if (!uid) return saved('Đã lưu trên máy này');
    try {
      const remote = await upload(uid, envelope);
      return saved(remote ? 'Đã lưu (máy này + tài khoản)' : 'Đã lưu trên máy này');
    } catch (e) {
      return saved(`Đã lưu trên máy này; lỗi lưu lên tài khoản: ${(e as Error).message}`, true);
    }
  }, [upload, commitLocal]);

  const value = useMemo(
    () => ({ settings, save, syncVersion, dialogOpen: dialog.open, dialogFocus: dialog.focus, setDialogOpen, openSettings, opener }),
    [settings, save, syncVersion, dialog, setDialogOpen, openSettings],
  );
  return <TournamentCtx.Provider value={value}>{children}</TournamentCtx.Provider>;
}

const FOCUSABLE = 'button:not([disabled]),select:not([disabled]),input:not([disabled]),textarea:not([disabled]),[href],[tabindex]:not([tabindex="-1"])';

/**
 * Modal shell, rendered as soon as the dialog opens (the form inside loads lazily): backdrop, Esc, focus trap.
 * Focus moves into the dialog on open; the opener restores it on close.
 */
function SettingsDialog({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const dialogRef = useRef<HTMLElement>(null);
  // Only a click that both starts and ends on the backdrop closes the dialog (not a text selection dragged out of it).
  const downOnBackdrop = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBackCloses(onClose);

  useEffect(() => {
    const root = dialogRef.current;
    // A field inside may already have taken focus (autoFocus when opened on a specific field).
    if (!root?.contains(document.activeElement)) root?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { closeRef.current(); return; }
      if (e.key !== 'Tab' || !root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!root.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="drawer-backdrop"
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose(); downOnBackdrop.current = false; }}>
      <aside ref={dialogRef} className="drawer" role="dialog" aria-modal="true" aria-label="Thiết lập giải đấu" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>Thiết lập giải đấu</h2>
          <button className="link drawer-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        {children}
      </aside>
    </div>
  );
}

/** How long the header's save status stays (ms). */
const STATUS_MS = 6000;

/** Header button + settings dialog. */
export function TournamentSettingsButton() {
  const c = useContext(TournamentCtx)!;
  const { dialogOpen: open, setDialogOpen } = c;
  const [status, setStatus] = useState<SaveStatus | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const { opener } = c;
  const close = useCallback(() => {
    setDialogOpen(false);
    // Back to the control that opened the dialog (a tool's link) if it is still on the page, else the header button.
    const back = opener.current?.isConnected ? opener.current : btnRef.current;
    opener.current = null;
    back?.focus();
  }, [setDialogOpen, opener]);
  // The save status is a toast (B-70: it must not move the header). A plain success hides after STATUS_MS or on the
  // next click elsewhere; a warning stays until dismissed (FIX-1 R-4).
  const toast = useRef<HTMLSpanElement>(null);
  const hide = useCallback(() => setStatus(null), []);
  useDismiss(toast, hide, { active: !!status && !status.warn, timeoutMs: STATUS_MS });
  const summary = summarize(c.settings);
  return (
    <>
      <button ref={btnRef} className="settings-btn" onClick={() => { setStatus(null); opener.current = null; setDialogOpen(true); }} title={`Thiết lập giải đấu: ${summary}`} aria-label={`Thiết lập giải đấu: ${summary}`}
        onPointerEnter={loadDrawer} onFocus={loadDrawer}>
        ⚙ <span className="hdr-long">{summary}</span><span className="hdr-short" aria-hidden="true">Giải</span>
      </button>
      {status && !open && (
        <span ref={toast} className={`small panel hdr-toast ${status.warn ? 'warn' : 'ok'}`} role="status">
          {status.text}
          {status.warn && <button className="link" aria-label="Đóng thông báo" onClick={hide}>×</button>}
        </span>
      )}
      {open && (
        <SettingsDialog onClose={close}>
          <ErrorBoundary onReset={close}>
            <Loading fallback={<p className="muted small">Đang tải…</p>}>
              <SettingsDrawer
                initial={c.settings}
                focus={c.dialogFocus}
                syncVersion={c.syncVersion}
                onSave={async (s) => { close(); setStatus(await c.save(s)); }}
                onCancel={close}
              />
            </Loading>
          </ErrorBoundary>
        </SettingsDialog>
      )}
    </>
  );
}
