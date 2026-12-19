import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fromDatabase } from '@/lib/money';
import { earmarkState, goalProgress, type GoalProgress } from '@/lib/goals';

/**
 * HP-049 — savings goals.
 *
 * Reads use the session client (RLS: select own). Writes go through the goal
 * RPCs, which lock the account so the same money cannot be earmarked twice.
 * An allocation is never a transaction: balances and cash flow are untouched.
 */

export class GoalError extends Error {}

export type Goal = {
  id: string;
  name: string;
  accountId: string;
  targetDate: string | null;
  progress: GoalProgress;
};

export type GoalAccount = {
  id: string;
  name: string;
  state: ReturnType<typeof earmarkState>;
};

type GoalRow = {
  id: string;
  account_id: string;
  name: string;
  target_amount: string;
  currency_code: string;
  target_date: string | null;
};

export async function listGoals(
  today: string,
): Promise<{ goals: Goal[]; accounts: GoalAccount[] }> {
  const supabase = await createClient();
  const { data: goalRows, error } = await supabase
    .from('savings_goals')
    .select('id, account_id, name, target_amount::text, currency_code, target_date')
    .is('archived_at', null)
    .order('created_at', { ascending: true })
    .returns<GoalRow[]>();
  if (error) throw new Error(`Could not load goals: ${error.code}`);
  const rows = goalRows ?? [];
  if (rows.length === 0) return { goals: [], accounts: [] };

  const ids = rows.map((g) => g.id);
  const accountIds = [...new Set(rows.map((g) => g.account_id))];
  const [allocations, accounts] = await Promise.all([
    supabase
      .from('goal_allocations')
      .select('goal_id, amount::text')
      .in('goal_id', ids)
      .returns<Array<{ goal_id: string; amount: string }>>(),
    supabase
      .from('accounts')
      .select('id, name, currency_code, current_balance::text')
      .in('id', accountIds)
      .returns<
        Array<{
          id: string;
          name: string;
          currency_code: string;
          current_balance: string;
        }>
      >(),
  ]);
  if (allocations.error)
    throw new Error(`Could not load allocations: ${allocations.error.code}`);
  if (accounts.error)
    throw new Error(`Could not load goal accounts: ${accounts.error.code}`);

  const saved = new Map<string, bigint>();
  const currencyOf = new Map(rows.map((g) => [g.id, g.currency_code]));
  for (const a of allocations.data ?? []) {
    const minor = fromDatabase(a.amount, currencyOf.get(a.goal_id) ?? 'PHP').minor;
    saved.set(a.goal_id, (saved.get(a.goal_id) ?? 0n) + minor);
  }

  const goals: Goal[] = rows.map((g) => ({
    id: g.id,
    name: g.name,
    accountId: g.account_id,
    targetDate: g.target_date,
    progress: goalProgress({
      targetMinor: fromDatabase(g.target_amount, g.currency_code).minor,
      savedMinor: saved.get(g.id) ?? 0n,
      currency: g.currency_code,
      targetDate: g.target_date,
      today,
    }),
  }));

  const goalAccounts: GoalAccount[] = (accounts.data ?? []).map((acc) => {
    const earmarked = goals
      .filter((g) => g.accountId === acc.id)
      .reduce((sum, g) => sum + g.progress.saved.minor, 0n);
    return {
      id: acc.id,
      name: acc.name,
      state: earmarkState(
        fromDatabase(acc.current_balance, acc.currency_code).minor,
        earmarked,
        acc.currency_code,
      ),
    };
  });

  return { goals, accounts: goalAccounts };
}

const MESSAGES: Record<string, string> = {
  GOAL_EXCEEDS_AVAILABLE:
    'That is more than the free money in this account. Money already set aside for other goals cannot be counted twice.',
  GOAL_WITHDRAW_EXCEEDS_SAVED: 'You cannot take out more than this goal has saved.',
  GOAL_ACCOUNT_NOT_ASSET: 'Choose an account that holds money, not a card or loan.',
  GOAL_ARCHIVED: 'This goal is closed.',
  GOAL_NOT_FOUND: 'We could not find that goal.',
  GOAL_INVALID_AMOUNT: 'Enter an amount above zero, to the centavo.',
  GOAL_INVALID_NAME: 'Name the goal in 80 characters or fewer.',
  ACCOUNT_ARCHIVED: 'That account is archived. Restore it first.',
  ACCOUNT_NOT_FOUND: 'Choose one of your accounts.',
  REQUEST_ALREADY_USED: 'This form was already used. Reload the page and try again.',
  FINANCIAL_WRITES_DISABLED:
    'Saving is paused for maintenance. Your records are safe; try again later.',
};

function rethrow(error: { message: string; code?: string }, what: string): never {
  for (const [code, text] of Object.entries(MESSAGES))
    if (error.message.includes(code)) throw new GoalError(text);
  throw new Error(`${what} failed: ${error.code ?? 'unknown'}`);
}

export async function createGoal(
  userId: string,
  input: {
    requestId: string;
    accountId: string;
    name: string;
    target: string;
    targetDate?: string;
  },
): Promise<string> {
  const { data, error } = await createAdminClient().rpc('create_savings_goal', {
    p_user_id: userId,
    p_request_id: input.requestId,
    p_account_id: input.accountId,
    p_name: input.name,
    p_target: input.target,
    p_target_date: input.targetDate ?? null,
  });
  if (error) rethrow(error, 'create_savings_goal');
  return data as string;
}

export async function allocateToGoal(
  userId: string,
  input: {
    requestId: string;
    goalId: string;
    amount: string;
    direction: 'add' | 'withdraw';
  },
): Promise<void> {
  const { error } = await createAdminClient().rpc('allocate_to_goal', {
    p_user_id: userId,
    p_request_id: input.requestId,
    p_goal_id: input.goalId,
    p_amount: input.direction === 'withdraw' ? `-${input.amount}` : input.amount,
    p_note: null,
  });
  if (error) rethrow(error, 'allocate_to_goal');
}

export async function archiveGoal(userId: string, goalId: string): Promise<void> {
  const { error } = await createAdminClient().rpc('archive_savings_goal', {
    p_user_id: userId,
    p_goal_id: goalId,
  });
  if (error) rethrow(error, 'archive_savings_goal');
}
