import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { flushSync } from 'react-dom';
import { supabase } from '../lib/db';
import { useSettingsDialogOpen } from './TournamentSettings';
import { flushBeginner } from './beginner';
import { useDismiss } from './useDismiss';

export function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    if (!supabase) return;
    // supabase-js v2 emits INITIAL_SESSION first, so this single listener is the only source of truth
    // (a separate getUser() call could resolve late and overwrite a newer SIGNED_OUT state).
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  return user;
}

/** Header auth (B-70): "Local mode" chip, or the truncated email + Đăng xuất, or a "Đăng nhập" button with a popover form. */
export function AuthBox({ user }: { user: User | null }) {
  const [msg, setMsg] = useState('');
  const signOut = async () => {
    try {
      flushBeginner(); // an unsynced beginner-mode change is written first (supabase-js runs auth calls in order)
      const { error } = await supabase!.auth.signOut();
      if (error) setMsg(error.message);
    } catch (e) { setMsg((e as Error).message); }
  };
  if (!supabase) return <span className="muted small hdr-chip" title="chưa cấu hình Supabase">Local mode</span>;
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

/**
 * The sign-in popover: the form stays in the DOM (hidden when closed). Esc / outside click / Tab out of it / opening the
 * settings dialog close it; focus returns to the button only if it was inside. A sign-in result that arrives after it
 * was closed reopens it (without taking focus) so the message is not lost.
 */
function SignIn() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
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
  const toggle = () => {
    if (open) return close();
    flushSync(() => setOpen(true)); // shown now, so the email field can take focus
    input.current?.focus();
  };
  const result = (m: string) => { setMsg(m); setOpen(true); };
  return (
    <div className="hdr-auth" ref={box}>
      <button ref={btn} aria-expanded={open} aria-controls="auth-popover" onClick={toggle}>Đăng nhập</button>
      <div id="auth-popover" className="hdr-popover panel" hidden={!open}>
        <form
          className="row small"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
              result(error ? error.message : 'Đã gửi link đăng nhập tới email');
            } catch (err) { result(`Lỗi đăng nhập: ${(err as Error).message}`); }
          }}
        >
          <label className="sr-only" htmlFor="auth-email">Email</label>
          <input ref={input} id="auth-email" type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button>Đăng nhập</button>
          {msg && <span className="muted" role="status">{msg}</span>}
        </form>
      </div>
    </div>
  );
}
