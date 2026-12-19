'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { formatMoney, maskMoney, type Money } from '@/lib/money';
import { PRIVACY_COOKIE } from '@/lib/privacy';

/**
 * HP-053 — privacy mode hides money figures on screen, for using HelloPera
 * where others can see it. It changes what is drawn and spoken, nothing else:
 * the data is not encrypted, and it still leaves the server in full.
 *
 * The choice is a per-device cookie, so the server renders the masked page
 * directly (no flash of real figures) and a shared or borrowed phone keeps its
 * own setting.
 */

type Privacy = { hidden: boolean; setHidden: (hidden: boolean) => void };

const PrivacyContext = createContext<Privacy>({ hidden: false, setHidden: () => {} });

export function PrivacyProvider({
  initialHidden,
  children,
}: {
  initialHidden: boolean;
  children: React.ReactNode;
}) {
  const [hidden, setHiddenState] = useState(initialHidden);
  const setHidden = useCallback((next: boolean) => {
    setHiddenState(next);
    document.cookie = next
      ? `${PRIVACY_COOKIE}=1; path=/; max-age=31536000; samesite=lax`
      : `${PRIVACY_COOKIE}=; path=/; max-age=0; samesite=lax`;
  }, []);
  const value = useMemo(() => ({ hidden, setHidden }), [hidden, setHidden]);
  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

export function usePrivacy(): Privacy {
  return useContext(PrivacyContext);
}

/** Format a figure, or its mask while privacy mode is on. */
export function useMoneyFormat(): (
  value: Money,
  options?: { showSign?: boolean },
) => string {
  const { hidden } = usePrivacy();
  return useCallback(
    (value: Money, options?: { showSign?: boolean }) =>
      hidden ? maskMoney(value) : formatMoney(value, options),
    [hidden],
  );
}
