import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => ({
  result: { data: 0 as unknown, error: null as null | { code: string } },
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ rpc: async () => rpc.result }),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }));

import { assertPlatformCeiling, PlatformCeilingError } from './usage.service';

describe('assertPlatformCeiling (HP-056)', () => {
  beforeEach(() => {
    delete process.env.OCR_PLATFORM_MONTHLY_LIMIT;
    delete process.env.AI_PLATFORM_MONTHLY_LIMIT;
  });

  it('allows calls below the ceiling and refuses at it', async () => {
    process.env.OCR_PLATFORM_MONTHLY_LIMIT = '10';
    rpc.result = { data: 9, error: null };
    await expect(assertPlatformCeiling('ocr_jobs')).resolves.toBeUndefined();
    rpc.result = { data: 10, error: null };
    await expect(assertPlatformCeiling('ocr_jobs')).rejects.toBeInstanceOf(
      PlatformCeilingError,
    );
  });

  it('fails closed when the platform total cannot be read', async () => {
    rpc.result = { data: null, error: { code: '57014' } };
    await expect(assertPlatformCeiling('ai_queries')).rejects.toBeInstanceOf(
      PlatformCeilingError,
    );
  });

  it('0 switches a feature off for everyone', async () => {
    process.env.AI_PLATFORM_MONTHLY_LIMIT = '0';
    rpc.result = { data: 0, error: null };
    await expect(assertPlatformCeiling('ai_queries')).rejects.toThrow(
      /limit for this month/,
    );
  });

  it('does not meter features that call no paid provider', async () => {
    rpc.result = { data: null, error: { code: 'x' } };
    await expect(assertPlatformCeiling('document_uploads')).resolves.toBeUndefined();
  });
});
