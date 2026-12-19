import type { TransactionType } from './types';

/**
 * HP-047 quick-entry defaults, from the person's own recent entries.
 *
 * Nothing is guessed: the form starts on the account they used last for the
 * same kind of entry, and offers the categories they used most recently.
 * Every default stays one tap from changing.
 */

export type RecentEntry = {
  type: TransactionType;
  status: 'confirmed' | 'voided';
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  categoryId: string | null;
};

export type QuickDefaults = {
  /** Last account used as the source, per entry type. */
  source: Partial<Record<TransactionType, string>>;
  /** Last account used as the destination, per entry type. */
  destination: Partial<Record<TransactionType, string>>;
  /** Most recent distinct categories, newest first, per entry type. */
  categories: { expense: string[]; income: string[] };
};

export const RECENT_CATEGORY_LIMIT = 5;

/** `rows` newest first. Voided entries and opening balances teach nothing. */
export function deriveQuickDefaults(
  rows: readonly RecentEntry[],
  usableAccounts: ReadonlySet<string>,
): QuickDefaults {
  const out: QuickDefaults = {
    source: {},
    destination: {},
    categories: { expense: [], income: [] },
  };
  for (const r of rows) {
    if (r.status !== 'confirmed' || r.type === 'opening_balance') continue;
    if (r.sourceAccountId && usableAccounts.has(r.sourceAccountId))
      out.source[r.type] ??= r.sourceAccountId;
    if (r.destinationAccountId && usableAccounts.has(r.destinationAccountId))
      out.destination[r.type] ??= r.destinationAccountId;
    if (r.categoryId && (r.type === 'expense' || r.type === 'income')) {
      const list = out.categories[r.type];
      if (list.length < RECENT_CATEGORY_LIMIT && !list.includes(r.categoryId))
        list.push(r.categoryId);
    }
  }
  return out;
}
