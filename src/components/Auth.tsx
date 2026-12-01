import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/db';

export function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  return user;
}

export function AuthBox({ user }: { user: User | null }) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  if (!supabase) return <span className="muted small">Local mode (chưa cấu hình Supabase)</span>;
  if (user)
    return (
      <span className="small">
        {user.email} <button className="link" onClick={() => supabase!.auth.signOut()}>Đăng xuất</button>
      </span>
    );
  return (
    <form
      className="row small"
      onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await supabase!.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
        setMsg(error ? error.message : 'Đã gửi link đăng nhập tới email');
      }}
    >
      <input type="email" required placeholder="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button>Đăng nhập</button>
      {msg && <span className="muted">{msg}</span>}
    </form>
  );
}
