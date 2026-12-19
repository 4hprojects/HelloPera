'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { log } from '@/lib/log';
import { assertWritesEnabled, WritesDisabledError } from '@/lib/ops/kill-switches';
import { formRejected, REJECTED_FORM } from '@/lib/validation/form';
import { FORMS } from '@/schemas/forms';
import { setBudgetSchema } from '@/schemas/finance.schema';
import { BudgetError, setBudget } from '@/services/budget.service';
import { isFlagEnabled } from '@/services/plan.service';
import type { ActionState } from '@/app/actions/auth';

/** HP-048: set, change or stop one category's monthly budget. */
export async function setBudgetAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (formRejected(formData, FORMS.budgets.setBudget, 'setBudgetAction'))
    return { error: REJECTED_FORM };
  const { user } = await requireUser();
  if (!(await isFlagEnabled('budgets_enabled')))
    return { error: 'Budgets are switched off right now.' };
  try {
    await assertWritesEnabled();
  } catch (error) {
    if (error instanceof WritesDisabledError) return { error: error.message };
    throw error;
  }

  const parsed = setBudgetSchema.safeParse({
    categoryId: formData.get('categoryId'),
    month: formData.get('month'),
    amount: formData.get('amount') ?? '',
    currencyCode: formData.get('currencyCode'),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? '_');
      fieldErrors[key] ??= issue.message;
    }
    return { fieldErrors };
  }

  try {
    await setBudget(user.id, parsed.data);
  } catch (error) {
    if (error instanceof BudgetError) return { error: error.message };
    log.error('set budget failed', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { error: 'We could not save this budget. Please try again.' };
  }
  revalidatePath('/budgets');
  revalidatePath('/dashboard');
  return {
    success: parsed.data.amount
      ? 'Budget saved. It applies from this month until you change it.'
      : 'Budget stopped from this month. Earlier months keep theirs.',
  };
}
