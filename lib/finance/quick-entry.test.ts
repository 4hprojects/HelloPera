import { describe, expect, it } from 'vitest';
import { deriveQuickDefaults, type RecentEntry } from './quick-entry';

const e = (over: Partial<RecentEntry>): RecentEntry => ({
  type: 'expense',
  status: 'confirmed',
  sourceAccountId: 'gcash',
  destinationAccountId: null,
  categoryId: null,
  ...over,
});
const usable = new Set(['gcash', 'bank', 'card']);

describe('deriveQuickDefaults (HP-047)', () => {
  it('starts each entry type on the account used last for that type', () => {
    const d = deriveQuickDefaults(
      [
        e({ sourceAccountId: 'card' }),
        e({ type: 'income', sourceAccountId: null, destinationAccountId: 'bank' }),
        e({ sourceAccountId: 'gcash' }),
        e({ type: 'transfer', sourceAccountId: 'bank', destinationAccountId: 'gcash' }),
      ],
      usable,
    );
    expect(d.source.expense).toBe('card');
    expect(d.destination.income).toBe('bank');
    expect([d.source.transfer, d.destination.transfer]).toEqual(['bank', 'gcash']);
  });

  it('ignores voided entries, opening balances and archived or foreign accounts', () => {
    const d = deriveQuickDefaults(
      [
        e({ status: 'voided', sourceAccountId: 'card', categoryId: 'x' }),
        e({
          type: 'opening_balance',
          sourceAccountId: null,
          destinationAccountId: 'bank',
        }),
        e({ sourceAccountId: 'archived' }),
        e({ sourceAccountId: 'gcash' }),
      ],
      usable,
    );
    expect(d.source.expense).toBe('gcash');
    expect(d.destination.opening_balance).toBeUndefined();
    expect(d.categories.expense).toEqual([]);
  });

  it('keeps the five most recent distinct categories, newest first, per type', () => {
    const cats = ['a', 'b', 'a', 'c', 'd', 'e', 'f', 'g'];
    const d = deriveQuickDefaults(
      [
        ...cats.map((c) => e({ categoryId: c })),
        e({ type: 'income', categoryId: 'salary' }),
      ],
      usable,
    );
    expect(d.categories.expense).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(d.categories.income).toEqual(['salary']);
  });
});
