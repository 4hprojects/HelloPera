import { calendarWeeks } from '@/lib/forecast/calendar';
import { compactMoney } from '@/lib/analytics/format';
import { moneyFormatter, privacyHidden } from '@/lib/privacy/server';
import { cn } from '@/lib/utils/cn';
import type { ForecastPoint } from '@/types/forecast';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * HP-051 — the forecast window as a calendar. Each day with movements shows
 * its money in and out; the shortfall day and the lowest day are marked. The
 * figures are the same points the chart and timeline use, so the three
 * views cannot disagree.
 */
export async function ForecastCalendar({
  points,
  today,
  lowestDate,
  shortfallDate,
}: {
  points: ForecastPoint[];
  today: string;
  lowestDate: string | null;
  shortfallDate: string | null;
}) {
  const fmt = await moneyFormatter();
  const hidden = await privacyHidden();
  // Cells are narrow on a phone: a compact figure there, the exact one for screen readers.
  const short = (m: ForecastPoint['inflows']) =>
    hidden ? '•••' : compactMoney(m.minor, m.currency).replace(/[^\d.,KMB]/g, '');
  const weeks = calendarWeeks(points);
  return (
    <table className="w-full table-fixed border-separate border-spacing-1 text-xs">
      <caption className="sr-only">Money in and out by day across the forecast</caption>
      <thead>
        <tr>
          {DAYS.map((d) => (
            <th key={d} scope="col" className="pb-1 font-medium text-text-muted">
              {d}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week, i) => (
          <tr key={i}>
            {week.map((p, j) => {
              if (!p) return <td key={j} aria-hidden="true" />;
              const day = Number(p.date.slice(8));
              const first = day === 1 || p.date === points[0]?.date;
              const marks = [
                p.date === today ? 'today' : null,
                p.date === shortfallDate ? 'balance falls below zero' : null,
                p.date === lowestDate && p.date !== today ? 'lowest balance' : null,
              ].filter(Boolean);
              const moves = [
                p.inflows.minor > 0n ? `in ${fmt(p.inflows)}` : null,
                p.outflows.minor > 0n ? `out ${fmt(p.outflows)}` : null,
              ].filter(Boolean);
              return (
                <td
                  key={j}
                  className={cn(
                    'h-14 rounded-md border p-0.5 align-top sm:p-1',
                    p.date === shortfallDate
                      ? 'border-danger bg-tint-danger'
                      : p.date === lowestDate && p.date !== today
                        ? 'border-warning bg-tint-warning'
                        : 'border-border bg-surface',
                  )}
                  title={p.events.map((e) => e.label).join(', ') || undefined}
                >
                  <span
                    className={cn(
                      'block font-medium',
                      p.date === today && 'text-primary-text',
                    )}
                  >
                    {first ? p.date.slice(5).replace('-', '/') : day}
                    <span className="sr-only">
                      {` ${p.date}`}
                      {marks.length ? `, ${marks.join(', ')}` : ''}
                      {moves.length ? `: ${moves.join(', ')}` : ''}
                      {p.events.length
                        ? ` (${p.events.map((e) => e.label).join(', ')})`
                        : ''}
                    </span>
                  </span>
                  {p.inflows.minor > 0n ? (
                    <span
                      aria-hidden="true"
                      className="block truncate text-[0.6875rem] text-success-text sm:text-xs"
                    >
                      +{short(p.inflows)}
                    </span>
                  ) : null}
                  {p.outflows.minor > 0n ? (
                    <span
                      aria-hidden="true"
                      className="block truncate text-[0.6875rem] text-text sm:text-xs"
                    >
                      −{short(p.outflows)}
                    </span>
                  ) : null}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
