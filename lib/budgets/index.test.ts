import { describe, expect, it } from 'vitest';
import { spendingByCategory, type AnalyticsRow } from '@/lib/analytics/aggregate';
import { endOfMonth } from '@/lib/analytics/series';
import { todayInTimezone } from '@/lib/finance/obligation';
import { monthStart, plannedFor, summariseBudgets, type BudgetRow } from './index';

const FOOD = 'cat-food';
const FUN = 'cat-fun';

const row = (over: Partial<AnalyticsRow>): AnalyticsRow => ({
  type: 'expense',
  status: 'confirmed',
  direction: null,
  minor: 0n,
  currency: 'PHP',
  date: '2026-12-10',
  categoryId: FOOD,
  sourceAccountId: 'acc',
  merchant: null,
  refundOf: null,
  ...over,
});

const budget = (over: Partial<BudgetRow>): BudgetRow => ({
  categoryId: FOOD,
  currency: 'PHP',
  effectiveMonth: '2026-12-01',
  amountMinor: 500000n,
  ...over,
});

describe('plannedFor', () => {
  it('carries a budget forward until a later row replaces or stops it', () => {
    const rows = [
      budget({ effectiveMonth: '2026-10-01', amountMinor: 400000n }),
      budget({ effectiveMonth: '2026-12-01', amountMinor: 600000n }),
      budget({ effectiveMonth: '2027-02-01', amountMinor: null }),
    ];
    expect(plannedFor(rows, '2026-09', 'PHP').has(FOOD)).toBe(false);
    expect(plannedFor(rows, '2026-11', 'PHP').get(FOOD)).toEqual({
      minor: 400000n,
      since: '2026-10-01',
    });
    expect(plannedFor(rows, '2027-01-31', 'PHP').get(FOOD)?.minor).toBe(600000n);
    expect(plannedFor(rows, '2027-02', 'PHP').has(FOOD)).toBe(false);
  });

  it('keeps currencies apart', () => {
    expect(plannedFor([budget({ currency: 'USD' })], '2026-12', 'PHP').size).toBe(0);
  });
});

describe('summariseBudgets (HP-048)', () => {
  it('nets refunds into the original purchase category, even a refund typed elsewhere', () => {
    const spending = spendingByCategory(
      [
        row({ minor: 300000n }),
        row({
          type: 'refund',
          minor: 50000n,
          categoryId: FUN,
          refundOf: { categoryId: FOOD, sourceAccountId: 'acc', merchant: null },
        }),
      ],
      'PHP',
    );
    const s = summariseBudgets([budget({})], spending, '2026-12', 'PHP');
    expect(s.lines[0]!.actual.minor).toBe(250000n);
    expect(s.lines[0]!.remaining.minor).toBe(250000n);
    expect(s.unbudgeted.minor).toBe(0n);
  });

  it('ignores transfers, loan principal, adjustments, opening balances, income and voided rows', () => {
    const spending = spendingByCategory(
      [
        row({ type: 'transfer', minor: 900000n }), // e.g. paying a loan's principal
        row({ type: 'adjustment', direction: 'decrease', minor: 900000n }),
        row({ type: 'opening_balance', minor: 900000n }),
        row({ type: 'income', minor: 900000n }),
        row({ status: 'voided', minor: 900000n }),
        row({ minor: 1000n }),
      ],
      'PHP',
    );
    expect(summariseBudgets([budget({})], spending, '2026-12', 'PHP').actual.minor).toBe(
      1000n,
    );
  });

  it('reports overspend as a negative remaining and sorts it first', () => {
    const spending = spendingByCategory(
      [
        row({ minor: 700000n }),
        row({ categoryId: FUN, minor: 10000n }),
        row({ categoryId: null, minor: 2500n }),
      ],
      'PHP',
    );
    const s = summariseBudgets(
      [budget({}), budget({ categoryId: FUN, amountMinor: 100000n })],
      spending,
      '2026-12',
      'PHP',
    );
    expect(s.lines.map((l) => l.categoryId)).toEqual([FOOD, FUN]);
    expect(s.lines[0]).toMatchObject({ overspent: true });
    expect(s.lines[0]!.remaining.minor).toBe(-200000n);
    expect(s.planned.minor).toBe(600000n);
    expect(s.actual.minor).toBe(710000n);
    expect(s.remaining.minor).toBe(-110000n);
    expect(s.unbudgeted.minor).toBe(2500n); // uncategorised, outside every budget
  });

  it('does not roll unspent money over to the next month', () => {
    const rows = [budget({ effectiveMonth: '2026-11-01' })];
    const s = summariseBudgets(rows, [], '2026-12', 'PHP');
    expect(s.lines[0]!.planned.minor).toBe(500000n); // not 1,000,000 after an empty November
  });
});

describe('month boundaries', () => {
  it('uses the user calendar: 00:30 on 1 January in Manila is January, not December', () => {
    const now = new Date('2026-12-31T16:30:00Z');
    const today = todayInTimezone('Asia/Manila', now);
    expect(monthStart(today)).toBe('2027-01-01');
    expect(monthStart(todayInTimezone('UTC', now))).toBe('2026-12-01');
  });

  it('spans the whole month, leap February included', () => {
    expect([monthStart('2028-02-15'), endOfMonth('2028-02-15')]).toEqual([
      '2028-02-01',
      '2028-02-29',
    ]);
    expect(endOfMonth('2027-02-01')).toBe('2027-02-28');
  });

  it('rejects malformed months', () => {
    expect(() => monthStart('Dec 2026')).toThrow();
  });
});
