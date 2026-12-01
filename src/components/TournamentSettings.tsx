import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  defaultSettings, MAX_SETTINGS_BYTES, readStoredSettings, serializeSettings, StoredSettings, summarize, syncAction,
  TournamentSettings,
} from '../lib/tournament';
import { loadTournamentSettings, saveTournamentSettings } from '../lib/db';
import { ErrorBoundary } from './ErrorBoundary';

// The drawer (form UI, labels, paste parser wiring) is only needed when the user opens it.
const loadDrawer = () => import('./TournamentSettingsDrawer');
const SettingsDrawer = lazy(loadDrawer);

export const STORAGE_KEY = 'gto.tournamentSettings';

function readLocal(): StoredSettings {
  try {
    return readStoredSettings(localStorage.getItem(STORAGE_KEY));
  } catch {
    return { kind: 'invalid' };
  }
}

function writeLocal(json: string) {
  try { localStorage.setItem(STORAGE_KEY, json); } catch { /* storage full / disabled: keep in memory */ }
}

interface Ctx {
  settings: TournamentSettings;
  /** Persists locally and (when signed in) to Supabase. Resolves to a status message. */
  save: (s: TournamentSettings) => Promise<string>;
  /** Bumped whenever the account copy replaced the settings (an open drawer reloads). */
  syncVersion: number;
}

const TournamentCtx = createContext<Ctx | null>(null);

/** Current tournament settings for any tool (ICM, solver, study, drills). */
export function useTournamentSettings(): TournamentSettings {
  const c = useContext(TournamentCtx);
  if (!c) throw new Error('useTournamentSettings outside TournamentSettingsProvider');
  return c.settings;
}

export function TournamentSettingsProvider({ user, children }: { user: User | null; children: React.ReactNode }) {
  const [initial] = useState(readLocal);
  const [settings, setSettings] = useState<TournamentSettings>(() => (initial.kind === 'ok' ? initial.settings : defaultSettings()));
  const [syncVersion, setSyncVersion] = useState(0);
  // Latest local copy with its timestamp (the newer of local / account wins on sync).
  const local = useRef<StoredSettings>(initial);
  // Bumped on every local save so a slow sign-in sync never overwrites a newer local choice.
  const saveSeq = useRef(0);
  // Uploads run one after another so an older upsert can never land after a newer one.
  const uploads = useRef<Promise<unknown>>(Promise.resolve());
  // The account copy was written by a newer app version: never overwrite it from here.
  const remoteFuture = useRef(false);
  // Account the local copy is saved under (null while signed out). Read by save().
  const userId = useRef<string | null>(user?.id ?? null);
  userId.current = user?.id ?? null;

  const upload = useCallback((json: string) => {
    const run = uploads.current.then(() => saveTournamentSettings(JSON.parse(json)));
    uploads.current = run.catch(() => undefined);
    return run;
  }, []);

  useEffect(() => {
    // A new (or no) account: forget what the previous account's copy looked like.
    remoteFuture.current = false;
    // Signing out keeps the local copy owned by the previous account, so a different account never receives it.
    if (!user) return;
    const uid = user.id;
    let cancelled = false;
    const seq = saveSeq.current;
    (async () => {
      try {
        const remote = readStoredSettings(await loadTournamentSettings());
        if (cancelled) return;
        // Record a newer-version account copy even when a local save raced the sync, so later saves leave it alone.
        remoteFuture.current = remote.kind === 'future';
        if (seq !== saveSeq.current) return;
        const action = syncAction(local.current, remote, uid);
        const l = local.current;
        if (action === 'pull' && remote.kind === 'ok') {
          local.current = { ...remote, ownerId: uid };
          setSettings(remote.settings);
          writeLocal(serializeSettings(remote.settings, remote.updatedAt, uid));
          setSyncVersion((v) => v + 1);
          return;
        }
        if (action === 'reset') {
          // The local copy belongs to another account and this account has no readable copy: start from defaults.
          const d = defaultSettings();
          local.current = { kind: 'ok', settings: d, updatedAt: 0, ownerId: uid };
          setSettings(d);
          writeLocal(serializeSettings(d, 0, uid));
          setSyncVersion((v) => v + 1);
          if (remote.kind !== 'none') console.warn('tournament settings: account copy is not readable here; not overwritten');
          return;
        }
        // Unowned (signed-out) or own local copy: it now belongs to this account.
        if (l.kind === 'ok' && l.ownerId !== uid) {
          local.current = { ...l, ownerId: uid };
          writeLocal(serializeSettings(l.settings, l.updatedAt, uid));
        }
        if (action === 'push' && l.kind === 'ok') {
          await upload(serializeSettings(l.settings, l.updatedAt));
        } else if (action === 'blocked') {
          console.warn(`tournament settings: account copy is ${remote.kind === 'future' ? 'from a newer app version' : 'unreadable'}; not overwritten`);
        }
      } catch (e) {
        console.warn('tournament settings sync failed', e);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id, upload]);

  const save = useCallback(async (s: TournamentSettings) => {
    saveSeq.current++;
    const updatedAt = Date.now();
    const json = serializeSettings(s, updatedAt);
    const ownerId = userId.current;
    local.current = { kind: 'ok', settings: s, updatedAt, ownerId };
    setSettings(s);
    writeLocal(serializeSettings(s, updatedAt, ownerId));
    if (json.length > MAX_SETTINGS_BYTES) return 'Đã lưu trên máy này; thiết lập quá lớn để lưu lên tài khoản';
    if (remoteFuture.current) return 'Đã lưu trên máy này; bản trên tài khoản do phiên bản mới hơn của ứng dụng lưu nên không bị ghi đè';
    try {
      const remote = await upload(json);
      return remote ? 'Đã lưu (máy này + tài khoản)' : 'Đã lưu trên máy này';
    } catch (e) {
      return `Đã lưu trên máy này; lỗi lưu lên tài khoản: ${(e as Error).message}`;
    }
  }, [upload]);

  const value = useMemo(() => ({ settings, save, syncVersion }), [settings, save, syncVersion]);
  return <TournamentCtx.Provider value={value}>{children}</TournamentCtx.Provider>;
}

/** Header button + drawer. */
export function TournamentSettingsButton() {
  const c = useContext(TournamentCtx)!;
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); btnRef.current?.focus(); }, []);
  // Esc closes the drawer — handled here so it also works while the drawer chunk is still loading.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);
  return (
    <>
      <button ref={btnRef} className="settings-btn" onClick={() => { setStatus(''); setOpen(true); }} title="Thiết lập giải đấu"
        onPointerEnter={loadDrawer} onFocus={loadDrawer}>
        ⚙ {summarize(c.settings)}
      </button>
      {status && !open && <span className="small ok">{status}</span>}
      {open && (
        <ErrorBoundary onReset={close}>
          <Suspense fallback={null}>
            <SettingsDrawer
              initial={c.settings}
              syncVersion={c.syncVersion}
              onClose={close}
              onSave={async (s) => { close(); setStatus(await c.save(s)); }}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );
}
