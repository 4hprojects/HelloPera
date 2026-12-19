import { describe, expect, it } from 'vitest';
import { appNav, mobileMoreNav, withFlags } from './navigation';

describe('withFlags', () => {
  it('hides flagged items while their flag is off, reading each flag once', async () => {
    const reads: string[] = [];
    const off = await withFlags(appNav, async (k) => (reads.push(k), false));
    expect(off.map((i) => i.href)).not.toContain('/budgets');
    expect(reads).toEqual(['budgets_enabled', 'savings_goals_enabled']);
    const on = await withFlags(mobileMoreNav, async () => true);
    expect(on.map((i) => i.href)).toContain('/budgets');
  });

  it('keeps every unflagged item', async () => {
    const off = await withFlags(appNav, async () => false);
    expect(off.length).toBe(appNav.filter((i) => !i.flag).length);
  });
});
