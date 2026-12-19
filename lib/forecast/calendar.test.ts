import { describe, expect, it } from 'vitest';
import { money } from '@/lib/money';
import type { ForecastPoint } from '@/types/forecast';
import { calendarWeeks, weekdayMondayFirst } from './calendar';
import { addDays } from './project';

const z = money(0n, 'PHP');
const point = (date: string): ForecastPoint => ({
  date,
  openingProjectedBalance: z,
  inflows: z,
  outflows: z,
  closingProjectedBalance: z,
  events: [],
});

describe('calendarWeeks (HP-051)', () => {
  it('starts weeks on Monday and pads both ends', () => {
    expect(weekdayMondayFirst('2026-12-21')).toBe(0); // a Monday
    expect(weekdayMondayFirst('2026-12-20')).toBe(6); // a Sunday
    const days = Array.from({ length: 31 }, (_, i) => point(addDays('2026-12-20', i)));
    const weeks = calendarWeeks(days);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]!.slice(0, 6).every((c) => c === null)).toBe(true);
    expect(weeks[0]![6]!.date).toBe('2026-12-20');
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.at(-1)!.at(-1)).toBeNull();
  });

  it('crosses month and year ends without skipping a day', () => {
    const days = Array.from({ length: 14 }, (_, i) => point(addDays('2026-12-28', i)));
    const dates = calendarWeeks(days)
      .flat()
      .filter(Boolean)
      .map((p) => p!.date);
    expect(dates).toContain('2026-12-31');
    expect(dates).toContain('2027-01-01');
    expect(new Set(dates).size).toBe(14);
  });

  it('returns nothing for an empty window', () => {
    expect(calendarWeeks([])).toEqual([]);
  });
});
