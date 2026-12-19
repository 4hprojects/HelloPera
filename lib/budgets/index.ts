import type { CategoryAggregate } from '@/lib/analytics/aggregate';
import { money, type Money } from '@/lib/money';

/**
 * HP-048 budget arithmetic, as pure functions.
 *
 *   planned    the latest budget row for the category whose effective month is
 *              on or before the month shown. A null amount stops the budget.
 *   actual     spendingByCategory for that month: confirmed expenses net of
 *              refunds, a refund counted against the ORIGINAL purchase's
 *              category. Transfers (including loan principal), adjustments
 *              and opening balances never count.
 *   remaining  planned − actual. Signed: negative is overspend.
 *
 * No rollover (D-010): every month stands on its own planned amount.
 */

export type BudgetRow = {
  categoryId: string;
  currency: string;
  /** YYYY-MM-01 */
  effectiveMonth: string;
  /** Minor units; null means the budget stops from this month. */
  amountMinor: bigint | null;
};

export type BudgetLine = {
  categoryId: string;
  planned: Money;
  actual: Money;
  remaining: Money;
  overspent: boolean;
  /** actual / planned, 0..∞, for a progress bar. */
  ratio: number;
  /** When the budget took effect, YYYY-MM-01. */
  since: string;
};

export type BudgetSummary = {
  lines: BudgetLine[];
  planned: Money;
  actual: Money;
  remaining: Money;
  /** Net spending in categories with no budget this month, uncategorised included. */
  unbudgeted: Money;
};

/** YYYY-MM-01 for any YYYY-MM-DD or YYYY-MM. */
export function monthStart(date: string): string {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(date)) throw new Error(`bad date ${date}`);
  return `${date.slice(0, 7)}-01`;
}

/** The plan in force for `month`, per category, in one currency. */
export function plannedFor(
  rows: readonly BudgetRow[],
  month: string,
  currency: string,
): Map<string, { minor: bigint; since: string }> {
  const target = monthStart(month);
  const latest = new Map<string, BudgetRow>();
  for (const row of rows) {
    if (row.currency !== currency || row.effectiveMonth > target) continue;
    const prev = latest.get(row.categoryId);
    if (!prev || row.effectiveMonth > prev.effectiveMonth)
      latest.set(row.categoryId, row);
  }
  const out = new Map<string, { minor: bigint; since: string }>();
  for (const [id, row] of latest) {
    if (row.amountMinor !== null && row.amountMinor > 0n)
      out.set(id, { minor: row.amountMinor, since: row.effectiveMonth });
  }
  return out;
}

export function summariseBudgets(
  rows: readonly BudgetRow[],
  spending: readonly CategoryAggregate[],
  month: string,
  currency: string,
): BudgetSummary {
  const plan = plannedFor(rows, month, currency);
  const spent = new Map<string | null, bigint>();
  for (const s of spending) {
    if (s.amount.currency !== currency) continue;
    spent.set(s.categoryId, (spent.get(s.categoryId) ?? 0n) + s.amount.minor);
  }

  let plannedTotal = 0n;
  let actualTotal = 0n;
  const lines: BudgetLine[] = [];
  for (const [categoryId, { minor: planned, since }] of plan) {
    const actual = spent.get(categoryId) ?? 0n;
    plannedTotal += planned;
    actualTotal += actual;
    const remaining = planned - actual;
    lines.push({
      categoryId,
      planned: money(planned, currency),
      actual: money(actual, currency),
      remaining: money(remaining, currency),
      overspent: remaining < 0n,
      ratio: Number(actual) / Number(planned),
      since,
    });
  }

  let unbudgeted = 0n;
  for (const [id, minor] of spent) if (id === null || !plan.has(id)) unbudgeted += minor;

  // Overspent first, then the closest to their limit.
  lines.sort((a, b) => b.ratio - a.ratio);

  return {
    lines,
    planned: money(plannedTotal, currency),
    actual: money(actualTotal, currency),
    remaining: money(plannedTotal - actualTotal, currency),
    unbudgeted: money(unbudgeted, currency),
  };
}
