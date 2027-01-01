import { describe, expect, it } from 'vitest';
import { googleEnabled, signInErrorText } from '../src/lib/signIn';

describe('googleEnabled', () => {
  it('only when Supabase says so', () => {
    expect(googleEnabled({ external: { google: true, email: true } })).toBe(true);
    for (const s of [{ external: { google: false } }, { external: {} }, {}, null, 'x', { external: { google: 'true' } }]) expect(googleEnabled(s)).toBe(false);
  });
});

describe('signInErrorText', () => {
  it('known errors are said in Vietnamese, without the English text', () => {
    expect(signInErrorText({ code: 'email_address_not_authorized', message: 'Email address "a@b.c" cannot be used as it is not authorized' })).toMatch(/chưa gửi được email/);
    expect(signInErrorText({ message: 'Email address not authorized' })).toMatch(/chưa gửi được email/);
    expect(signInErrorText({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })).toMatch(/quá nhiều/);
    expect(signInErrorText({ code: 'validation_failed', message: 'Unable to validate' })).toMatch(/không hợp lệ/);
  });
  it('an unknown error keeps its text', () => {
    expect(signInErrorText({ message: 'Database error' })).toBe('Lỗi đăng nhập: Database error');
  });
});
