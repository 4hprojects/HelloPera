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
import { todayInTimezone } from '@/lib/finance/currency';
import { getAccount } from '@/services/account.service';
import {
  listReconciliations,
  type ReconciliationStatus,
} from '@/services/reconciliation.service';
import { ReconcileForm, UndoReconciliation } from './reconcile-form';

export const metadata: Metadata = { title: 'Reconcile account' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS: Record<
  ReconciliationStatus,
  { label: string; tone: 'success' | 'info' | 'warning' }
> = {
  matched: { label: 'Matched', tone: 'success' },
  adjusted: { label: 'Adjusted', tone: 'info' },
  unreconciled: { label: 'Difference open', tone: 'warning' },
};

export default async function ReconcilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { profile } = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const account = await getAccount(id);
  if (!account) notFound();
  const history = await listReconciliations(account.id, account.currency_code);
  const today = todayInTimezone(profile.timezone);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={`Reconcile ${account.name}`}
        description="Compare HelloPera with your bank, e-wallet or card statement. Nothing changes unless you choose to adjust."
        actions={
          <Link href="/accounts" className={buttonClass('ghost', 'sm')}>
            Back to accounts
          </Link>
        }
      />

      <Card className="mb-5">
        <CardLabel>Balance in HelloPera today</CardLabel>
        <Amount
          value={account.balance}
          tone={account.nature === 'liability' ? 'liability' : undefined}
          size="lg"
          className="mt-1.5 block"
        />
        <p className="hp-small mt-2 text-text-muted">
          {account.nature === 'liability'
            ? 'For a card or loan, enter the amount the statement says you owe.'
            : 'Enter the closing balance printed on the statement.'}{' '}
          HelloPera counts only entries dated on or before the statement date.
        </p>
      </Card>

      {account.is_archived ? (
        <EmptyState
          title="This account is archived"
          description="Restore it from the accounts page before reconciling."
        />
      ) : (
        <Card className="mb-6">
          <h2 className="hp-h3 mb-3">New reconciliation</h2>
          <ReconcileForm accountId={account.id} today={today} />
        </Card>
      )}

      <section aria-labelledby="history-heading">
        <h2 id="history-heading" className="hp-h3 mb-3">
          History
        </h2>
        {history.length === 0 ? (
          <EmptyState
            title="No reconciliations yet"
            description="Your first one sets a checkpoint you can compare against later."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {history.map((r) => (
              <li key={r.id}>
                <Card className={r.voidedAt ? 'opacity-60' : undefined}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">Statement of {r.statementDate}</span>
                    {r.voidedAt ? (
                      <Badge tone="neutral">Undone</Badge>
                    ) : (
                      <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    )}
                  </div>
                  <dl className="hp-small mt-2 grid grid-cols-3 gap-2">
                    <div>
                      <dt className="text-text-muted">Statement</dt>
                      <dd>
                        <Amount value={r.statementBalance} size="sm" />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">HelloPera then</dt>
                      <dd>
                        <Amount value={r.ledgerBalance} size="sm" />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted">Difference</dt>
                      <dd>
                        <Amount value={r.difference} size="sm" showSign />
                      </dd>
                    </div>
                  </dl>
                  {r.note ? <p className="hp-small mt-2">Reason: {r.note}</p> : null}
                  {r.voidedAt && r.voidReason ? (
                    <p className="hp-small mt-1 text-text-muted">
                      Undone: {r.voidReason}
                    </p>
                  ) : null}
                  {!r.voidedAt && !account.is_archived ? (
                    <UndoReconciliation
                      id={r.id}
                      accountId={account.id}
                      adjusted={r.status === 'adjusted'}
                    />
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
