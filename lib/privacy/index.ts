/** HP-053 — the per-device privacy-mode cookie. Present with value 1 = on. */
export const PRIVACY_COOKIE = 'hp_privacy';

export function privacyFromCookie(value: string | undefined): boolean {
  return value === '1';
}
