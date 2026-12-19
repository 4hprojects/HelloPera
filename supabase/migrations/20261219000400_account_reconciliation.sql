-- HP-046: statement reconciliation.
--
-- A user compares an account with a bank, e-wallet or card statement: "on
-- 30 November the statement says 12,450.00". HelloPera computes the ledger
-- balance as of that date, records the comparison, and, only when the user
-- asks and gives a reason, posts one explicit adjustment entry for the
-- difference. Nothing is fabricated: no income, no silent overwrite of the
-- cached balance. Voiding a reconciliation voids its adjustment through the
-- normal audited void path.
--
-- Also: the export gains account_reconciliations and the transactions'
-- refund_of_transaction_id (refund links were lost on export).
--
-- Rollback: drop function public.void_reconciliation(uuid,uuid,text),
-- public.reconcile_account(uuid,uuid,uuid,date,numeric,boolean,text),
-- public.derive_account_balance_as_of(uuid,date); drop table
-- public.account_reconciliations; re-run export_financial_snapshot from
-- 20261103001200.

create table public.account_reconciliations (
  id                         uuid primary key default gen_random_uuid(),
  user_id                    uuid not null references auth.users (id) on delete cascade,
  account_id                 uuid not null references public.accounts (id) on delete cascade,
  request_id                 uuid not null,
  statement_date             date not null,
  statement_balance          numeric(18, 2) not null
    check (statement_balance between -9999999999999999.99 and 9999999999999999.99),
  ledger_balance             numeric(18, 2) not null,
  difference                 numeric(18, 2) not null,
  status                     text not null check (status in ('matched', 'adjusted', 'unreconciled')),
  adjustment_transaction_id  uuid references public.transactions (id) on delete set null,
  note                       text check (note is null or char_length(note) <= 500),
  voided_at                  timestamptz,
  void_reason                text check (void_reason is null or char_length(void_reason) <= 500),
  created_at                 timestamptz not null default now(),
  unique (user_id, request_id)
);

comment on table public.account_reconciliations is
  'HP-046. One row per statement comparison. ledger_balance is derived as of statement_date; difference = statement - ledger. Writes only through reconcile_account / void_reconciliation.';

create index account_reconciliations_account_idx
  on public.account_reconciliations (account_id, statement_date desc);
create index account_reconciliations_user_idx on public.account_reconciliations (user_id);
create index account_reconciliations_adjustment_idx
  on public.account_reconciliations (adjustment_transaction_id);

alter table public.account_reconciliations enable row level security;
create policy account_reconciliations_select_own on public.account_reconciliations
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.account_reconciliations from anon, authenticated;
revoke all on public.account_reconciliations from anon;

create trigger reject_writes_during_deletion before insert or update on public.account_reconciliations
  for each row execute function public.reject_writes_during_deletion();
create trigger reject_writes_while_frozen before insert or update on public.account_reconciliations
  for each statement execute function public.reject_writes_while_frozen();

-- The section 34 matrix of derive_account_balance, limited to entries dated on
-- or before p_as_of. With a far-future date it equals derive_account_balance;
-- the DB suite checks that, so the two cannot drift apart unnoticed.
create or replace function public.derive_account_balance_as_of(p_account_id uuid, p_as_of date)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nature  text;
  v_balance numeric(18, 2);
begin
  select nature into v_nature from public.accounts where id = p_account_id;
  if v_nature is null then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;

  select coalesce(sum(
    case
      when t.source_account_id = p_account_id then
        case t.type
          when 'expense'    then case when v_nature = 'asset' then -t.amount else  t.amount end
          when 'transfer'   then case when v_nature = 'asset' then -t.amount else  t.amount end
          when 'adjustment' then case when t.direction = 'decrease' then -t.amount else t.amount end
          else 0
        end
      when t.destination_account_id = p_account_id then
        case t.type
          when 'income'          then case when v_nature = 'asset' then t.amount else 0 end
          when 'refund'          then case when v_nature = 'asset' then t.amount else -t.amount end
          when 'transfer'        then case when v_nature = 'asset' then t.amount else -t.amount end
          when 'opening_balance' then case when t.direction = 'decrease' then -t.amount else t.amount end
          else 0
        end
      else 0
    end
  ), 0)
  into v_balance
  from public.transactions t
  where t.status = 'confirmed'
    and t.transaction_date <= p_as_of
    and (t.source_account_id = p_account_id or t.destination_account_id = p_account_id);

  return v_balance;
end;
$$;
revoke all on function public.derive_account_balance_as_of(uuid, date) from public, anon, authenticated;

create or replace function public.reconcile_account(
  p_user_id           uuid,
  p_request_id        uuid,
  p_account_id        uuid,
  p_statement_date    date,
  p_statement_balance numeric,
  p_adjust            boolean default false,
  p_note              text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing   public.account_reconciliations;
  v_currency   text;
  v_ledger     numeric(18, 2);
  v_diff       numeric(18, 2);
  v_note       text := nullif(btrim(coalesce(p_note, '')), '');
  v_status     text;
  v_adjustment uuid;
  v_id         uuid;
begin
  if p_request_id is null or p_statement_date is null or p_statement_balance is null then
    raise exception 'RECONCILIATION_INVALID' using errcode = 'P0001';
  end if;
  if p_statement_date > current_date + 1 then
    raise exception 'RECONCILIATION_FUTURE_DATE' using errcode = 'P0001';
  end if;

  -- Replay: the same request returns the same result, a different payload
  -- under the same request id is refused.
  select * into v_existing from public.account_reconciliations
  where user_id = p_user_id and request_id = p_request_id;
  if found then
    if v_existing.account_id <> p_account_id
       or v_existing.statement_date <> p_statement_date
       or v_existing.statement_balance <> p_statement_balance::numeric(18, 2) then
      raise exception 'REQUEST_ALREADY_USED' using errcode = 'P0001';
    end if;
    return jsonb_build_object('id', v_existing.id, 'status', v_existing.status,
      'ledger_balance', v_existing.ledger_balance::text, 'difference', v_existing.difference::text,
      'adjustment_transaction_id', v_existing.adjustment_transaction_id, 'replayed', true);
  end if;

  select currency_code into v_currency from public.accounts where id = p_account_id and user_id = p_user_id;
  if v_currency is null then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  -- Ownership, archive and currency in one place, as for every ledger write.
  perform public.assert_account_access(p_user_id, p_account_id, v_currency);
  perform 1 from public.accounts where id = p_account_id for update;

  v_ledger := public.derive_account_balance_as_of(p_account_id, p_statement_date);
  v_diff := p_statement_balance::numeric(18, 2) - v_ledger;

  if v_diff = 0 then
    v_status := 'matched';
  elsif p_adjust then
    if v_note is null then
      raise exception 'RECONCILIATION_REASON_REQUIRED' using errcode = 'P0001';
    end if;
    v_adjustment := public.create_transaction(
      p_user_id, 'adjustment', abs(v_diff), v_currency, p_statement_date,
      p_account_id, null, null,
      case when v_diff > 0 then 'increase' else 'decrease' end,
      null, 'Statement reconciliation', v_note, null
    );
    v_status := 'adjusted';
  else
    v_status := 'unreconciled';
  end if;

  insert into public.account_reconciliations
    (user_id, account_id, request_id, statement_date, statement_balance, ledger_balance,
     difference, status, adjustment_transaction_id, note)
  values
    (p_user_id, p_account_id, p_request_id, p_statement_date, p_statement_balance,
     v_ledger, v_diff, v_status, v_adjustment, v_note)
  returning id into v_id;

  insert into public.audit_logs
    (actor_user_id, target_user_id, entity_type, entity_id, event_type, after_data)
  values
    (p_user_id, p_user_id, 'account_reconciliation', v_id, 'account_reconciled',
     jsonb_build_object('account_id', p_account_id, 'statement_date', p_statement_date,
       'status', v_status, 'difference', v_diff::text,
       'adjustment_transaction_id', v_adjustment));

  return jsonb_build_object('id', v_id, 'status', v_status, 'ledger_balance', v_ledger::text,
    'difference', v_diff::text, 'adjustment_transaction_id', v_adjustment, 'replayed', false);
end;
$$;
revoke all on function public.reconcile_account(uuid, uuid, uuid, date, numeric, boolean, text)
  from public, anon, authenticated;

create or replace function public.void_reconciliation(p_user_id uuid, p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.account_reconciliations;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_reason is null then
    raise exception 'RECONCILIATION_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_row from public.account_reconciliations
  where id = p_id and user_id = p_user_id
  for update;
  if not found then
    raise exception 'RECONCILIATION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_row.voided_at is not null then
    raise exception 'RECONCILIATION_ALREADY_VOIDED' using errcode = 'P0001';
  end if;
  if v_row.adjustment_transaction_id is not null then
    perform public.void_transaction(p_user_id, v_row.adjustment_transaction_id,
      'Reconciliation undone: ' || v_reason);
  end if;
  update public.account_reconciliations
  set voided_at = now(), void_reason = v_reason
  where id = p_id;
  insert into public.audit_logs
    (actor_user_id, target_user_id, entity_type, entity_id, event_type, after_data)
  values
    (p_user_id, p_user_id, 'account_reconciliation', p_id, 'account_reconciliation_voided',
     jsonb_build_object('reason', v_reason, 'adjustment_transaction_id', v_row.adjustment_transaction_id));
end;
$$;
revoke all on function public.void_reconciliation(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.derive_account_balance_as_of(uuid, date) to service_role;
grant execute on function public.reconcile_account(uuid, uuid, uuid, date, numeric, boolean, text) to service_role;
grant execute on function public.void_reconciliation(uuid, uuid, text) to service_role;
grant select on public.account_reconciliations to authenticated;
grant all on public.account_reconciliations to service_role;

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
  'account_reconciliations', (select coalesce(jsonb_agg(r order by r.id),'[]'::jsonb) from (select id, account_id, statement_date, statement_balance::text as statement_balance, ledger_balance::text as ledger_balance, difference::text as difference, status, adjustment_transaction_id, note, voided_at, void_reason, created_at from public.account_reconciliations) r)
) where auth.uid() is not null;
$$;
revoke all on function public.export_financial_snapshot() from public,anon;
grant execute on function public.export_financial_snapshot() to authenticated;
