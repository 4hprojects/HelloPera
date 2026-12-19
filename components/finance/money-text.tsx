'use client';

import { MASKED_MONEY_LABEL, type Money } from '@/lib/money';
import { useMoneyFormat, usePrivacy } from '@/components/privacy/privacy-provider';

/**
 * A figure inside running text ("Short by about ₱1,200.00"), for places that
 * used formatMoney directly. Follows privacy mode (HP-053); styling is the
 * caller's.
 */
export function MoneyText({ value, showSign }: { value: Money; showSign?: boolean }) {
  const format = useMoneyFormat();
  const { hidden } = usePrivacy();
  return (
    <span aria-label={hidden ? MASKED_MONEY_LABEL : undefined}>
      {format(value, { showSign })}
    </span>
  );
}
