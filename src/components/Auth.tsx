import { useEffect, useState } from 'react';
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

export function AuthBox({ user }: { user: User | null }) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const signOut = async () => {
    try {
      const { error } = await supabase!.auth.signOut();
      if (error) setMsg(error.message);
    } catch (e) { setMsg((e as Error).message); }
  };
  if (!supabase) return <span className="muted small">Local mode (chưa cấu hình Supabase)</span>;
  if (user)
    return (
      <span className="small">
        {user.email} <button className="link" onClick={signOut}>Đăng xuất</button>
        {msg && <span className="error"> {msg}</span>}
      </span>
    );
  return (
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
      <input id="auth-email" type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button>Đăng nhập</button>
      {msg && <span className="muted">{msg}</span>}
    </form>
  );
}
