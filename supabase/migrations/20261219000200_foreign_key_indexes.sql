-- HP-042: index the foreign keys that a ledger check or a cascade scans.
--
-- The Supabase advisor lists 30 foreign keys with no covering index. Without
-- one, PostgreSQL scans the whole child table on every delete or update of a
-- parent row, and on every lookup by that column. Indexed here, because the
-- path is in the product today:
--   * refund_of_transaction_id: the refund guard sums earlier refunds of the
--     original entry on every refund.
--   * expected_events.actual_transaction_id: update_transaction and void
--     refuse entries that fulfilled a forecast event (HP-034).
--   * category_id (5 tables, ON DELETE SET NULL): deleting a category
--     rewrites every row that used it.
--   * account_id on expected_events / recurring_rules, loan_details
--     .recurring_rule_id: account and loan deletion.
--   * user_id on child tables that cascade from auth.users: account deletion
--     (delete_account) otherwise scans each table in full.
--   * audit_logs.actor_user_id: audit rows are the largest table and are
--     erased per user on deletion.
--   * the OCR chain: ocr_results.ocr_job_id, extraction_results.ocr_result_id.
--
-- Deliberately not indexed (admin/billing tables with a handful of rows and
-- no user-facing path): admin_support_notes.admin_user_id,
-- entitlement_overrides.created_by, feature_flags.updated_by,
-- usage_adjustments.created_by, subscriptions.plan_id,
-- billing_history.subscription_id, subscription_events.subscription_id,
-- payment_requests.transaction_id. Revisit if billing is enabled (HP-022).
--
-- No index is dropped. The advisor's unused-index list reflects a staging
-- database with no workload; production statistics must cover a full month
-- of scheduler runs before any index is removed (DECISION-LOG D-006).
--
-- The runner wraps each file in a transaction, so CONCURRENTLY is not
-- available. Every table here is small at this stage; each CREATE INDEX holds
-- a brief write lock. Rollback: drop the indexes listed below.

create index if not exists transactions_refund_of_idx
  on public.transactions (refund_of_transaction_id);
create index if not exists transactions_category_idx
  on public.transactions (category_id);
create index if not exists expected_events_actual_tx_idx
  on public.expected_events (actual_transaction_id);
create index if not exists expected_events_account_idx
  on public.expected_events (account_id);
create index if not exists expected_events_category_idx
  on public.expected_events (category_id);
create index if not exists bills_category_idx
  on public.bills (category_id);
create index if not exists expected_income_category_idx
  on public.expected_income (category_id);
create index if not exists recurring_rules_account_idx
  on public.recurring_rules (account_id);
create index if not exists recurring_rules_category_idx
  on public.recurring_rules (category_id);
create index if not exists loan_details_recurring_rule_idx
  on public.loan_details (recurring_rule_id);
create index if not exists bill_payments_user_idx
  on public.bill_payments (user_id);
create index if not exists receivable_payments_user_idx
  on public.receivable_payments (user_id);
create index if not exists expected_income_receipts_user_idx
  on public.expected_income_receipts (user_id);
create index if not exists document_links_user_idx
  on public.document_links (user_id);
create index if not exists ocr_results_user_idx
  on public.ocr_results (user_id);
create index if not exists ocr_results_job_idx
  on public.ocr_results (ocr_job_id);
create index if not exists extraction_results_ocr_result_idx
  on public.extraction_results (ocr_result_id);
create index if not exists transaction_tags_user_idx
  on public.transaction_tags (user_id);
create index if not exists ai_messages_user_idx
  on public.ai_messages (user_id);
create index if not exists ai_usage_logs_conversation_idx
  on public.ai_usage_logs (conversation_id);
create index if not exists subscription_events_user_idx
  on public.subscription_events (user_id);
create index if not exists audit_logs_actor_idx
  on public.audit_logs (actor_user_id);
