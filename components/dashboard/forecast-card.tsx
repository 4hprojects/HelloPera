import Link from 'next/link';
import { Card, CardLabel } from '@/components/ui/card';
import { isNegative, money, subtract } from '@/lib/money';
import { moneyFormatter } from '@/lib/privacy/server';
import type { Money } from '@/lib/money';

/**
 * §52 — "Add lightweight card: Projected 30-Day Balance. Do not overcrowd
 * dashboard."
 *
 * One number and its direction. Everything else — the timeline, the horizons,
 * the assumptions — lives on /forecast, which this links to.
 */
export async function ForecastCard({
  opening,
  closing,
  lowest,
  today,
}: {
  /** Liquid cash today. */
  opening: Money;
  closing: Money;
  lowest?: { date: string; balance: Money };
  today?: string;
}) {
  const fmt = await moneyFormatter();
  const change = subtract(closing, opening);
  const falling = isNegative(change);
  const magnitude = money(
    change.minor < 0n ? -change.minor : change.minor,
    change.currency,
  );

  return (
    <Link
      href="/forecast"
      className="block rounded-[var(--radius-hp)] transition-colors hover:opacity-90"
    >
      <Card>
        <div className="mb-3 border-b border-border pb-3">
          <CardLabel>Cash you can spend today</CardLabel>
          <p className="hp-h3 mt-1 text-text">{fmt(opening)}</p>
          <p className="mt-1 text-xs text-text-muted">
            Cash, bank and e-wallet balances. Cards, loans and investments are left out.
          </p>
        </div>
        <CardLabel>Projected in 30 days</CardLabel>
        <p
          className={
            isNegative(closing) ? 'hp-h2 mt-1 text-danger-text' : 'hp-h2 mt-1 text-text'
          }
        >
          {fmt(closing)}
        </p>
        <p className="mt-1 text-xs text-text-muted">
          {change.minor === 0n
            ? 'No change projected'
            : /* The word carries the direction, not just the sign. */
              `${falling ? 'Down' : 'Up'} ${fmt(magnitude)} from today`}
        </p>
        {lowest && lowest.date !== today ? (
          <p
            className={
              isNegative(lowest.balance)
                ? 'mt-1 text-xs font-medium text-danger-text'
                : 'mt-1 text-xs text-text-muted'
            }
          >
            Lowest {fmt(lowest.balance)} on {lowest.date}
          </p>
        ) : null}
      </Card>
    </Link>
  );
}
