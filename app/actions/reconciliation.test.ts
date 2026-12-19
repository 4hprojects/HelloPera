import { beforeEach, describe, expect, it, vi } from 'vitest';

/** HP-046: the reconciliation actions' guards and outcomes. */

const m = vi.hoisted(() => ({
  writes: vi.fn(),
  reconcile: vi.fn(),
  undo: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth/guards', () => ({
  requireUser: async () => ({ user: { id: 'user-1' }, profile: {} }),
}));
vi.mock('@/lib/log', () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/ops/kill-switches', () => {
  class WritesDisabledError extends Error {
    constructor() {
      super('HelloPera is temporarily read-only.');
    }
  }
  return { assertWritesEnabled: m.writes, WritesDisabledError };
});
vi.mock('@/services/reconciliation.service', () => {
  class ReconciliationError extends Error {}
  return {
    reconcileAccount: m.reconcile,
    voidReconciliation: m.undo,
    ReconciliationError,
  };
});

import { WritesDisabledError } from '@/lib/ops/kill-switches';
import { ReconciliationError } from '@/services/reconciliation.service';
import { reconcileAccountAction, voidReconciliationAction } from './reconciliation';

const REQ = '00000000-0000-4000-8000-000000000001';
const ACCT = '00000000-0000-4000-8000-0000000000a1';
const REC = '00000000-0000-4000-8000-0000000000b1';

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const statement = {
  requestId: REQ,
  accountId: ACCT,
  statementDate: '2026-11-30',
  statementBalance: '12450.00',
};

beforeEach(() => {
  vi.clearAllMocks();
  m.writes.mockResolvedValue(undefined);
  m.reconcile.mockResolvedValue({
    id: REC,
    status: 'matched',
    ledgerBalance: '12450.00',
    difference: '0.00',
    replayed: false,
  });
});

describe('reconcileAccountAction', () => {
  it('refuses a form carrying fields it does not accept', async () => {
    const result = await reconcileAccountAction({}, form({ ...statement, userId: 'someone' }));
    expect(result.error).toBeTruthy();
    expect(m.reconcile).not.toHaveBeenCalled();
  });

  it('refuses while the ledger is frozen', async () => {
    m.writes.mockRejectedValue(new WritesDisabledError());
    await expect(reconcileAccountAction({}, form(statement))).resolves.toEqual({
      error: 'HelloPera is temporarily read-only.',
    });
    expect(m.reconcile).not.toHaveBeenCalled();
  });

  it('passes the exact decimal and the caller as owner, without adjusting', async () => {
    const result = await reconcileAccountAction({}, form(statement));
    expect(result.success).toMatch(/Matched/);
    expect(m.reconcile).toHaveBeenCalledWith('user-1', {
      ...statement,
      adjust: false,
      note: '',
    });
  });

  it('accepts a negative statement balance (an overdrawn account)', async () => {
    await reconcileAccountAction({}, form({ ...statement, statementBalance: '-150.25' }));
    expect(m.reconcile).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ statementBalance: '-150.25' }),
    );
  });

  it('requires a reason before adjusting', async () => {
    const result = await reconcileAccountAction({}, form({ ...statement, adjust: 'on' }));
    expect(result.fieldErrors?.note).toBeTruthy();
    expect(m.reconcile).not.toHaveBeenCalled();
  });

  it('canonicalises a grouped amount (HP-004)', async () => {
    await reconcileAccountAction({}, form({ ...statement, statementBalance: '12,450.5' }));
    expect(m.reconcile).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ statementBalance: '12450.50' }),
    );
  });

  it('rejects imprecise or non-numeric amounts', async () => {
    for (const statementBalance of ['12450.001', 'abc']) {
      const result = await reconcileAccountAction({}, form({ ...statement, statementBalance }));
      expect(result.fieldErrors?.statementBalance, statementBalance).toBeTruthy();
    }
    expect(m.reconcile).not.toHaveBeenCalled();
  });

  it('describes an open difference and an adjustment', async () => {
    m.reconcile.mockResolvedValueOnce({ id: REC, status: 'unreconciled', difference: '-20.00' });
    expect((await reconcileAccountAction({}, form(statement))).success).toMatch(
      /difference stays open/,
    );
    m.reconcile.mockResolvedValueOnce({ id: REC, status: 'adjusted', difference: '-20.00' });
    expect(
      (await reconcileAccountAction({}, form({ ...statement, adjust: 'on', note: 'Bank fee' })))
        .success,
    ).toMatch(/One adjustment/);
  });

  it('shows the service message when the database refuses', async () => {
    m.reconcile.mockRejectedValue(new ReconciliationError('That account is archived.'));
    await expect(reconcileAccountAction({}, form(statement))).resolves.toEqual({
      error: 'That account is archived.',
    });
  });
});

describe('voidReconciliationAction', () => {
  it('requires a reason', async () => {
    const result = await voidReconciliationAction(
      {},
      form({ id: REC, accountId: ACCT, reason: ' ' }),
    );
    expect(result.fieldErrors?.reason).toBeTruthy();
    expect(m.undo).not.toHaveBeenCalled();
  });

  it('undoes as the caller', async () => {
    const result = await voidReconciliationAction(
      {},
      form({ id: REC, accountId: ACCT, reason: 'Fee reversed' }),
    );
    expect(result.success).toMatch(/Undone/);
    expect(m.undo).toHaveBeenCalledWith('user-1', REC, 'Fee reversed');
  });
});
