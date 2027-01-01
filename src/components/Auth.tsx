import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { User } from '@supabase/supabase-js';
import { flushSync } from 'react-dom';
import { authLoadState, authStartupDone, getSupabase, googleSignInEnabled, onSupabaseReady, restoreSession, SUPABASE_LOAD_MSG, SupabaseLoadError, supabaseConfigured } from '../lib/db';
import { signInErrorText } from '../lib/signIn';
import { signOutAfter } from '../lib/signOut';
import { useSettingsDialogOpen } from './TournamentSettings';
import { flushBeginner } from './beginner';
import { clearSignInLinkError, signInLink } from './signInLink';
import { useDismiss } from './useDismiss';

export function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    // The client is a lazy chunk (B-66a): the listener attaches whenever it loads (at startup for a stored session or an
    // auth callback URL, see main.tsx; else when the sign-in UI is used). supabase-js v2 emits INITIAL_SESSION first, so
    // this single listener is the only source of truth (a separate getUser() call could resolve late and overwrite a
    // newer SIGNED_OUT state). The first event also ends the header's "restoring session" state.
    let unsubscribe: (() => void) | undefined;
    const stop = onSupabaseReady((c) => {
      const { data } = c.auth.onAuthStateChange((_e, s) => {
        if (s) clearSignInLinkError(); // already signed in: an old link does not matter
        // Rendered before the restore ends: a hand answered in between would be neither held (onRestored) nor saved (B-66c).
        flushSync(() => setUser(s?.user ?? null));
        authStartupDone(s?.user.id ?? null);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    });
    return () => { stop(); unsubscribe?.(); };
  }, []);
  return user;
}

/** Loading state of the account module (startup restore, consecutive load failures). */
const useAuthLoad = () => useSyncExternalStore(authLoadState.subscribe, authLoadState.get, authLoadState.get);

/** "Thử lại" (and, after a second consecutive failure, "Tải lại trang": a redeploy may have replaced the chunk). */
function LoadRetry({ retry }: { retry: () => void }) {
  const { failures } = useAuthLoad();
  return (
    <>
      <button type="button" className="link" onClick={retry}>Thử lại</button>
      {failures >= 2 && <> · <button type="button" className="link" onClick={() => location.reload()}>Tải lại trang</button></>}
    </>
  );
}

/**
 * Header auth (B-70): "Lưu trên máy này" chip, or the truncated email + Đăng xuất, or a "Đăng nhập" button with a popover form.
 * While a stored session is being restored at startup: "Đang khôi phục phiên…"; if that load failed: an error chip with
 * "Thử lại" (QA B-66a R-3 / T-2 / T-4).
 */
export function AuthBox({ user }: { user: User | null }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const { startup } = useAuthLoad();
  const signOut = async () => {
    setBusy(true);
    setMsg('');
    try {
      // An unsynced beginner-mode change is written first, and the sign-out waits for it (bounded): auth-js does not
      // order an in-flight updateUser before signOut, and its late answer would restore the session (QA B-66a R-1).
      const writes = flushBeginner();
      const err = await signOutAfter((await getSupabase())!.auth, writes);
      if (err) setMsg(err);
    } catch (e) { setMsg((e as Error).message); }
    finally { setBusy(false); }
  };
  if (!supabaseConfigured) return <span className="muted small hdr-chip" title="Bản này không có tài khoản: mọi thứ lưu trong trình duyệt"><span className="hdr-long">Lưu trên máy này</span><span className="hdr-short">Trên máy</span></span>;
  if (user)
    return (
      <span className="small hdr-user">
        <span className="hdr-email" title={user.email}>{user.email}</span>
        <button className="link" onClick={signOut} disabled={busy} aria-busy={busy}>{busy ? 'Đang đăng xuất…' : 'Đăng xuất'}</button>
        {msg && <span className="error"> {msg}</span>}
      </span>
    );
  if (startup === 'restoring') return <span className="muted small hdr-chip" role="status">Đang khôi phục phiên…</span>;
  if (startup === 'failed')
    return (
      <span className="error small hdr-chip hdr-load-error" role="alert" title={SUPABASE_LOAD_MSG}>
        Lỗi tải phiên<span className="sr-only">: {SUPABASE_LOAD_MSG}</span>. <LoadRetry retry={restoreSession} />
      </span>
    );
  return <SignIn />;
}

/** Google's "G", in its own colours (their branding rules for the button). */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/** Starts loading the client ahead of a sign-in (hover / focus of "Đăng nhập"); never rejects. */
const prefetchSupabase = () => { getSupabase().catch(() => {}); };

/**
 * The sign-in popover: the form stays in the DOM (hidden when closed). Esc / outside click / Tab out of it / opening the
 * settings dialog close it; focus returns to the button only if it was inside. A sign-in result that arrives after it
 * was closed reopens it (without taking focus) so the message is not lost. It starts open when a sign-in link failed (B-66e).
 */
function SignIn() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const { error: linkErr } = signInLink.use();
  const [open, setOpen] = useState(!!linkErr);
  const [loadErr, setLoadErr] = useState(false); // the supabase-js chunk failed to load (offline): error + "Thử lại"
  const [sending, setSending] = useState(false); // chunk load + request in flight: one link per submit (QA B-66a T-3)
  const [google, setGoogle] = useState(false); // Google sign-in is on in Supabase: show its button
  const [leaving, setLeaving] = useState(false); // on the way to Google's page
  const settingsOpen = useSettingsDialogOpen();
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (settingsOpen) setOpen(false); }, [settingsOpen]);
  useEffect(() => {
    if (!open || google) return;
    let live = true;
    void googleSignInEnabled().then((on) => { if (live && on) setGoogle(true); });
    return () => { live = false; };
  }, [open, google]);
  // Back from Google's page can restore this page as it was left: the button works again.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setLeaving(false); };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);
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
  /** A failed sign-in: the chunk did not load (error + "Thử lại"), or an error of the request. */
  const failed = (err: unknown) => {
    if (err instanceof SupabaseLoadError) { setMsg(''); setLoadErr(true); setOpen(true); }
    else result(signInErrorText(err as Error));
  };
  /** Leaves for Google's page; Google comes back to the app with the session in the URL, like a sign-in link. */
  const withGoogle = async () => {
    if (leaving) return;
    setLeaving(true);
    setMsg('');
    clearSignInLinkError();
    try {
      const { error } = await (await getSupabase())!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
      if (error) throw error;
      setLoadErr(false);
    } catch (err) { setLeaving(false); failed(err); }
  };
  return (
    <div className="hdr-auth" ref={box}>
      <button ref={btn} aria-expanded={open} aria-controls="auth-popover" onClick={toggle} onPointerEnter={prefetchSupabase} onFocus={prefetchSupabase}>Đăng nhập</button>
      <div id="auth-popover" className="hdr-popover panel" hidden={!open}>
        {linkErr && <p className="error small" role="alert">{linkErr}</p>}
        {google && (
          <>
            <button type="button" className="google-btn" onClick={withGoogle} disabled={leaving} aria-busy={leaving}>
              <GoogleMark />{leaving ? 'Đang mở trang Google…' : 'Đăng nhập bằng Google'}
            </button>
            <p className="muted small">Hoặc nhận link đăng nhập qua email:</p>
          </>
        )}
        <form
          className="row small"
          onSubmit={async (e) => {
            e.preventDefault();
            if (sending) return;
            setSending(true);
            setMsg('');
            clearSignInLinkError();
            try {
              const { error } = await (await getSupabase())!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
              setLoadErr(false);
              result(error ? signInErrorText(error) : 'Đã gửi link đăng nhập tới email');
            } catch (err) {
              failed(err);
            } finally {
              // A click on the submit left focus on it, and disabling it dropped focus to the body: give it back.
              const lost = document.activeElement === document.body || document.activeElement === submit.current;
              flushSync(() => setSending(false));
              if (lost && box.current && !box.current.querySelector('#auth-popover')?.hasAttribute('hidden')) submit.current?.focus();
            }
          }}
        >
          <label className="sr-only" htmlFor="auth-email">Email</label>
          <input ref={input} id="auth-email" type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button ref={submit} disabled={sending} aria-busy={sending}>Đăng nhập</button>
          {(sending || msg) && <span className="muted" role="status">{sending ? 'Đang gửi link…' : msg}</span>}
        </form>
        {loadErr && (
          <p className="error small" role="alert">
            {SUPABASE_LOAD_MSG}. <LoadRetry retry={load} />
          </p>
        )}
      </div>
    </div>
  );
}
