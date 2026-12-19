import { beforeEach, describe, expect, it, vi } from 'vitest';

/** HP-049 / HP-037: the savings-goal actions' guards and outcomes. */

const m = vi.hoisted(() => ({
  writes: vi.fn(),
  flag: vi.fn(),
  create: vi.fn(),
  allocate: vi.fn(),
  archive: vi.fn(),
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
vi.mock('@/services/goal.service', () => {
  class GoalError extends Error {}
  return {
    createGoal: m.create,
    allocateToGoal: m.allocate,
    archiveGoal: m.archive,
    GoalError,
  };
});

import { WritesDisabledError } from '@/lib/ops/kill-switches';
import { GoalError } from '@/services/goal.service';
import { allocateToGoalAction, archiveGoalAction, createGoalAction } from './goals';

const REQ = '00000000-0000-4000-8000-000000000001';
const ACCT = '00000000-0000-4000-8000-0000000000a1';
const GOAL = '00000000-0000-4000-8000-0000000000d1';

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const goal = {
  requestId: REQ,
  accountId: ACCT,
  name: 'Emergency fund',
  target: '70000',
  targetDate: '',
};
const allocation = { requestId: REQ, goalId: GOAL, amount: '2500', direction: 'add' };

beforeEach(() => {
  vi.clearAllMocks();
  m.writes.mockResolvedValue(undefined);
  m.flag.mockResolvedValue(true);
  m.create.mockResolvedValue(GOAL);
  m.allocate.mockResolvedValue(undefined);
  m.archive.mockResolvedValue(undefined);
});

describe('goal actions: shared gate', () => {
  const calls = [
    ['create', () => createGoalAction({}, form(goal)), m.create],
    ['allocate', () => allocateToGoalAction({}, form(allocation)), m.allocate],
    ['archive', () => archiveGoalAction({}, form({ goalId: GOAL })), m.archive],
  ] as const;

  it.each(calls)('%s refuses when goals are switched off', async (_n, call, service) => {
    m.flag.mockResolvedValue(false);
    await expect(call()).resolves.toEqual({
      error: 'Savings goals are switched off right now.',
    });
    expect(m.flag).toHaveBeenCalledWith('savings_goals_enabled');
    expect(service).not.toHaveBeenCalled();
  });

  it.each(calls)('%s refuses while the ledger is frozen', async (_n, call, service) => {
    m.writes.mockRejectedValue(new WritesDisabledError());
    await expect(call()).resolves.toEqual({
      error: 'HelloPera is temporarily read-only.',
    });
    expect(service).not.toHaveBeenCalled();
  });

  it('refuses forms carrying fields they do not accept', async () => {
    expect(
      (await createGoalAction({}, form({ ...goal, userId: 'x' }))).error,
    ).toBeTruthy();
    expect(
      (await allocateToGoalAction({}, form({ ...allocation, accountId: ACCT }))).error,
    ).toBeTruthy();
    expect(
      (await archiveGoalAction({}, form({ goalId: GOAL, force: '1' }))).error,
    ).toBeTruthy();
    expect(m.create).not.toHaveBeenCalled();
    expect(m.allocate).not.toHaveBeenCalled();
    expect(m.archive).not.toHaveBeenCalled();
  });
});

describe('createGoalAction', () => {
  it('returns field errors for a blank name and a zero target', async () => {
    const result = await createGoalAction({}, form({ ...goal, name: '  ', target: '0' }));
    expect(result.fieldErrors?.name).toBe('Name the goal.');
    expect(result.fieldErrors?.target).toBeTruthy();
    expect(m.create).not.toHaveBeenCalled();
  });

  it('creates for the signed-in user with no date when blank', async () => {
    const result = await createGoalAction({}, form(goal));
    expect(m.create).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        requestId: REQ,
        accountId: ACCT,
        name: 'Emergency fund',
      }),
    );
    expect(m.create.mock.calls[0]![1].targetDate).toBeUndefined();
    expect(result.success).toMatch(/^Goal created/);
  });
});

describe('allocateToGoalAction', () => {
  it('rejects an unknown direction', async () => {
    const result = await allocateToGoalAction(
      {},
      form({ ...allocation, direction: 'move' }),
    );
    expect(result.fieldErrors?.direction).toBeTruthy();
    expect(m.allocate).not.toHaveBeenCalled();
  });

  it('says the balance is unchanged when money is set aside', async () => {
    const result = await allocateToGoalAction({}, form(allocation));
    expect(m.allocate).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ goalId: GOAL, direction: 'add' }),
    );
    expect(result.success).toMatch(/balance is unchanged/);
  });

  it('says the money is free again on release', async () => {
    const result = await allocateToGoalAction(
      {},
      form({ ...allocation, direction: 'withdraw' }),
    );
    expect(result.success).toMatch(/free again/);
  });

  it('shows a service refusal as written', async () => {
    m.allocate.mockRejectedValue(
      new GoalError('That is more than the account has free.'),
    );
    await expect(allocateToGoalAction({}, form(allocation))).resolves.toEqual({
      error: 'That is more than the account has free.',
    });
  });

  it('hides unexpected errors and logs only the message', async () => {
    m.allocate.mockRejectedValue(new Error('deadlock detected'));
    await expect(allocateToGoalAction({}, form(allocation))).resolves.toEqual({
      error: 'We could not save that. Please try again.',
    });
    expect(m.logError).toHaveBeenCalledWith('allocate goal failed', {
      message: 'deadlock detected',
    });
  });
});

describe('archiveGoalAction', () => {
  it('rejects a goal id that is not a uuid', async () => {
    const result = await archiveGoalAction({}, form({ goalId: 'abc' }));
    expect(result).toEqual({ error: 'We could not find that goal.' });
    expect(m.archive).not.toHaveBeenCalled();
  });

  it('archives for the signed-in user', async () => {
    const result = await archiveGoalAction({}, form({ goalId: GOAL }));
    expect(m.archive).toHaveBeenCalledWith('user-1', GOAL);
    expect(result.success).toBe('Goal closed. Its money is free again.');
  });
});
