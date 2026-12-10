import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/db';
import { useSettingsDialogOpen } from './TournamentSettings';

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
 * settings dialog close it; Esc returns focus to the button only if focus was inside. A sign-in result that arrives
 * after it was closed reopens it (without taking focus) so the message is not lost.
 */
function SignIn() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  // 'focus': opened by the button (focus goes to the email field); 'show': reopened to show a result.
  const [open, setOpen] = useState<false | 'focus' | 'show'>(false);
  const settingsOpen = useSettingsDialogOpen();
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (settingsOpen) setOpen(false); }, [settingsOpen]);
  useEffect(() => {
    if (!open) return;
    if (open === 'focus') input.current?.focus();
    const el = box.current!;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const inside = el.contains(document.activeElement);
      setOpen(false);
      if (inside) btn.current?.focus();
    };
    // An outside click closes it; if focus was inside, it goes back to the button (without scrolling) unless the click
    // focused another control. Focus elsewhere (e.g. the popover reopened to show a result) is left alone.
    const onDown = (e: PointerEvent) => {
      if (el.contains(e.target as Node)) return;
      const inside = el.contains(document.activeElement);
      setOpen(false);
      if (inside) setTimeout(() => { if (document.activeElement === document.body) btn.current?.focus({ preventScroll: true }); });
    };
    // Focus moved (Tab) to a control outside: close without moving focus. relatedTarget is null for clicks on
    // non-focusable areas (handled by onDown) and window switches (kept open).
    const onFocusOut = (e: FocusEvent) => { if (e.relatedTarget && !el.contains(e.relatedTarget as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    el.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      el.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);
  const result = (m: string) => { setMsg(m); setOpen((o) => o || 'show'); };
  return (
    <div className="hdr-auth" ref={box}>
      <button ref={btn} aria-expanded={!!open} aria-controls="auth-popover" onClick={() => setOpen((o) => (o ? false : 'focus'))}>Đăng nhập</button>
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
