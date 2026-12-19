/**
 * HP-055: turning the product_metrics() aggregate into readable lines. Each
 * rate carries its denominator, and a rate over fewer than MIN_DENOMINATOR
 * people is shown as counts only, because "100%" of two users means nothing.
 */
export const MIN_DENOMINATOR = 5;

export type ProductMetrics = Record<string, number | string | null>;

export type MetricLine = { label: string; value: string; note: string };

export function rate(part: number, whole: number): string {
  if (whole === 0) return 'no one yet';
  if (whole < MIN_DENOMINATOR) return `${part} of ${whole}`;
  return `${Math.round((part / whole) * 100)}% (${part} of ${whole})`;
}

const n = (m: ProductMetrics, k: string) => Number(m[k] ?? 0);

export function metricLines(m: ProductMetrics): MetricLine[] {
  const active = n(m, 'active_30d');
  const hours = m.median_hours_to_first;
  return [
    {
      label: 'Sign-ups, last 30 days',
      value: String(n(m, 'signups_30d')),
      note: `${n(m, 'total_users')} users in total`,
    },
    {
      label: 'Added an account',
      value: rate(n(m, 'activated_account'), n(m, 'signups_30d')),
      note: 'of sign-ups in the last 30 days',
    },
    {
      label: 'Recorded a transaction',
      value: rate(n(m, 'activated_transaction'), n(m, 'signups_30d')),
      note: 'of the same sign-ups; opening balances do not count',
    },
    {
      label: 'Time to first transaction',
      value: hours === null || hours === undefined ? 'no data yet' : `${hours} h median`,
      note: 'sign-ups in the last 90 days who recorded one',
    },
    {
      label: 'Day-7 retention',
      value: rate(n(m, 'd7_retained'), n(m, 'd7_cohort')),
      note: 'signed up 14–60 days ago; active on days 7–13',
    },
    {
      label: 'Day-30 retention',
      value: rate(n(m, 'd30_retained'), n(m, 'd30_cohort')),
      note: 'signed up 37–120 days ago; active on days 30–36',
    },
    {
      label: 'Active, last 30 days',
      value: String(active),
      note: 'recorded at least one transaction',
    },
    {
      label: 'Use budgets',
      value: rate(n(m, 'uses_budgets'), active),
      note: 'of active users',
    },
    {
      label: 'Use savings goals',
      value: rate(n(m, 'uses_goals'), active),
      note: 'of active users',
    },
    {
      label: 'Reconcile accounts',
      value: rate(n(m, 'uses_reconciliation'), active),
      note: 'of active users',
    },
    {
      label: 'Keep documents',
      value: rate(n(m, 'uses_documents'), active),
      note: 'of active users',
    },
    {
      label: 'Document reads confirmed',
      value: rate(n(m, 'ocr_confirmed'), n(m, 'ocr_reviewed')),
      note: 'of reviewed reads, last 30 days',
    },
    {
      label: 'Account deletions',
      value: String(n(m, 'deletions_30d')),
      note: 'last 30 days',
    },
    {
      label: 'Paying users',
      value: rate(n(m, 'paying_users'), n(m, 'total_users')),
      note: 'active or trialing paid plans',
    },
  ];
}
