-- HP-055: product metrics from records HelloPera already holds.
--
-- No tracking is added. Every figure below is an aggregate over data the
-- service already keeps to work at all (profiles, transactions, budgets,
-- goals, reconciliations, documents, extraction results, subscriptions and
-- the anonymous deletion audit row). Nothing per user leaves this function:
-- it returns counts, rates and one median, never ids, names, amounts or text.
-- Service role only; the admin page calls it behind requireAdmin().
--
-- Definitions (also on the admin page and in docs/BETA-PLAN.md):
--   signups_30d             profiles created in the last 30 days
--   activated_account       of those, users with at least one financial account
--   activated_transaction   of those, users with at least one transaction that is
--                           not an opening balance
--   median_hours_to_first   median hours from sign-up to that first transaction,
--                           users who signed up in the last 90 days and made one
--   d7_cohort / d7_retained users who signed up 14–60 days ago / of those, users
--                           who created a transaction 7–13 days after sign-up
--   d30_cohort / d30_retained same, signed up 37–120 days ago, active 30–36 days after
--   active_30d              users who created any transaction in the last 30 days
--   uses_*                  of active_30d, users with at least one budget, goal,
--                           reconciliation or document
--   ocr_confirmed / ocr_reviewed  extraction results confirmed / confirmed or
--                           discarded in the last 30 days
--   deletions_30d           completed account deletions (anonymous audit rows)
--   paying_users            active or trialing subscriptions on a paid plan
--   total_users             all profiles
--
-- Rollback: drop function public.product_metrics();

create or replace function public.product_metrics()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
with
first_tx as (
  select t.user_id, min(t.created_at) as first_at
    from public.transactions t
   where t.type <> 'opening_balance'
   group by t.user_id
),
recent as (
  select p.id, p.created_at from public.profiles p
   where p.created_at >= now() - interval '30 days'
),
active as (
  select distinct t.user_id from public.transactions t
   where t.type <> 'opening_balance' and t.created_at >= now() - interval '30 days'
),
d7 as (
  select p.id,
         exists (select 1 from public.transactions t
                  where t.user_id = p.id and t.type <> 'opening_balance'
                    and t.created_at >= p.created_at + interval '7 days'
                    and t.created_at <  p.created_at + interval '14 days') as kept
    from public.profiles p
   where p.created_at between now() - interval '60 days' and now() - interval '14 days'
),
d30 as (
  select p.id,
         exists (select 1 from public.transactions t
                  where t.user_id = p.id and t.type <> 'opening_balance'
                    and t.created_at >= p.created_at + interval '30 days'
                    and t.created_at <  p.created_at + interval '37 days') as kept
    from public.profiles p
   where p.created_at between now() - interval '120 days' and now() - interval '37 days'
)
select jsonb_build_object(
  'generated_at', now(),
  'total_users', (select count(*) from public.profiles),
  'signups_30d', (select count(*) from recent),
  'activated_account', (select count(*) from recent r
                         where exists (select 1 from public.accounts a where a.user_id = r.id)),
  'activated_transaction', (select count(*) from recent r join first_tx f on f.user_id = r.id),
  'median_hours_to_first', (
    select round((percentile_cont(0.5) within group (
             order by extract(epoch from (f.first_at - p.created_at)) / 3600))::numeric, 1)
      from public.profiles p join first_tx f on f.user_id = p.id
     where p.created_at >= now() - interval '90 days'),
  'd7_cohort', (select count(*) from d7),
  'd7_retained', (select count(*) from d7 where kept),
  'd30_cohort', (select count(*) from d30),
  'd30_retained', (select count(*) from d30 where kept),
  'active_30d', (select count(*) from active),
  'uses_budgets', (select count(*) from active a
                    where exists (select 1 from public.budgets b where b.user_id = a.user_id)),
  'uses_goals', (select count(*) from active a
                  where exists (select 1 from public.savings_goals g where g.user_id = a.user_id)),
  'uses_reconciliation', (select count(*) from active a
                  where exists (select 1 from public.account_reconciliations r where r.user_id = a.user_id)),
  'uses_documents', (select count(*) from active a
                  where exists (select 1 from public.documents d where d.user_id = a.user_id)),
  'ocr_confirmed', (select count(*) from public.extraction_results e
                     where e.status = 'confirmed' and e.updated_at >= now() - interval '30 days'),
  'ocr_reviewed', (select count(*) from public.extraction_results e
                    where e.status in ('confirmed', 'discarded') and e.updated_at >= now() - interval '30 days'),
  'deletions_30d', (select count(*) from public.audit_logs l
                     where l.entity_type = 'auth' and l.event_type = 'account_deleted'
                       and l.created_at >= now() - interval '30 days'),
  'paying_users', (select count(distinct s.user_id) from public.subscriptions s
                    join public.plans pl on pl.id = s.plan_id
                   where s.status in ('active', 'trialing') and pl.code <> 'free')
);
$$;
revoke all on function public.product_metrics() from public, anon, authenticated;
grant execute on function public.product_metrics() to service_role;
