import 'server-only';

import { cookies } from 'next/headers';
import { formatMoney, maskMoney, type Money } from '@/lib/money';
import { PRIVACY_COOKIE, privacyFromCookie } from '@/lib/privacy';

/** Whether this request asked for privacy mode (HP-053). */
export async function privacyHidden(): Promise<boolean> {
  return privacyFromCookie((await cookies()).get(PRIVACY_COOKIE)?.value);
}

/**
 * formatMoney for server components: the mask instead of the figure while
 * privacy mode is on. Client components use `useMoneyFormat` instead.
 */
export async function moneyFormatter(): Promise<
  (value: Money, options?: { showSign?: boolean }) => string
> {
  const hidden = await privacyHidden();
  return (value, options) => (hidden ? maskMoney(value) : formatMoney(value, options));
}
