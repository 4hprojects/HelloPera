import { beforeEach, describe, expect, it, vi } from 'vitest';

/** HP-048 / HP-037: the budget action's guards and outcomes. */

const m = vi.hoisted(() => ({
  writes: vi.fn(),
  flag: vi.fn(),
  setBudget: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth/guards', () => ({
  requireUser: async () => ({ user: { id: 'user-1' }, profile: {} }),
}));
vi.mock('@/lib/log', () => ({
  log: { error: m.logError, warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/ops/kill-switches', () => {
  class WritesDisabledError extends Error {
    constructor() {
      super('HelloPera is temporarily read-only.');
    }
  }
  return { assertWritesEnabled: m.writes, WritesDisabledError };
});
vi.mock('@/services/plan.service', () => ({ isFlagEnabled: m.flag }));
vi.mock('@/services/budget.service', () => {
  class BudgetError extends Error {}
  return { setBudget: m.setBudget, BudgetError };
});

import { WritesDisabledError } from '@/lib/ops/kill-switches';
import { BudgetError } from '@/services/budget.service';
import { setBudgetAction } from './budgets';

const CAT = '00000000-0000-4000-8000-0000000000c1';

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const budget = { categoryId: CAT, month: '2026-12', amount: '1500', currencyCode: 'PHP' };

beforeEach(() => {
  vi.clearAllMocks();
  m.writes.mockResolvedValue(undefined);
  m.flag.mockResolvedValue(true);
  m.setBudget.mockResolvedValue('budget-1');
});

describe('setBudgetAction', () => {
  it('refuses a form carrying fields it does not accept', async () => {
    const result = await setBudgetAction({}, form({ ...budget, userId: 'someone' }));
    expect(result.error).toBeTruthy();
    expect(m.setBudget).not.toHaveBeenCalled();
  });

  it('refuses when budgets are switched off', async () => {
    m.flag.mockResolvedValue(false);
    await expect(setBudgetAction({}, form(budget))).resolves.toEqual({
      error: 'Budgets are switched off right now.',
    });
    expect(m.flag).toHaveBeenCalledWith('budgets_enabled');
    expect(m.setBudget).not.toHaveBeenCalled();
  });

  it('refuses while the ledger is frozen', async () => {
    m.writes.mockRejectedValue(new WritesDisabledError());
    await expect(setBudgetAction({}, form(budget))).resolves.toEqual({
      error: 'HelloPera is temporarily read-only.',
    });
    expect(m.setBudget).not.toHaveBeenCalled();
  });

  it('returns field errors for a bad month and amount', async () => {
    const result = await setBudgetAction(
      {},
      form({ ...budget, month: '2026-13', amount: '-5' }),
    );
    expect(result.fieldErrors?.month).toBe('Choose a month.');
    expect(result.fieldErrors?.amount).toBeTruthy();
    expect(m.setBudget).not.toHaveBeenCalled();
  });

  it('saves for the signed-in user from the first of the month', async () => {
    const result = await setBudgetAction({}, form(budget));
    expect(m.setBudget).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        categoryId: CAT,
        month: '2026-12-01',
        currencyCode: 'PHP',
      }),
    );
    expect(m.setBudget.mock.calls[0]![1].amount).toBeTruthy();
    expect(result.success).toMatch(/^Budget saved/);
  });

  it('treats a blank amount as stopping the budget', async () => {
    const result = await setBudgetAction({}, form({ ...budget, amount: '' }));
    expect(m.setBudget.mock.calls[0]![1].amount).toBeUndefined();
    expect(result.success).toMatch(/^Budget stopped/);
  });

  it('shows a service refusal as written', async () => {
    m.setBudget.mockRejectedValue(new BudgetError('Choose one of your own categories.'));
    await expect(setBudgetAction({}, form(budget))).resolves.toEqual({
      error: 'Choose one of your own categories.',
    });
  });

  it('hides unexpected errors and logs them without the form', async () => {
    m.setBudget.mockRejectedValue(new Error('connection reset'));
    await expect(setBudgetAction({}, form(budget))).resolves.toEqual({
      error: 'We could not save this budget. Please try again.',
    });
    expect(m.logError).toHaveBeenCalledWith('set budget failed', {
      message: 'connection reset',
    });
  });
});
