'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guards';
import { log } from '@/lib/log';
import { assertWritesEnabled, WritesDisabledError } from '@/lib/ops/kill-switches';
import { formRejected, REJECTED_FORM } from '@/lib/validation/form';
import { FORMS } from '@/schemas/forms';
import {
  allocateGoalSchema,
  archiveGoalSchema,
  createGoalSchema,
} from '@/schemas/finance.schema';
import {
  allocateToGoal,
  archiveGoal,
  createGoal,
  GoalError,
} from '@/services/goal.service';
import { isFlagEnabled } from '@/services/plan.service';
import type { ActionState } from '@/app/actions/auth';

type Issues = { issues: Array<{ path: PropertyKey[]; message: string }> };
function fieldErrorsFrom(error: Issues) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0] ?? '_')] ??= issue.message;
  return out;
}

/** Shared gate after sign-in: feature on, ledger not frozen. */
async function gate(): Promise<{ error: string } | null> {
  if (!(await isFlagEnabled('savings_goals_enabled')))
    return { error: 'Savings goals are switched off right now.' };
  try {
    await assertWritesEnabled();
  } catch (error) {
    if (error instanceof WritesDisabledError) return { error: error.message };
    throw error;
  }
  return null;
}

async function run(what: string, fn: () => Promise<void>): Promise<ActionState | null> {
  try {
    await fn();
    return null;
  } catch (error) {
    if (error instanceof GoalError) return { error: error.message };
    log.error(`${what} failed`, {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { error: 'We could not save that. Please try again.' };
  }
}

/** HP-049: start a goal held in one asset account. */
export async function createGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (formRejected(formData, FORMS.goals.createGoal, 'createGoalAction'))
    return { error: REJECTED_FORM };
  const { user } = await requireUser();
  const closed = await gate();
  if (closed) return closed;
  const parsed = createGoalSchema.safeParse({
    requestId: formData.get('requestId'),
    accountId: formData.get('accountId'),
    name: formData.get('name') ?? '',
    target: formData.get('target') ?? '',
    targetDate: formData.get('targetDate') ?? '',
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) };
  const failed = await run('create goal', async () => {
    await createGoal(user.id, parsed.data);
  });
  if (failed) return failed;
  revalidatePath('/goals');
  return { success: 'Goal created. Set money aside for it whenever you are ready.' };
}

/** HP-049: earmark money for a goal, or release some. Never moves money. */
export async function allocateToGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (formRejected(formData, FORMS.goals.allocateToGoal, 'allocateToGoalAction'))
    return { error: REJECTED_FORM };
  const { user } = await requireUser();
  const closed = await gate();
  if (closed) return closed;
  const parsed = allocateGoalSchema.safeParse({
    requestId: formData.get('requestId'),
    goalId: formData.get('goalId'),
    amount: formData.get('amount') ?? '',
    direction: formData.get('direction'),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsFrom(parsed.error) };
  const failed = await run('allocate goal', () => allocateToGoal(user.id, parsed.data));
  if (failed) return failed;
  revalidatePath('/goals');
  return {
    success:
      parsed.data.direction === 'add'
        ? 'Set aside. Your account balance is unchanged; this money is now earmarked.'
        : 'Released. The money is free again in the same account.',
  };
}

/** HP-049: close a goal; its earmarks are released. */
export async function archiveGoalAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (formRejected(formData, FORMS.goals.archiveGoal, 'archiveGoalAction'))
    return { error: REJECTED_FORM };
  const { user } = await requireUser();
  const closed = await gate();
  if (closed) return closed;
  const parsed = archiveGoalSchema.safeParse({ goalId: formData.get('goalId') });
  if (!parsed.success) return { error: 'We could not find that goal.' };
  const failed = await run('archive goal', () =>
    archiveGoal(user.id, parsed.data.goalId),
  );
  if (failed) return failed;
  revalidatePath('/goals');
  return { success: 'Goal closed. Its money is free again.' };
}
