import { describe, expect, it, vi } from 'vitest';

const jar = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (jar.value === undefined ? undefined : { value: jar.value }),
  }),
}));

import { money } from '@/lib/money';
import { moneyFormatter } from './server';

describe('moneyFormatter (HP-053, server components)', () => {
  it('formats normally without the cookie and masks with it', async () => {
    jar.value = undefined;
    expect((await moneyFormatter())(money(250050n, 'PHP'))).toBe('₱2,500.50');
    jar.value = '1';
    expect((await moneyFormatter())(money(250050n, 'PHP'))).toBe('₱•••••');
  });
});
