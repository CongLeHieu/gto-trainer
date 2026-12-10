import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/db';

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

/** The sign-in popover: the form stays in the DOM (hidden when closed); Esc / outside click close it, focus back to the button. */
function SignIn() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const close = () => { setOpen(false); btn.current?.focus(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // An outside click closes it; focus goes back to the button unless the click focused another control.
    const onDown = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      setOpen(false);
      setTimeout(() => { if (document.activeElement === document.body) btn.current?.focus(); });
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open]);
  return (
    <div className="hdr-auth" ref={box}>
      <button ref={btn} aria-expanded={open} aria-controls="auth-popover" onClick={() => setOpen((o) => !o)}>Đăng nhập</button>
      <div id="auth-popover" className="hdr-popover panel" hidden={!open}>
        <form
          className="row small"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
              setMsg(error ? error.message : 'Đã gửi link đăng nhập tới email');
            } catch (err) { setMsg(`Lỗi đăng nhập: ${(err as Error).message}`); }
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
