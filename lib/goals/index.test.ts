import { describe, expect, it } from 'vitest';
import { earmarkState, goalProgress } from './index';

const base = { currency: 'PHP', today: '2026-12-20' };

describe('goalProgress (HP-049)', () => {
  it('spreads what is left over the months to the target date, rounding up', () => {
    const p = goalProgress({
      ...base,
      targetMinor: 1000000n,
      savedMinor: 250000n,
      targetDate: '2027-03-20',
    });
    expect(p.percent).toBe(25);
    expect(p.toGo.minor).toBe(750000n);
    expect(p.monthsLeft).toBe(3);
    expect(p.perMonth?.minor).toBe(250000n);
    const odd = goalProgress({
      ...base,
      targetMinor: 100000n,
      savedMinor: 0n,
      targetDate: '2027-03-20',
    });
    expect(odd.perMonth?.minor).toBe(33334n); // 3 × 333.34 covers 1,000.00
  });

  it('counts a partial month as a month left, never zero', () => {
    expect(
      goalProgress({
        ...base,
        targetMinor: 100n,
        savedMinor: 0n,
        targetDate: '2027-01-05',
      }).monthsLeft,
    ).toBe(1);
    expect(
      goalProgress({
        ...base,
        targetMinor: 100n,
        savedMinor: 0n,
        targetDate: '2027-01-19',
      }).monthsLeft,
    ).toBe(1);
    expect(
      goalProgress({
        ...base,
        targetMinor: 100n,
        savedMinor: 0n,
        targetDate: '2027-01-20',
      }).monthsLeft,
    ).toBe(1);
    expect(
      goalProgress({
        ...base,
        targetMinor: 100n,
        savedMinor: 0n,
        targetDate: '2027-02-20',
      }).monthsLeft,
    ).toBe(2);
  });

  it('caps at 100% and stops asking once reached', () => {
    const p = goalProgress({
      ...base,
      targetMinor: 100n,
      savedMinor: 150n,
      targetDate: '2027-06-01',
    });
    expect([p.percent, p.reached, p.toGo.minor, p.perMonth]).toEqual([
      100,
      true,
      0n,
      null,
    ]);
  });

  it('flags an overdue goal and gives no monthly figure', () => {
    const p = goalProgress({
      ...base,
      targetMinor: 100n,
      savedMinor: 10n,
      targetDate: '2026-11-30',
    });
    expect([p.overdue, p.perMonth]).toEqual([true, null]);
  });

  it('works without a date', () => {
    const p = goalProgress({
      ...base,
      targetMinor: 300n,
      savedMinor: 100n,
      targetDate: null,
    });
    expect([p.monthsLeft, p.perMonth, p.percent]).toEqual([null, null, 33]);
  });
});

describe('earmarkState', () => {
  it('reports free money, and a shortfall once spending dips below the earmarks', () => {
    expect(earmarkState(1000000n, 600000n, 'PHP').free.minor).toBe(400000n);
    const short = earmarkState(750000n, 1000000n, 'PHP');
    expect([short.free.minor, short.underfundedBy?.minor]).toEqual([0n, 250000n]);
  });
});
