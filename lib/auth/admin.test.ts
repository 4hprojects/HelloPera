import { beforeEach, describe, expect, it, vi } from 'vitest';

/** HP-026: every privileged change carries one correlation id end to end. */

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  requireAdmin: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/guards', () => ({ requireAdmin: m.requireAdmin }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc: m.rpc }) }));
vi.mock('@/lib/log', () => ({ log: { info: m.info, error: m.error, warn: vi.fn() } }));

import { adminAction, AdminActionError, AdminChangeFailedError } from './admin';

const ADMIN = '00000000-0000-4000-8000-0000000000ad';
const TARGET = '00000000-0000-4000-8000-0000000000bb';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const params = {
  event: 'admin_user_status_changed' as const,
  operation: 'set_status',
  targetUserId: TARGET,
  reason: 'Fraud report #12',
  args: { status: 'suspended' },
  metadata: { status: 'suspended' },
};

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ user: { id: ADMIN }, profile: { role: 'admin' } });
  m.rpc.mockResolvedValue({ data: {}, error: null });
});

describe('adminAction correlation (HP-026)', () => {
  it('writes the reason, actor, target and a fresh correlation id into the audited change', async () => {
    await adminAction(params as never);
    const [fn, args] = m.rpc.mock.calls[0]!;
    expect(fn).toBe('admin_apply_change');
    expect(args).toMatchObject({
      p_actor: ADMIN,
      p_target: TARGET,
      p_reason: 'Fraud report #12',
      p_metadata: { status: 'suspended' },
    });
    const id = args.p_metadata.correlation_id;
    expect(id).toMatch(UUID);
    // The success log line carries the same id as the audit row.
    expect(m.info).toHaveBeenCalledWith(
      'admin action',
      expect.objectContaining({ correlationId: id }),
    );
  });

  it('uses a different id for every change', async () => {
    await adminAction(params as never);
    await adminAction(params as never);
    const ids = m.rpc.mock.calls.map((c) => c[1].p_metadata.correlation_id);
    expect(new Set(ids).size).toBe(2);
  });

  it('reports an unexpected failure with a reference that matches the log line', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'boom' } });
    const failure = await adminAction(params as never).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AdminChangeFailedError);
    const id = m.rpc.mock.calls[0]![1].p_metadata.correlation_id as string;
    expect((failure as AdminChangeFailedError).message).toContain(id.slice(0, 8));
    expect((failure as AdminChangeFailedError).message).toMatch(/Nothing was changed/);
    expect(m.error).toHaveBeenCalledWith(
      'admin change failed',
      expect.objectContaining({ correlationId: id, code: '23505' }),
    );
    // Neither the reason nor any argument reaches the log.
    expect(JSON.stringify(m.error.mock.calls)).not.toContain('Fraud report');
  });

  it('keeps database refusals as plain messages', async () => {
    m.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'SELF_TARGET' },
    });
    const failure = await adminAction(params as never).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AdminActionError);
  });
});
