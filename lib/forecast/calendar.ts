import type { ForecastPoint } from '@/types/forecast';

/**
 * HP-051: lay the forecast's day-by-day points out as calendar weeks,
 * Monday first. Days outside the window are null so the grid stays aligned.
 * Pure: the page renders whatever this returns.
 */
export type CalendarWeek = Array<ForecastPoint | null>;

/** 0 = Monday … 6 = Sunday, from a YYYY-MM-DD read as a calendar date. */
export function weekdayMondayFirst(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function calendarWeeks(points: readonly ForecastPoint[]): CalendarWeek[] {
  if (points.length === 0) return [];
  const cells: Array<ForecastPoint | null> = [
    ...Array.from({ length: weekdayMondayFirst(points[0]!.date) }, () => null),
    ...points,
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: CalendarWeek[] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
