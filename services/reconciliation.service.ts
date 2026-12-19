import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fromDatabase, type Money } from '@/lib/money';

/**
 * HP-046 — statement reconciliation.
 *
 * Reads go through the user's own client (RLS: select own). Writes go through
 * the `reconcile_account` / `void_reconciliation` RPCs, which check ownership,
 * archive state and the ledger freeze, post at most one explicit adjustment
 * and write the audit row in the same transaction.
 */

export type ReconciliationStatus = 'matched' | 'adjusted' | 'unreconciled';

export type Reconciliation = {
  id: string;
  statementDate: string;
  statementBalance: Money;
  ledgerBalance: Money;
  difference: Money;
  status: ReconciliationStatus;
  adjustmentTransactionId: string | null;
  note: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
};

export type ReconcileResult = {
  id: string;
  status: ReconciliationStatus;
  ledgerBalance: string;
  difference: string;
  replayed: boolean;
};

export class ReconciliationError extends Error {}

type Row = {
  id: string;
  statement_date: string;
  statement_balance: string;
  ledger_balance: string;
  difference: string;
  status: ReconciliationStatus;
  adjustment_transaction_id: string | null;
  note: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
};

/** Money leaves the database as text (HP-005), never as a JSON number. */
const COLUMNS =
  'id, statement_date, statement_balance::text, ledger_balance::text, difference::text, status, adjustment_transaction_id, note, voided_at, void_reason, created_at';

export async function listReconciliations(
  accountId: string,
  currency: string,
  limit = 24,
): Promise<Reconciliation[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('account_reconciliations')
    .select(COLUMNS)
    .eq('account_id', accountId)
    .order('statement_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)
    .returns<Row[]>();
  if (error) throw new Error('Could not load reconciliations.');
  return (data ?? []).map((r) => ({
    id: r.id,
    statementDate: r.statement_date,
    statementBalance: fromDatabase(r.statement_balance, currency),
    ledgerBalance: fromDatabase(r.ledger_balance, currency),
    difference: fromDatabase(r.difference, currency),
    status: r.status,
    adjustmentTransactionId: r.adjustment_transaction_id,
    note: r.note,
    voidedAt: r.voided_at,
    voidReason: r.void_reason,
    createdAt: r.created_at,
  }));
}

/** Map the RPCs' stable codes to messages a person can act on. */
export function reconciliationMessage(message: string): string {
  if (message.includes('FINANCIAL_WRITES_DISABLED')) {
    return 'HelloPera is temporarily read-only. Please try again later.';
  }
  if (message.includes('ACCOUNT_NOT_FOUND')) return 'That account is unavailable.';
  if (message.includes('ACCOUNT_ARCHIVED')) {
    return 'That account is archived. Restore it before reconciling.';
  }
  if (message.includes('RECONCILIATION_REASON_REQUIRED')) {
    return 'Say why the statement and HelloPera differ before adjusting.';
  }
  if (message.includes('RECONCILIATION_FUTURE_DATE')) {
    return 'The statement date cannot be in the future.';
  }
  if (message.includes('RECONCILIATION_ALREADY_VOIDED'))
    return 'That reconciliation was already undone.';
  if (message.includes('RECONCILIATION_NOT_FOUND'))
    return 'That reconciliation is unavailable.';
  if (message.includes('REQUEST_ALREADY_USED')) {
    return 'This form was already submitted with different values. Reload the page and try again.';
  }
  if (message.includes('ACCOUNT_DELETION_IN_PROGRESS')) {
    return 'Your account is being deleted, so it cannot change.';
  }
  return 'We could not save this reconciliation. Please try again.';
}

export async function reconcileAccount(
  userId: string,
  input: {
    requestId: string;
    accountId: string;
    statementDate: string;
    statementBalance: string;
    adjust: boolean;
    note?: string;
  },
): Promise<ReconcileResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc('reconcile_account', {
    p_user_id: userId,
    p_request_id: input.requestId,
    p_account_id: input.accountId,
    p_statement_date: input.statementDate,
    // Sent as a string so PostgREST hands PostgreSQL the exact decimal.
    p_statement_balance: input.statementBalance,
    p_adjust: input.adjust,
    p_note: input.note || null,
  });
  if (error) throw new ReconciliationError(reconciliationMessage(error.message));
  const r = data as {
    id: string;
    status: ReconciliationStatus;
    ledger_balance: string;
    difference: string;
    replayed: boolean;
  };
  return {
    id: r.id,
    status: r.status,
    ledgerBalance: r.ledger_balance,
    difference: r.difference,
    replayed: r.replayed,
  };
}

export async function voidReconciliation(
  userId: string,
  id: string,
  reason: string,
): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc('void_reconciliation', {
    p_user_id: userId,
    p_id: id,
    p_reason: reason,
  });
  if (error) throw new ReconciliationError(reconciliationMessage(error.message));
}
