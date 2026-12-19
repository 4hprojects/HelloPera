-- HP-045: validate refund links in create_transaction.
--
-- create_transaction accepted any uuid as p_refund_of: another user's
-- transaction, an income, a voided entry, a different currency, or refunds
-- adding up to more than the purchase. Analytics attributes a linked refund to
-- the original's category and account, so an unchecked link could distort
-- spending. No form sends a link today; the database is the boundary for every
-- caller (services, drafts, future refund UI).
--
-- The body below is 20260913000500's create_transaction with one added block.
-- create_transaction_idempotent calls this function and needs no change.
-- Rollback: re-run the create_transaction definition from 20260913000500.

create or replace function public.create_transaction(
  p_user_id                uuid,
  p_type                   text,
  p_amount                 numeric,
  p_currency_code          text,
  p_transaction_date       date,
  p_source_account_id      uuid default null,
  p_destination_account_id uuid default null,
  p_category_id            uuid default null,
  p_direction              text default null,
  p_merchant_name          text default null,
  p_description            text default null,
  p_notes                  text default null,
  p_refund_of              uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id       uuid;
  v_original record;
  v_refunded numeric(18, 2);
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'AMOUNT_NOT_POSITIVE' using errcode = 'P0001';
  end if;

  perform public.assert_account_access(p_user_id, p_source_account_id, p_currency_code);
  perform public.assert_account_access(p_user_id, p_destination_account_id, p_currency_code);
  perform public.assert_income_destination(p_type, p_destination_account_id);

  if p_category_id is not null then
    if not exists (
      select 1 from public.categories
      where id = p_category_id and (is_system or user_id = p_user_id)
    ) then
      raise exception 'CATEGORY_NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;

  -- HP-045: a refund names an original only if it is this user's confirmed
  -- expense in the same currency, and the refunds of it never exceed it. The
  -- original is locked so two concurrent refunds cannot both pass the check.
  if p_refund_of is not null then
    if p_type <> 'refund' then
      raise exception 'REFUND_LINK_REQUIRES_REFUND' using errcode = 'P0001';
    end if;
    select amount, currency_code, type, status into v_original
    from public.transactions
    where id = p_refund_of and user_id = p_user_id
    for update;
    if not found then
      raise exception 'REFUND_ORIGINAL_NOT_FOUND' using errcode = 'P0002';
    end if;
    if v_original.type <> 'expense' or v_original.status <> 'confirmed' then
      raise exception 'REFUND_ORIGINAL_NOT_REFUNDABLE' using errcode = 'P0001';
    end if;
    if v_original.currency_code <> p_currency_code then
      raise exception 'REFUND_CURRENCY_MISMATCH' using errcode = 'P0001';
    end if;
    select coalesce(sum(amount), 0) into v_refunded
    from public.transactions
    where refund_of_transaction_id = p_refund_of and status = 'confirmed';
    if v_refunded + p_amount > v_original.amount then
      raise exception 'REFUND_EXCEEDS_ORIGINAL' using errcode = 'P0001';
    end if;
  end if;

  perform 1 from public.accounts
  where id in (p_source_account_id, p_destination_account_id)
  order by id
  for update;

  insert into public.transactions (
    user_id, type, direction, amount, currency_code, transaction_date,
    source_account_id, destination_account_id, category_id,
    merchant_name, description, notes, refund_of_transaction_id, status
  ) values (
    p_user_id, p_type, p_direction, p_amount, p_currency_code, p_transaction_date,
    p_source_account_id, p_destination_account_id, p_category_id,
    nullif(btrim(coalesce(p_merchant_name, '')), ''),
    nullif(btrim(coalesce(p_description, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    p_refund_of, 'confirmed'
  )
  returning id into v_id;

  if p_source_account_id is not null then
    perform public.recalculate_account_balance(p_source_account_id);
  end if;
  if p_destination_account_id is not null then
    perform public.recalculate_account_balance(p_destination_account_id);
  end if;

  insert into public.audit_logs
    (actor_user_id, target_user_id, entity_type, entity_id, event_type, after_data)
  values
    (p_user_id, p_user_id, 'transaction', v_id, 'transaction_created',
     jsonb_build_object('type', p_type, 'amount', p_amount, 'currency', p_currency_code));

  return v_id;
end;
$$;

revoke all on function public.create_transaction from public, anon, authenticated;
