import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fromDatabase } from '@/lib/money';
import { spendingByCategory } from '@/lib/analytics/aggregate';
import { endOfMonth } from '@/lib/analytics/series';
import {
  monthStart,
  summariseBudgets,
  type BudgetRow,
  type BudgetSummary,
} from '@/lib/budgets';
import { fetchAnalyticsRows, resolveCategoryNames } from '@/services/analytics.service';

/**
 * HP-048 — monthly category budgets.
 *
 * Reads use the session client (RLS: select own). The single write goes
 * through `set_budget`, which checks the category is the caller's or a system
 * one, active and usable for expenses. Actual spending is never stored: it is
 * recomputed from the same snapshot and rules analytics uses, so a budget can
 * never disagree with the analytics page for the same month.
 */

export class BudgetError extends Error {}

type Row = {
  category_id: string;
  currency_code: string;
  effective_month: string;
  amount: string | null;
};

export async function listBudgetRows(): Promise<BudgetRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('budgets')
    .select('category_id, currency_code, effective_month, amount::text')
    .order('effective_month', { ascending: true })
    .returns<Row[]>();
  if (error) throw new Error(`Could not load budgets: ${error.code}`);
  return (data ?? []).map((r) => ({
    categoryId: r.category_id,
    currency: r.currency_code,
    effectiveMonth: r.effective_month,
    amountMinor: r.amount === null ? null : fromDatabase(r.amount, r.currency_code).minor,
  }));
}

export type BudgetOverview = BudgetSummary & {
  month: string;
  names: Map<string, string>;
};

export async function budgetOverview(
  month: string,
  currency: string,
): Promise<BudgetOverview> {
  const from = monthStart(month);
  const [rows, spendingRows] = await Promise.all([
    listBudgetRows(),
    fetchAnalyticsRows({ from, to: endOfMonth(from) }),
  ]);
  const summary = summariseBudgets(
    rows,
    spendingByCategory(spendingRows, currency),
    from,
    currency,
  );
  const names = await resolveCategoryNames(summary.lines.map((l) => l.categoryId));
  return { ...summary, month: from, names };
}

const MESSAGES: Record<string, string> = {
  CATEGORY_NOT_FOUND: 'Choose one of your expense categories.',
  BUDGET_INVALID_AMOUNT: 'Enter an amount above zero, to the centavo.',
  BUDGET_INVALID_CURRENCY: 'Choose a currency.',
  FINANCIAL_WRITES_DISABLED:
    'Saving is paused for maintenance. Your records are safe; try again later.',
};

export function budgetMessage(raw: string): string | null {
  for (const [code, text] of Object.entries(MESSAGES))
    if (raw.includes(code)) return text;
  return null;
}

export async function setBudget(
  userId: string,
  input: { categoryId: string; month: string; amount?: string; currencyCode: string },
): Promise<string> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc('set_budget', {
    p_user_id: userId,
    p_category_id: input.categoryId,
    p_currency: input.currencyCode,
    p_month: input.month,
    p_amount: input.amount ?? null,
  });
  if (error) {
    const friendly = budgetMessage(error.message);
    if (friendly) throw new BudgetError(friendly);
    throw new Error(`set_budget failed: ${error.code}`);
  }
  return data as string;
}
