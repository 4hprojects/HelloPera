-- HP-048: monthly category budgets.
--
-- A budget row says "from this month on, plan this much for this category".
-- It applies to every later month until another row for the same category and
-- currency replaces it; a row with a null amount stops the budget from its
-- month. So "set it once" works without a row per month, and changing next
-- month's plan leaves this month's history intact.
--
-- Rollover policy (D-010): none. Each month is measured against its own
-- planned amount; unspent money does not carry over and overspend is not
-- deducted from the next month. The figure stays one subtraction anyone can
-- check.
--
-- Actual spending is computed in the app from the same rows and rules as
-- analytics (confirmed expenses net of refunds, attributed to the original
-- purchase's category; transfers, loan principal, adjustments and opening
-- balances excluded). Nothing here stores an actual, so it cannot drift.
--
-- Rollback: drop function public.set_budget(uuid,uuid,text,date,numeric);
-- drop table public.budgets; delete from public.feature_flags where key =
-- 'budgets_enabled'.

create table public.budgets (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  category_id      uuid not null references public.categories (id) on delete cascade,
  currency_code    text not null check (currency_code ~ '^[A-Z]{3}$'),
  effective_month  date not null check (effective_month = date_trunc('month', effective_month)::date),
  amount           numeric(18, 2)
    check (amount is null or (amount > 0 and amount <= 9999999999999999.99)),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, category_id, currency_code, effective_month)
);

comment on table public.budgets is
  'HP-048. Planned monthly spend per category, effective from effective_month until a later row replaces it. amount null = stopped. No rollover. Writes only through set_budget.';

create index budgets_category_idx on public.budgets (category_id);

alter table public.budgets enable row level security;
create policy budgets_select_own on public.budgets
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.budgets from anon, authenticated;
revoke all on public.budgets from anon;

create trigger set_updated_at before update on public.budgets
  for each row execute function public.set_updated_at();
create trigger reject_writes_during_deletion before insert or update on public.budgets
  for each row execute function public.reject_writes_during_deletion();
create trigger reject_writes_while_frozen before insert or update on public.budgets
  for each statement execute function public.reject_writes_while_frozen();

-- Upsert the plan for one category from one month. The category must be a
-- system category or the caller's own, active, and usable for expenses.
create or replace function public.set_budget(
  p_user_id     uuid,
  p_category_id uuid,
  p_currency    text,
  p_month       date,
  p_amount      numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_id    uuid;
begin
  if p_user_id is null or p_category_id is null or p_month is null then
    raise exception 'BUDGET_INVALID' using errcode = '22023';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'BUDGET_INVALID_CURRENCY' using errcode = '22023';
  end if;
  if p_amount is not null and (p_amount <= 0 or p_amount <> round(p_amount, 2)) then
    raise exception 'BUDGET_INVALID_AMOUNT' using errcode = '22023';
  end if;

  perform 1 from public.categories c
   where c.id = p_category_id
     and (c.is_system or c.user_id = p_user_id)
     and c.is_active
     and c.type in ('expense', 'both');
  if not found then
    raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.budgets (user_id, category_id, currency_code, effective_month, amount)
  values (p_user_id, p_category_id, p_currency, v_month, p_amount)
  on conflict (user_id, category_id, currency_code, effective_month)
  do update set amount = excluded.amount
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.set_budget(uuid, uuid, text, date, numeric) from public, anon, authenticated;
grant execute on function public.set_budget(uuid, uuid, text, date, numeric) to service_role;
grant select on public.budgets to authenticated;
grant all on public.budgets to service_role;

insert into public.feature_flags (key, enabled, config)
values (
  'budgets_enabled',
  true,
  '{"note": "HP-048. Turn OFF to hide budgets. Rows are kept."}'::jsonb
)
on conflict (key) do nothing;
