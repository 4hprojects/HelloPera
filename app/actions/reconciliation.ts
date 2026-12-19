'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { log } from '@/lib/log';
import { assertWritesEnabled, WritesDisabledError } from '@/lib/ops/kill-switches';
import { formRejected, REJECTED_FORM } from '@/lib/validation/form';
import { FORMS } from '@/schemas/forms';
import {
  reconcileAccountSchema,
  voidReconciliationSchema,
} from '@/schemas/finance.schema';
import {
  reconcileAccount,
  ReconciliationError,
  voidReconciliation,
} from '@/services/reconciliation.service';
import type { ActionState } from '@/app/actions/auth';

function fieldErrorsFrom(error: {
  issues: Array<{ path: PropertyKey[]; message: string }>;
}) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

function revalidateLedger(accountId: string) {
  revalidatePath(`/accounts/${accountId}/reconcile`);
  revalidatePath('/accounts');
  revalidatePath('/transactions');
  revalidatePath('/dashboard');
  revalidatePath('/analytics');
}

/** HP-046: record a statement comparison, optionally with one adjustment. */
export async function reconcileAccountAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (
    formRejected(
      formData,
      FORMS.reconciliation.reconcileAccount,
      'reconcileAccountAction',
    )
  )
    return { error: REJECTED_FORM };
  const { user } = await requireUser();
  try {
    await assertWritesEnabled();
  } catch (error) {
    if (error instanceof WritesDisabledError) return { error: error.message };
    throw error;
  }

  const parsed = reconcileAccountSchema.safeParse({
    requestId: formData.get('requestId'),
    accountId: formData.get('accountId'),
    statementDate: formData.get('statementDate'),
    statementBalance: formData.get('statementBalance'),
    adjust: formData.get('adjust') === 'on',
    note: formData.get('note') ?? '',
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) };

  try {
    const result = await reconcileAccount(user.id, parsed.data);
    revalidateLedger(parsed.data.accountId);
    if (result.status === 'matched') {
      return { success: 'Matched. HelloPera agrees with the statement.' };
    }
    if (result.status === 'adjusted') {
      return { success: 'Reconciled. One adjustment entry records the difference.' };
    }
    return {
      success:
        'Recorded. The difference stays open: find the missing entries, or reconcile again with an adjustment.',
    };
  } catch (error) {
    if (error instanceof ReconciliationError) return { error: error.message };
    log.error('reconcile failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { error: 'We could not save this reconciliation. Please try again.' };
  }
}

/** HP-046: undo a reconciliation; its adjustment, if any, is voided. */
export async function voidReconciliationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (
    formRejected(
      formData,
      FORMS.reconciliation.voidReconciliation,
      'voidReconciliationAction',
    )
  )
    return { error: REJECTED_FORM };
  const { user } = await requireUser();
  try {
    await assertWritesEnabled();
  } catch (error) {
    if (error instanceof WritesDisabledError) return { error: error.message };
    throw error;
  }

  const parsed = voidReconciliationSchema.safeParse({
    id: formData.get('id'),
    accountId: formData.get('accountId'),
    reason: formData.get('reason') ?? '',
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) };

  try {
    await voidReconciliation(user.id, parsed.data.id, parsed.data.reason);
  } catch (error) {
    if (error instanceof ReconciliationError) return { error: error.message };
    log.error('reconciliation void failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { error: 'We could not undo this reconciliation. Please try again.' };
  }
  revalidateLedger(parsed.data.accountId);
  return { success: 'Undone. Any adjustment it made is voided.' };
}
