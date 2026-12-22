import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { flushSync } from 'react-dom';
import { getSupabase, onSupabaseReady, SUPABASE_LOAD_MSG, SupabaseLoadError, supabaseConfigured } from '../lib/db';
import { useSettingsDialogOpen } from './TournamentSettings';
import { flushBeginner } from './beginner';
import { useDismiss } from './useDismiss';

export function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    // The client is a lazy chunk (B-66a): the listener attaches whenever it loads (at startup for a stored session or an
    // auth callback URL, see main.tsx; else when the sign-in UI is used). supabase-js v2 emits INITIAL_SESSION first, so
    // this single listener is the only source of truth (a separate getUser() call could resolve late and overwrite a
    // newer SIGNED_OUT state).
    let unsubscribe: (() => void) | undefined;
    const stop = onSupabaseReady((c) => {
      const { data } = c.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => { stop(); unsubscribe?.(); };
  }, []);
  return user;
}

/** Header auth (B-70): "Local mode" chip, or the truncated email + Đăng xuất, or a "Đăng nhập" button with a popover form. */
export function AuthBox({ user }: { user: User | null }) {
  const [msg, setMsg] = useState('');
  const signOut = async () => {
    try {
      flushBeginner(); // an unsynced beginner-mode change is written first (supabase-js runs auth calls in order)
      const { error } = await (await getSupabase())!.auth.signOut();
      if (error) setMsg(error.message);
    } catch (e) { setMsg((e as Error).message); }
  };
  if (!supabaseConfigured) return <span className="muted small hdr-chip" title="chưa cấu hình Supabase">Local mode</span>;
  if (user)
    return (
      <span className="small hdr-user">
        <span className="hdr-email" title={user.email}>{user.email}</span>
        <button className="link" onClick={signOut}>Đăng xuất</button>
        {msg && <span className="error"> {msg}</span>}
      </span>
    );
  return <SignIn />;
}

/** Starts loading the client ahead of a sign-in (hover / focus of "Đăng nhập"); never rejects. */
const prefetchSupabase = () => { getSupabase().catch(() => {}); };

/**
 * The sign-in popover: the form stays in the DOM (hidden when closed). Esc / outside click / Tab out of it / opening the
 * settings dialog close it; focus returns to the button only if it was inside. A sign-in result that arrives after it
 * was closed reopens it (without taking focus) so the message is not lost.
 */
function SignIn() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const [loadErr, setLoadErr] = useState(false); // the supabase-js chunk failed to load (offline): error + "Thử lại"
  const settingsOpen = useSettingsDialogOpen();
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (settingsOpen) setOpen(false); }, [settingsOpen]);
  const close = (e?: Event) => {
    // During a focusout the active element is already the body: Tab out never pulls focus back.
    const inside = box.current?.contains(document.activeElement);
    setOpen(false);
    if (!inside) return;
    // A click outside moves focus itself (to the clicked control, or to the body): only a lost focus comes back.
    if (e?.type === 'pointerdown') setTimeout(() => { if (document.activeElement === document.body) btn.current?.focus({ preventScroll: true }); });
    else btn.current?.focus();
  };
  useDismiss(box, close, { active: open });
  /** Loads the client (memoised; a failed load is tried again): on open and "Thử lại". */
  const load = () => getSupabase().then(() => setLoadErr(false), () => setLoadErr(true));
  const toggle = () => {
    if (open) return close();
    load();
    flushSync(() => setOpen(true)); // shown now, so the email field can take focus
    input.current?.focus();
  };
  const result = (m: string) => { setMsg(m); setOpen(true); };
  return (
    <div className="hdr-auth" ref={box}>
      <button ref={btn} aria-expanded={open} aria-controls="auth-popover" onClick={toggle} onPointerEnter={prefetchSupabase} onFocus={prefetchSupabase}>Đăng nhập</button>
      <div id="auth-popover" className="hdr-popover panel" hidden={!open}>
        <form
          className="row small"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const { error } = await (await getSupabase())!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
              setLoadErr(false);
              result(error ? error.message : 'Đã gửi link đăng nhập tới email');
            } catch (err) {
              if (err instanceof SupabaseLoadError) { setMsg(''); setLoadErr(true); setOpen(true); }
              else result(`Lỗi đăng nhập: ${(err as Error).message}`);
            }
          }}
        >
          <label className="sr-only" htmlFor="auth-email">Email</label>
          <input ref={input} id="auth-email" type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button>Đăng nhập</button>
          {msg && <span className="muted" role="status">{msg}</span>}
        </form>
        {loadErr && (
          <p className="error small" role="alert">
            {SUPABASE_LOAD_MSG}. <button type="button" className="link" onClick={load}>Thử lại</button>
          </p>
        )}
      </div>
    </div>
  );
}
