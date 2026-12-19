import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { deriveQuickDefaults, type QuickDefaults } from '@/lib/finance/quick-entry';
import type { TransactionType } from '@/lib/finance/types';
import { getTransaction } from '@/services/transaction.service';
import { toDecimalString } from '@/lib/money';

/** HP-047: defaults from the 60 most recent entries. One RLS-scoped read. */
export async function quickEntryDefaults(
  usableAccounts: ReadonlySet<string>,
): Promise<QuickDefaults> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('transactions')
    .select('type, status, source_account_id, destination_account_id, category_id')
    .order('created_at', { ascending: false })
    // Rows written in one statement share created_at; the later date wins the tie.
    .order('transaction_date', { ascending: false })
    .limit(60)
    .returns<
      Array<{
        type: TransactionType;
        status: 'confirmed' | 'voided';
        source_account_id: string | null;
        destination_account_id: string | null;
        category_id: string | null;
      }>
    >();
  // Defaults are a convenience: a failed read falls back to a plain form.
  if (error) return deriveQuickDefaults([], usableAccounts);
  return deriveQuickDefaults(
    (data ?? []).map((r) => ({
      type: r.type,
      status: r.status,
      sourceAccountId: r.source_account_id,
      destinationAccountId: r.destination_account_id,
      categoryId: r.category_id,
    })),
    usableAccounts,
  );
}

export type DuplicatePrefill = {
  type: TransactionType;
  amount: string;
  sourceAccountId: string | null;
  destinationAccountId: string | null;
  categoryId: string | null;
  merchantName: string;
  description: string;
};

const DUPLICABLE: ReadonlySet<TransactionType> = new Set([
  'expense',
  'income',
  'transfer',
]);

/** HP-047: a past entry as a starting point. The date is always today's. */
export async function duplicatePrefill(id: string): Promise<DuplicatePrefill | null> {
  const tx = await getTransaction(id);
  if (!tx || !DUPLICABLE.has(tx.type)) return null;
  return {
    type: tx.type,
    amount: toDecimalString(tx.amount.minor),
    sourceAccountId: tx.source_account_id,
    destinationAccountId: tx.destination_account_id,
    categoryId: tx.category_id,
    merchantName: tx.merchant_name ?? '',
    description: tx.description ?? '',
  };
}
