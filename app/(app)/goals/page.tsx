import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Amount } from '@/components/finance/amount';
import { MoneyText } from '@/components/finance/money-text';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/states';
import { requireUser } from '@/lib/auth/guards';
import { todayInTimezone } from '@/lib/finance/obligation';
import { listAccounts } from '@/services/account.service';
import { listGoals } from '@/services/goal.service';
import { isFlagEnabled } from '@/services/plan.service';
import { AllocateForm, ArchiveGoalButton, CreateGoalForm } from './goal-forms';

export const metadata: Metadata = { title: 'Savings goals' };

export default async function GoalsPage() {
  const { profile } = await requireUser();
  if (!(await isFlagEnabled('savings_goals_enabled'))) notFound();
  const today = todayInTimezone(profile.timezone);
  const [{ goals, accounts }, all] = await Promise.all([
    listGoals(today),
    listAccounts(),
  ]);
  const assetAccounts = all
    .filter((a) => a.nature === 'asset' && !a.is_archived)
    .map((a) => ({ id: a.id, name: a.name, currency: a.currency_code }));
  const accountName = new Map(all.map((a) => [a.id, a.name]));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Savings goals"
        description="Set money aside in the account where it already is. Setting aside moves no money and is not a transaction, so your balances and net worth stay the same."
      />

      {accounts.some((a) => a.state.underfundedBy) ? (
        <Card className="mb-5 border-warning">
          {accounts
            .filter((a) => a.state.underfundedBy)
            .map((a) => (
              <p key={a.id} className="hp-small">
                <strong>{a.name}</strong> now holds less than its goals have set aside,
                short by <MoneyText value={a.state.underfundedBy!} />. Release some money
                from a goal, or add to the account.
              </p>
            ))}
        </Card>
      ) : null}

      {goals.length === 0 ? (
        <EmptyState
          title="No goals yet"
          description="An emergency fund, a trip or tuition: name it, set a target and set money aside as you go."
        />
      ) : (
        <ul className="mb-6 flex flex-col gap-3">
          {goals.map((g) => {
            const p = g.progress;
            const free = accounts.find((a) => a.id === g.accountId)?.state.free;
            return (
              <li key={g.id}>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{g.name}</span>
                    {p.reached ? (
                      <Badge tone="success">Reached</Badge>
                    ) : p.overdue ? (
                      <Badge tone="warning">Past target date</Badge>
                    ) : (
                      <Badge tone="neutral">{p.percent}%</Badge>
                    )}
                  </div>
                  <div
                    className="mt-3 h-2 overflow-hidden rounded-full bg-surface-muted"
                    role="progressbar"
                    aria-label={`${g.name}: ${p.percent}% saved`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={p.percent}
                  >
                    <div
                      className={`h-full rounded-full ${p.reached ? 'bg-success' : 'bg-primary'}`}
                      style={{ width: `${p.percent}%` }}
                    />
                  </div>
                  <p className="hp-small mt-2 text-text-muted">
                    <Amount value={p.saved} size="sm" /> of{' '}
                    <Amount value={p.target} size="sm" /> in{' '}
                    {accountName.get(g.accountId) ?? 'your account'}
                    {g.targetDate ? ` · by ${g.targetDate}` : ''}
                  </p>
                  {p.perMonth ? (
                    <p className="hp-small text-text-muted">
                      About <MoneyText value={p.perMonth} /> a month gets you there
                      {p.monthsLeft === 1 ? ' this month' : ` in ${p.monthsLeft} months`}.
                    </p>
                  ) : null}
                  {free ? (
                    <p className="hp-small text-text-muted">
                      Free to set aside in this account: <MoneyText value={free} />
                    </p>
                  ) : null}
                  <AllocateForm goalId={g.id} goalName={g.name} />
                  <div className="mt-2 flex justify-end">
                    <ArchiveGoalButton goalId={g.id} />
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Card>
        <h2 className="hp-h3 mb-3">New goal</h2>
        {assetAccounts.length === 0 ? (
          <p className="hp-small text-text-muted">
            Add a cash, bank or e-wallet account first.
          </p>
        ) : (
          <CreateGoalForm accounts={assetAccounts} today={today} />
        )}
      </Card>
    </div>
  );
}
