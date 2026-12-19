-- HP-049: savings goals.
--
-- A goal has a target and an optional date, and lives in one asset account
-- where the money actually is. Progress is the sum of allocations: earmarks
-- of money already in that account, never transfers. Allocating moves no
-- cash and posts no transaction, so the account balance, net worth and
-- cash flow are unchanged, and nothing is counted twice.
--
-- The double-count guard: under a lock on the account row, a new allocation
-- may not exceed the account's balance minus everything already earmarked
-- there for active goals. Spending can later push the balance below the
-- earmarked total. That is reported as underfunded rather than blocked,
-- because a goal must never stop someone recording what really happened.
--
-- Archiving a goal releases its earmarks. Allocations are append-only. A
-- withdrawal is a negative allocation, and cannot take a goal below zero.
--
-- Also: the export gains budgets, savings_goals and goal_allocations.
--
-- Rollback: drop function public.allocate_to_goal(uuid,uuid,uuid,numeric,text),
-- public.archive_savings_goal(uuid,uuid), public.update_savings_goal(uuid,uuid,text,numeric,date),
-- public.create_savings_goal(uuid,uuid,uuid,text,numeric,date); drop table
-- public.goal_allocations, public.savings_goals; delete the
-- savings_goals_enabled flag; re-run export_financial_snapshot from
-- 20261219000400.

create table public.savings_goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  account_id     uuid not null references public.accounts (id) on delete cascade,
  request_id     uuid not null,
  name           text not null check (char_length(btrim(name)) between 1 and 80),
  target_amount  numeric(18, 2) not null check (target_amount > 0 and target_amount <= 9999999999999999.99),
  currency_code  text not null check (currency_code ~ '^[A-Z]{3}$'),
  target_date    date,
  archived_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (user_id, request_id)
);

create table public.goal_allocations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  goal_id     uuid not null references public.savings_goals (id) on delete cascade,
  request_id  uuid not null,
  amount      numeric(18, 2) not null check (amount <> 0 and abs(amount) <= 9999999999999999.99),
  note        text check (note is null or char_length(note) <= 200),
  created_at  timestamptz not null default now(),
  unique (user_id, request_id)
);

comment on table public.savings_goals is
  'HP-049. A target held in one asset account. Progress = sum(goal_allocations.amount). Writes only through the goal RPCs.';
comment on table public.goal_allocations is
  'HP-049. Append-only earmarks of money already in the goal account; never a transfer or a transaction. Negative = withdrawal.';

create index savings_goals_account_idx on public.savings_goals (account_id);
create index savings_goals_user_idx on public.savings_goals (user_id);
create index goal_allocations_goal_idx on public.goal_allocations (goal_id);
create index goal_allocations_user_idx on public.goal_allocations (user_id);

alter table public.savings_goals enable row level security;
alter table public.goal_allocations enable row level security;
create policy savings_goals_select_own on public.savings_goals
  for select to authenticated using (user_id = (select auth.uid()));
create policy goal_allocations_select_own on public.goal_allocations
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.savings_goals, public.goal_allocations from anon, authenticated;
revoke all on public.savings_goals, public.goal_allocations from anon;

create trigger set_updated_at before update on public.savings_goals
  for each row execute function public.set_updated_at();
create trigger reject_writes_during_deletion before insert or update on public.savings_goals
  for each row execute function public.reject_writes_during_deletion();
create trigger reject_writes_while_frozen before insert or update on public.savings_goals
  for each statement execute function public.reject_writes_while_frozen();
create trigger reject_writes_during_deletion before insert or update on public.goal_allocations
  for each row execute function public.reject_writes_during_deletion();
create trigger reject_writes_while_frozen before insert or update on public.goal_allocations
  for each statement execute function public.reject_writes_while_frozen();

-- Owned, not archived, an asset. Returns the account currency.
create or replace function public.assert_goal_account(p_user_id uuid, p_account_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid; v_nature text; v_archived boolean; v_currency text;
begin
  select user_id, nature, is_archived, currency_code
    into v_owner, v_nature, v_archived, v_currency
  from public.accounts where id = p_account_id;
  if v_owner is null or v_owner <> p_user_id then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_archived then
    raise exception 'ACCOUNT_ARCHIVED' using errcode = 'P0001';
  end if;
  if v_nature <> 'asset' then
    raise exception 'GOAL_ACCOUNT_NOT_ASSET' using errcode = 'P0001';
  end if;
  return v_currency;
end;
$$;

create or replace function public.create_savings_goal(
  p_user_id     uuid,
  p_request_id  uuid,
  p_account_id  uuid,
  p_name        text,
  p_target      numeric,
  p_target_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_currency text;
  v_id uuid;
begin
  if p_request_id is null or p_account_id is null then
    raise exception 'GOAL_INVALID' using errcode = '22023';
  end if;
  select id into v_id from public.savings_goals where user_id = p_user_id and request_id = p_request_id;
  if v_id is not null then
    return v_id;
  end if;
  if p_target is null or p_target <= 0 or p_target <> round(p_target, 2) then
    raise exception 'GOAL_INVALID_AMOUNT' using errcode = '22023';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    raise exception 'GOAL_INVALID_NAME' using errcode = '22023';
  end if;
  v_currency := public.assert_goal_account(p_user_id, p_account_id);

  insert into public.savings_goals (user_id, account_id, request_id, name, target_amount, currency_code, target_date)
  values (p_user_id, p_account_id, p_request_id, btrim(p_name), p_target, v_currency, p_target_date)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_savings_goal(
  p_user_id     uuid,
  p_goal_id     uuid,
  p_name        text,
  p_target      numeric,
  p_target_date date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_target is null or p_target <= 0 or p_target <> round(p_target, 2) then
    raise exception 'GOAL_INVALID_AMOUNT' using errcode = '22023';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then
    raise exception 'GOAL_INVALID_NAME' using errcode = '22023';
  end if;
  update public.savings_goals
     set name = btrim(p_name), target_amount = p_target, target_date = p_target_date
   where id = p_goal_id and user_id = p_user_id and archived_at is null;
  if not found then
    raise exception 'GOAL_NOT_FOUND' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.archive_savings_goal(p_user_id uuid, p_goal_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.savings_goals set archived_at = now()
   where id = p_goal_id and user_id = p_user_id and archived_at is null;
  if not found then
    raise exception 'GOAL_NOT_FOUND' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.allocate_to_goal(
  p_user_id    uuid,
  p_request_id uuid,
  p_goal_id    uuid,
  p_amount     numeric,
  p_note       text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing  public.goal_allocations%rowtype;
  v_goal      public.savings_goals%rowtype;
  v_balance   numeric(18, 2);
  v_earmarked numeric(18, 2);
  v_goal_sum  numeric(18, 2);
  v_id        uuid;
begin
  if p_request_id is null or p_goal_id is null then
    raise exception 'GOAL_INVALID' using errcode = '22023';
  end if;
  if p_amount is null or p_amount = 0 or p_amount <> round(p_amount, 2) then
    raise exception 'GOAL_INVALID_AMOUNT' using errcode = '22023';
  end if;

  select * into v_existing from public.goal_allocations
   where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_existing.goal_id <> p_goal_id or v_existing.amount <> p_amount then
      raise exception 'REQUEST_ALREADY_USED' using errcode = 'P0001';
    end if;
    return jsonb_build_object('id', v_existing.id, 'replayed', true,
      'allocated', (select sum(amount)::text from public.goal_allocations where goal_id = p_goal_id));
  end if;

  select * into v_goal from public.savings_goals where id = p_goal_id and user_id = p_user_id;
  if not found then
    raise exception 'GOAL_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_goal.archived_at is not null then
    raise exception 'GOAL_ARCHIVED' using errcode = 'P0001';
  end if;
  perform public.assert_goal_account(p_user_id, v_goal.account_id);

  -- Serialise every allocation against this account.
  select current_balance into v_balance from public.accounts where id = v_goal.account_id for update;

  select coalesce(sum(a.amount), 0) into v_goal_sum
    from public.goal_allocations a where a.goal_id = p_goal_id;

  if p_amount < 0 then
    if -p_amount > v_goal_sum then
      raise exception 'GOAL_WITHDRAW_EXCEEDS_SAVED' using errcode = 'P0001';
    end if;
  else
    select coalesce(sum(a.amount), 0) into v_earmarked
      from public.goal_allocations a
      join public.savings_goals g on g.id = a.goal_id
     where g.account_id = v_goal.account_id and g.archived_at is null;
    if p_amount > v_balance - v_earmarked then
      raise exception 'GOAL_EXCEEDS_AVAILABLE' using errcode = 'P0001';
    end if;
  end if;

  insert into public.goal_allocations (user_id, goal_id, request_id, amount, note)
  values (p_user_id, p_goal_id, p_request_id, p_amount, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'replayed', false, 'allocated', (v_goal_sum + p_amount)::text);
end;
$$;

revoke all on function public.assert_goal_account(uuid, uuid) from public, anon, authenticated;
revoke all on function public.create_savings_goal(uuid, uuid, uuid, text, numeric, date) from public, anon, authenticated;
revoke all on function public.update_savings_goal(uuid, uuid, text, numeric, date) from public, anon, authenticated;
revoke all on function public.archive_savings_goal(uuid, uuid) from public, anon, authenticated;
revoke all on function public.allocate_to_goal(uuid, uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.assert_goal_account(uuid, uuid) to service_role;
grant execute on function public.create_savings_goal(uuid, uuid, uuid, text, numeric, date) to service_role;
grant execute on function public.update_savings_goal(uuid, uuid, text, numeric, date) to service_role;
grant execute on function public.archive_savings_goal(uuid, uuid) to service_role;
grant execute on function public.allocate_to_goal(uuid, uuid, uuid, numeric, text) to service_role;
grant select on public.savings_goals, public.goal_allocations to authenticated;
grant all on public.savings_goals, public.goal_allocations to service_role;

insert into public.feature_flags (key, enabled, config)
values (
  'savings_goals_enabled',
  true,
  '{"note": "HP-049. Turn OFF to hide savings goals. Goals and allocations are kept."}'::jsonb
)
on conflict (key) do nothing;

create or replace function public.export_financial_snapshot() returns jsonb
language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
  'accounts', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, name, type, nature, currency_code, opening_balance::text as opening_balance, current_balance::text as current_balance, institution_name, is_active, is_archived, created_at from public.accounts) r),
  'categories', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, name, type, is_system, is_active, created_at from public.categories) r),
  'transactions', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, type, direction, amount::text as amount, currency_code, transaction_date, source_account_id, destination_account_id, category_id, merchant_name, description, notes, refund_of_transaction_id, status, void_reason, created_at from public.transactions) r),
  'bills', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, provider_name, description, category_id, amount::text as amount, currency_code, due_date, status, notes, installment_amount::text as installment_amount, installment_count, installments_prior, recurring_rule_id, created_at from public.bills) r),
  'receivables', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, party_name, description, amount::text as amount, currency_code, borrowed_date, due_date, status, notes, created_at from public.receivables) r),
  'expected_income', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, source_name, description, category_id, amount::text as amount, currency_code, expected_date, status, notes, recurring_rule_id, created_at from public.expected_income) r),
  'recurring_rules', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, rule_type, name, description, amount::text as amount, currency_code, frequency, interval_count, day_of_month, day_of_week, start_date, end_date, is_active, is_paused, created_at from public.recurring_rules) r),
  'documents', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, document_type, original_filename, original_mime_type, original_size_bytes, processing_status, retention_status, created_at from public.documents) r),
  'bill_payments', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, bill_id, transaction_id, amount_applied::text as amount_applied, created_at from public.bill_payments) r),
  'receivable_payments', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, receivable_id, transaction_id, amount_applied::text as amount_applied, created_at from public.receivable_payments) r),
  'expected_income_receipts', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, expected_income_id, transaction_id, amount_applied::text as amount_applied, created_at from public.expected_income_receipts) r),
  'expected_events', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, recurring_rule_id, event_type, name, amount::text as amount, currency_code, scheduled_date, status, account_id, category_id, actual_transaction_id, include_in_forecast, detached_from_rule, source_entity_type, source_entity_id, created_at from public.expected_events) r),
  'loan_details', (select coalesce(jsonb_agg(r order by r.account_id),'[]'::jsonb) from (select account_id, principal::text as principal, start_date, interest_rate_apr::text as interest_rate_apr, term_months, payment_amount::text as payment_amount, payment_frequency, next_due_date, recurring_rule_id, created_at from public.loan_details) r),
  'account_details', (select coalesce(jsonb_agg(r order by r.account_id),'[]'::jsonb) from (select account_id, last4, kind, created_at from public.account_details) r),
  'account_reconciliations', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, account_id, statement_date, statement_balance::text as statement_balance, ledger_balance::text as ledger_balance, difference::text as difference, status, adjustment_transaction_id, note, voided_at, void_reason, created_at from public.account_reconciliations) r),
  'budgets', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, category_id, currency_code, effective_month, amount::text as amount, created_at, updated_at from public.budgets) r),
  'savings_goals', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, account_id, name, target_amount::text as target_amount, currency_code, target_date, archived_at, created_at, updated_at from public.savings_goals) r),
  'goal_allocations', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, goal_id, amount::text as amount, note, created_at from public.goal_allocations) r)
) where auth.uid() is not null;
$$;
revoke all on function public.export_financial_snapshot() from public,anon;
grant execute on function public.export_financial_snapshot() to authenticated;
