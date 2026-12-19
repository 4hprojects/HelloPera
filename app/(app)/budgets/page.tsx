import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Amount } from '@/components/finance/amount';
import { Badge } from '@/components/ui/badge';
import { buttonClass } from '@/components/ui/button';
import { Card, CardLabel } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { requireUser } from '@/lib/auth/guards';
import { todayInTimezone } from '@/lib/finance/obligation';
import { budgetOverview } from '@/services/budget.service';
import { listCategories } from '@/services/category.service';
import { isFlagEnabled } from '@/services/plan.service';
import { BudgetForm } from './budget-form';

export const metadata: Metadata = { title: 'Budgets' };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const LABEL = new Intl.DateTimeFormat('en-PH', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

function shift(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default async function BudgetsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { profile } = await requireUser();
  if (!(await isFlagEnabled('budgets_enabled'))) notFound();

  const current = todayInTimezone(profile.timezone).slice(0, 7);
  const asked = (await searchParams).month;
  const month = asked && MONTH.test(asked) ? asked : current;
  const currency = profile.default_currency;

  const [overview, categories] = await Promise.all([
    budgetOverview(month, currency),
    listCategories('expense'),
  ]);
  const label = LABEL.format(new Date(`${month}-01T00:00:00Z`));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Budgets"
        description="A monthly plan per category, compared with what you actually spent. Transfers and loan principal never count; refunds reduce the category of the original purchase."
      />

      <nav aria-label="Month" className="mb-5 flex items-center justify-between gap-2">
        <Link
          href={`/budgets?month=${shift(month, -1)}`}
          className={buttonClass('ghost', 'sm')}
        >
          Previous
        </Link>
        <h2 className="hp-h3" aria-live="polite">
          {label}
        </h2>
        {month < shift(current, 1) ? (
          <Link
            href={`/budgets?month=${shift(month, 1)}`}
            className={buttonClass('ghost', 'sm')}
          >
            Next
          </Link>
        ) : (
          <span className="w-16" aria-hidden="true" />
        )}
      </nav>

      <Card className="mb-5">
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt>
              <CardLabel>Planned</CardLabel>
            </dt>
            <dd>
              <Amount value={overview.planned} size="md" />
            </dd>
          </div>
          <div>
            <dt>
              <CardLabel>Spent</CardLabel>
            </dt>
            <dd>
              <Amount value={overview.actual} size="md" />
            </dd>
          </div>
          <div>
            <dt>
              <CardLabel>{overview.remaining.minor < 0n ? 'Over by' : 'Left'}</CardLabel>
            </dt>
            <dd>
              <Amount
                value={{
                  ...overview.remaining,
                  minor:
                    overview.remaining.minor < 0n
                      ? -overview.remaining.minor
                      : overview.remaining.minor,
                }}
                tone={overview.remaining.minor < 0n ? 'expense' : undefined}
                size="md"
              />
            </dd>
          </div>
        </dl>
        {overview.unbudgeted.minor !== 0n ? (
          <p className="hp-small mt-3 text-text-muted">
            Plus <Amount value={overview.unbudgeted} size="sm" /> spent in categories
            without a budget this month.
          </p>
        ) : null}
      </Card>

      {overview.lines.length === 0 ? (
        <EmptyState
          title={`No budgets for ${label}`}
          description="Add one below. A budget carries forward month to month until you change it."
        />
      ) : (
        <ul className="mb-6 flex flex-col gap-3">
          {overview.lines.map((line) => {
            const name = overview.names.get(line.categoryId) ?? 'Category';
            const pct = Math.round(line.ratio * 100);
            return (
              <li key={line.categoryId}>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{name}</span>
                    {line.overspent ? (
                      <Badge tone="danger">Over budget</Badge>
                    ) : pct >= 80 ? (
                      <Badge tone="warning">{pct}% used</Badge>
                    ) : (
                      <Badge tone="neutral">{pct}% used</Badge>
                    )}
                  </div>
                  <div
                    className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted"
                    role="progressbar"
                    aria-label={`${name}: ${pct}% of budget used`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(pct, 100)}
                  >
                    <div
                      className={`h-full rounded-full ${line.overspent ? 'bg-danger' : pct >= 80 ? 'bg-warning' : 'bg-primary'}`}
                      style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                  </div>
                  <p className="hp-small mt-2 text-text-muted">
                    <Amount value={line.actual} size="sm" /> of{' '}
                    <Amount value={line.planned} size="sm" />
                    {' · '}
                    {line.overspent ? (
                      <>
                        over by{' '}
                        <Amount
                          value={{ ...line.remaining, minor: -line.remaining.minor }}
                          size="sm"
                        />
                      </>
                    ) : (
                      <>
                        <Amount value={line.remaining} size="sm" /> left
                      </>
                    )}
                  </p>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Card>
        <h2 className="hp-h3 mb-1">Set a budget</h2>
        <p className="hp-small mb-4 text-text-muted">
          For {label} onward. Unspent money does not carry over to the next month.
        </p>
        <BudgetForm month={month} currency={currency} categories={categories} />
      </Card>
    </div>
  );
}
