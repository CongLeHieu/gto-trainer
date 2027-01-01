// Sign-in methods and errors (docs/SIGN-IN.md). Pure.

/** Is Google sign-in on, from the public answer of Supabase `GET /auth/v1/settings`? Anything unexpected: off. */
export function googleEnabled(settings: unknown): boolean {
  return (settings as { external?: { google?: unknown } } | null)?.external?.google === true;
}

/** Message in Vietnamese for an error of supabase-js when a sign-in link is asked for. */
export function signInErrorText(e: { code?: string; message: string }): string {
  // The default mail service of Supabase only writes to members of the project's team.
  if (e.code === 'email_address_not_authorized' || /not authorized/i.test(e.message)) return 'App chưa gửi được email tới địa chỉ này.';
  if (e.code === 'over_email_send_rate_limit' || e.code === 'over_request_rate_limit') return 'Vừa gửi quá nhiều email đăng nhập. Chờ ít phút rồi thử lại.';
  if (e.code === 'email_address_invalid' || e.code === 'validation_failed') return 'Địa chỉ email không hợp lệ.';
  return `Lỗi đăng nhập: ${e.message}`;
}
