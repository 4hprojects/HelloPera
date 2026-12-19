import { describe, expect, it } from 'vitest';
import { CAPTCHA_FIELD, captchaFrom } from './captcha';

function form(token?: string): FormData {
  const data = new FormData();
  if (token !== undefined) data.set(CAPTCHA_FIELD, token);
  return data;
}

describe('captchaFrom', () => {
  it('sends no token when Turnstile is not configured', () => {
    expect(captchaFrom(form('abc'), false)).toEqual({ ok: true, token: undefined });
  });

  it('passes the token through when configured', () => {
    expect(captchaFrom(form(' abc '), true)).toEqual({ ok: true, token: 'abc' });
  });

  it('refuses a missing or blank token when configured', () => {
    expect(captchaFrom(form(), true)).toEqual({ ok: false });
    expect(captchaFrom(form('  '), true)).toEqual({ ok: false });
  });
});

describe('strict auth forms accept the Turnstile field', () => {
  it('lets a real Turnstile submission through every protected form', async () => {
    const { FORMS } = await import('@/schemas/forms');
    const { isAllowedForm } = await import('@/lib/validation/form');
    const cases = [
      [FORMS.auth.loginWithEmail, { email: 'a@example.test', password: 'x' }],
      [FORMS.auth.requestPasswordReset, { email: 'a@example.test' }],
      [
        FORMS.auth.registerWithEmail,
        {
          firstName: 'A',
          lastName: 'B',
          email: 'a@example.test',
          password: 'x',
          confirmPassword: 'x',
        },
      ],
      [FORMS.account.deleteAccount, { password: 'x', confirmation: 'DELETE' }],
    ] as const;
    for (const [schema, fields] of cases) {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      form.set(CAPTCHA_FIELD, 'token-from-cloudflare');
      expect(isAllowedForm(form, schema)).toBe(true);
      form.set('role', 'admin');
      expect(isAllowedForm(form, schema)).toBe(false);
    }
  });
});
