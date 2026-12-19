import { money, type Money } from '@/lib/money';

/**
 * HP-049 goal arithmetic. Allocations are earmarks of money already in the
 * goal's account, so none of this touches balances, net worth or cash flow.
 */

export type GoalProgress = {
  saved: Money;
  target: Money;
  /** target − saved, floored at zero. */
  toGo: Money;
  /** 0..100, whole percent, capped. */
  percent: number;
  reached: boolean;
  /** Whole calendar months from today to the target date, at least 1; null without a date. */
  monthsLeft: number | null;
  /** toGo spread over monthsLeft, rounded UP to the centavo; null without a date or once reached. */
  perMonth: Money | null;
  /** The target date has passed and the goal is not reached. */
  overdue: boolean;
};

function monthsBetween(today: string, target: string): number {
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const [gy, gm, gd] = target.split('-').map(Number) as [number, number, number];
  let months = (gy - ty) * 12 + (gm - tm);
  if (gd < td) months -= 1;
  return months;
}

export function goalProgress(input: {
  targetMinor: bigint;
  savedMinor: bigint;
  currency: string;
  targetDate: string | null;
  today: string;
}): GoalProgress {
  const { targetMinor, savedMinor, currency, targetDate, today } = input;
  const toGo = targetMinor > savedMinor ? targetMinor - savedMinor : 0n;
  const reached = toGo === 0n;
  const percent = Math.min(100, Math.floor(Number((savedMinor * 100n) / targetMinor)));
  const overdue = !reached && targetDate !== null && targetDate < today;
  const monthsLeft =
    targetDate === null ? null : Math.max(1, monthsBetween(today, targetDate));
  const perMonth =
    monthsLeft === null || reached || overdue
      ? null
      : money((toGo + BigInt(monthsLeft) - 1n) / BigInt(monthsLeft), currency);
  return {
    saved: money(savedMinor, currency),
    target: money(targetMinor, currency),
    toGo: money(toGo, currency),
    percent,
    reached,
    monthsLeft,
    perMonth,
    overdue,
  };
}

/** What is still free to earmark in an account, and any shortfall after spending. */
export function earmarkState(
  balanceMinor: bigint,
  earmarkedMinor: bigint,
  currency: string,
) {
  const free = balanceMinor - earmarkedMinor;
  return {
    earmarked: money(earmarkedMinor, currency),
    free: money(free > 0n ? free : 0n, currency),
    underfundedBy: free < 0n ? money(-free, currency) : null,
  };
}
