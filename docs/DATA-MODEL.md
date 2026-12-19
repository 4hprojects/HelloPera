# HelloPera — Data Model

Consolidated schema reference. Every table, the phase that creates it, and the
phases that extend it.

Keep this current in the **same commit** as any schema migration. A schema
spread across ten phase documents drifts; a consolidated one does not.

---

## Conventions

```text
id              uuid, primary key, generated
user_id         uuid, references auth.users(id), on every user-owned table
created_at      timestamptz, default now()
updated_at      timestamptz, maintained by trigger
money           numeric(18,2) — never float or double precision
currency_code   char(3), ISO 4217, default 'PHP'
calendar dates  date, not timestamptz, where time of day is meaningless
```

### Row-Level Security

Every user-owned table carries the same policy shape (master plan §33):

```text
SELECT   where user_id = (select auth.uid())
INSERT   no policy for the browser role
UPDATE   no policy for the browser role
DELETE   no policy for the browser role
```

All mutations go through server actions. Tables marked **operational** below
are not browser-readable at all.

`auth.uid()` is always wrapped in a subselect so it is evaluated once per
query rather than once per row, and every `user_id` column carries an index —
without one, RLS forces a sequential scan. See master plan §33.

---

## Phase 01 — Identity

### `profiles`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | equals `auth.users.id` |
| `email` | text | |
| `first_name` | text | Nullable — the name is optional |
| `last_name` | text | Nullable |
| `full_name` | text | **Generated**, `nullif(trim(first ‖ ' ' ‖ last), '')`. Never written directly. `nullif` so a nameless profile is NULL rather than `''`, which every `?? email` display fallback depends on |
| `avatar_url` | text | |
| `role` | text | `user` \| `admin` |
| `status` | text | `active` \| `suspended` \| `disabled` |
| `timezone` | text | default `Asia/Manila` |
| `default_currency` | char(3) | default `PHP` |
| `created_at` / `updated_at` | timestamptz | |

Created by a trigger on `auth.users`, so email and OAuth signup behave
identically. `role` and `status` have no client-writable path.

`timezone` is the single authority for date boundaries across transactions,
bill due dates, analytics months, forecast dates, usage periods and assistant
date parsing.

### `audit_logs`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `actor_user_id` | uuid | who acted |
| `target_user_id` | uuid | who was affected |
| `entity_type` | text | null for auth events |
| `entity_id` | uuid | null for auth events |
| `event_type` | text | |
| `before_data` | jsonb | null for auth events |
| `after_data` | jsonb | |
| `metadata` | jsonb | never secrets |
| `created_at` | timestamptz | |

Created in Phase 01 with this full shape so Phase 02 needs no `ALTER`.
Append-only: no `UPDATE` or `DELETE` policy for anyone.

Index: `(actor_user_id)`, `(entity_type, entity_id)`.

---

## Phase 02 — Financial Core

### `accounts`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | |
| `name` | text | |
| `type` | text | `cash`, `bank`, `gcash`, `maya`, `paypal`, `credit_card`, `loan`, `investment`, `other` |
| `nature` | text | `asset` \| `liability` |
| `currency_code` | char(3) | |
| `opening_balance` | money | **input-only — never summed** |
| `current_balance` | money | cache; recomputable from transactions |
| `institution_name` | text | |
| `is_active` / `is_archived` | boolean | |
| `created_at` / `updated_at` | timestamptz | |

`opening_balance` records what the user typed. The authoritative opening
amount is the `opening_balance` transaction. Summing both would make every
account wrong by exactly its opening amount.

Defaults: `credit_card` and `loan` → liability; everything else → asset.

Index: `(user_id)`.

### `categories`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid, nullable | null for system categories |
| `name` | text | |
| `type` | text | `income` \| `expense` \| `both` |
| `icon` | text | |
| `is_system` | boolean | |
| `is_active` | boolean | |

Seeded with the system categories in `PHASE-02` §13–14.

Index: `(user_id)`.

### `transactions`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | |
| `type` | text | `income`, `expense`, `transfer`, `refund`, `adjustment`, `opening_balance` |
| `direction` | text | `increase` \| `decrease`; required for `adjustment` |
| `amount` | money | always > 0 — sign lives in the matrix, not the value |
| `currency_code` | char(3) | |
| `transaction_date` | date | user-local intent |
| `source_account_id` | uuid | |
| `destination_account_id` | uuid | |
| `category_id` | uuid | |
| `merchant_name` | text | |
| `description` / `notes` | text | |
| `refund_of_transaction_id` | uuid | traces a refund to its purchase |
| `transfer_group_id` | uuid | optional |
| `status` | text | `confirmed` \| `voided` |
| `is_archived` | boolean | |
| `created_at` / `updated_at` | timestamptz | |

**Balance effects are defined by the matrix in `PHASE-02` §34.** Do not
re-derive them anywhere else.

Constraints:

```text
amount > 0
source_account_id != destination_account_id
direction NOT NULL when type = 'adjustment'
destination_account_id NOT NULL when type in (income, refund, opening_balance)
source_account_id NOT NULL when type in (expense, adjustment)
both accounts NOT NULL when type = 'transfer'
```

Index: `(user_id, transaction_date)`, `(user_id, type)`, `(user_id, category_id)`, `(user_id, source_account_id)`, `(destination_account_id)`, `(status)`.

### `tags` / `transaction_tags`

```text
tags                 id, user_id, name, created_at
transaction_tags     transaction_id, tag_id   (composite PK)
```

---

### Balance read contract

`accounts.current_balance` is a cache of `derive_account_balance(account)`, the
sum over confirmed, non-voided transactions. Every write that changes a balance
calls `recalculate_account_balance`, which locks the account row before deriving
(HP-007). A concurrent insert and void therefore serialise on the account, and
the second derivation sees the first one's commit. Reads of `current_balance`
are as of the last committed write. `check_financial_integrity` reports any
account where the cache and the derivation disagree.

Idempotent writes (`create_transaction_idempotent`, `create_account_idempotent`,
`record_obligation_payment`) replay the first result for the same request id.
They refuse the same id with a different payload or from another user, and they
treat distinct ids as distinct entries.

---

## Phase 03 — Obligations

Shared pattern: an obligation holds a total; link tables hold `amount_applied`
against real transactions. Paid and remaining amounts are **derived**, never
stored.

All link rows are written exclusively by the `allocate_payment` function
(`PHASE-03` §37), which takes `SELECT … FOR UPDATE` on the obligation row.

### `bills`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | |
| `provider_name` | text | |
| `description` | text | |
| `category_id` | uuid | |
| `amount` | money | |
| `currency_code` | char(3) | |
| `due_date` | date | |
| `status` | text | `open` \| `partially_paid` \| `paid` \| `cancelled` |
| `notes` | text | |
| `is_archived` | boolean | |
| `recurring_rule_id` | uuid | added Phase 07 |
| `occurrence_date` | date | added Phase 07; unique with the rule |

`upcoming`, `due_soon`, `due_today` and `overdue` are **derived at read time**
from `due_date` and remaining amount — never stored, so no daily job is needed
to keep labels fresh.

Index: `(user_id, due_date)`, `(user_id, status)`.

### `receivables`

Same shape with `party_name` instead of `provider_name`; status
`pending` \| `partially_paid` \| `paid` \| `cancelled`. `overdue` is derived.

### `expected_income`

| Column | Notes |
|---|---|
| `source_name`, `description`, `category_id` | |
| `amount`, `currency_code`, `expected_date` | |
| `status` | `expected` \| `partially_received` \| `received` \| `cancelled` |
| `recurring_rule_id`, `occurrence_date` | added Phase 07 |

`missed` is derived from `expected_date` and remaining amount.

### Link tables

```text
bill_payments               id, user_id, bill_id, transaction_id, amount_applied, created_at
receivable_payments         id, user_id, receivable_id, transaction_id, amount_applied, created_at
expected_income_receipts    id, user_id, expected_income_id, transaction_id, amount_applied, created_at
```

Invariants enforced inside the allocation function:

```text
sum(amount_applied) per obligation  <= obligation amount
sum(amount_applied) per transaction <= transaction amount
matching currency, same user, transaction confirmed and not voided
```

---

## Phase 04 — Documents

### `documents`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | |
| `document_type` | text | receipt, screenshot, bill, invoice, statement, … |
| `original_filename` | text | metadata only — never a storage key |
| `original_mime_type`, `original_size_bytes` | | |
| `storage_bucket` | text | `hello-pera-documents`, private |
| `display_path`, `thumbnail_path`, `original_path` | text | |
| `display_mime_type`, `display_size_bytes`, `thumbnail_size_bytes` | | |
| `width`, `height`, `page_count` | int | |
| `content_hash` | text | SHA-256 of the original |
| `processing_status` | text | `uploaded` \| `processing` \| `ready` \| `failed` |
| `retention_status` | text | `original_retained` \| `original_temporary` \| `original_deleted` \| `optimized_only` |
| `is_archived` | boolean | |

Object paths begin with the owner's uuid:
`<user_uuid>/<year>/<month>/<document_uuid>/display.webp`

`retention_status` governs whether OCR can be retried — see Phase 05.

**Access.** Files are never public. `/api/documents/<id>/<rendition>` checks the
session, then redirects to a signed URL that lives 120 seconds
(`SIGNED_URL_TTL_SECONDS` in `services/storage.service.ts`). A URL is minted only
when the document's `user_id` is the caller. Role plays no part, so an admin gets
the same 404 as anyone else. Every response is `private, no-store`. Uploads are
staged under `incoming/<user_uuid>/<uuid>` and moved into place on finalise.

**Quota and deletion.** `user_storage_bytes(user)` sums `storage.objects` sizes
under both prefixes, and uploads stop at 1 GB. Deleting a document removes its
folder's files, then the row. `document_links`, `ocr_jobs`, `ocr_results` and
`extraction_results` cascade with it.

Index: `(user_id)`, `(user_id, content_hash)`, `(created_at)`, `(processing_status)`.

---

## Phase 05 — OCR and Extraction

```text
ocr_jobs            id, user_id, document_id, provider, status, attempt_count,
                    started_at, completed_at, failed_at, error_code,
                    error_message_safe, created_at, updated_at

ocr_results         id, user_id, document_id, ocr_job_id, provider, raw_text,
                    overall_confidence, provider_metadata jsonb, created_at

extraction_results  id, user_id, document_id, ocr_result_id, document_type,
                    status, structured_data jsonb, field_confidence jsonb,
                    validation_errors jsonb, created_at, updated_at

document_links      id, user_id, document_id, entity_type, entity_id, created_at
```

`ocr_jobs.status`: `queued` \| `processing` \| `completed` \| `failed` \| `cancelled`
`extraction_results.status`: `pending_review` \| `confirmed` \| `discarded` \| `failed`

`document_links.entity_type`: `transaction` \| `bill` \| `receivable` \| `expected_income`.
Many-to-many by design — one document may evidence several records, and one
record may have several documents.

Status transitions are service-owned. A client able to set
`extraction_results.status = confirmed` would bypass the review step that keeps
OCR output away from balances.

### `usage_records` — created here, enforced in Phase 09

```text
id, user_id, feature_key, period_start, period_end, quantity, updated_at

unique (user_id, feature_key, period_start)
```

`feature_key`: `ocr_jobs`, `ai_queries`, `document_uploads`, `exports`.

Created in Phase 05 with its final shape so Phase 09 adds enforcement without
a migration or a backfill. Counting rule: `PHASE-09` §17.

### Optional

```text
duplicate_candidates     id, user_id, document_id, candidate_entity_type,
                         candidate_entity_id, score, reasons jsonb, status
extraction_corrections   id, user_id, extraction_result_id, field_name,
                         original_value, corrected_value, created_at
```

Both may be deferred. `extraction_corrections` holds user financial data —
apply the same retention rules as documents.

---

## Phase 07 — Recurring and Forecasting

### `recurring_rules`

```text
id, user_id, rule_type, name, description, amount, currency_code,
frequency, interval_count, day_of_month, day_of_week,
start_date, end_date, next_occurrence_date,
account_id, category_id, provider_name, source_name,
is_active, is_paused, created_at, updated_at
```

`rule_type`: `income` \| `expense` \| `bill` \| `expected_income`
`frequency`: `weekly` \| `biweekly` \| `monthly` \| `quarterly` \| `yearly`

Month-end rule: a `day_of_month` beyond the month's length uses the last valid
day (31st → Feb 28/29).

### `expected_events`

```text
id, user_id, recurring_rule_id, event_type, name, amount, currency_code,
scheduled_date, status, account_id, category_id, include_in_forecast,
detached_from_rule, source_entity_type, source_entity_id,
actual_transaction_id, created_at, updated_at

unique (recurring_rule_id, scheduled_date) where recurring_rule_id is not null
```

`status`: `scheduled` \| `fulfilled` \| `skipped` \| `cancelled`

The uniqueness constraint is what makes generation idempotent. Recurring
`bill` and `expected_income` rules create native records in those tables
instead, keyed by `(recurring_rule_id, occurrence_date)`.

`detached_from_rule` protects a user's manual edit from being overwritten by
the next regeneration.

`source_entity_type` is `bill` \| `expected_income` \| `transaction`, naming
the table a materialised event lives in. A row is `fulfilled` if and only if
`actual_transaction_id` is set — enforced as a cross-field check, so the two
cannot disagree.

There is no `overdue` status: like Phase 03's obligations, lateness is derived
at read time. Storing it would need a daily job whose only purpose is
refreshing a label, and between runs the label would be wrong exactly when it
matters.

### `job_runs` — operational

```text
id, job_type, status, started_at, completed_at, duration_ms,
error_code, metadata jsonb
```

`status`: `running` \| `succeeded` \| `failed` \| `partial`

Job types: `recurring_generation` (P07), `notification_generation`,
`notification_delivery` (P08), `billing_reconciliation` (P11),
`storage_cleanup` (P13), `document_retention` (P14).

Not user-owned and not browser-readable. Each job takes
`pg_try_advisory_lock(hashtext(job_type))` so concurrent runs cannot overlap.

### Generation functions — Phase 07

```text
occurrence_at(frequency, interval_count, start_date,
              day_of_month, day_of_week, step) -> date
generate_occurrence(rule_id, occurrence_date)  -> uuid | null
advance_rule_cursor(rule_id, next)             -> void
run_recurring_generation(horizon_days = 90,
                         user_id = null)       -> jsonb
```

All `security definer`, `search_path = ''`, revoked from `anon` and
`authenticated` — reachable only through a server action using the secret key.

`occurrence_at` duplicates `lib/recurring/schedule.ts` because the scheduler
runs inside Postgres (P07 §2). `lib/recurring/sql-parity.test.ts` holds the two
implementations to the same answers.

`run_recurring_generation` takes the advisory lock, does the work and releases
it **within one call**, rather than across the separate `begin_job` /
`finish_job` round trips — a session-level lock taken and released on two
different pooled connections would leak. It resolves "today" per user from
`profiles.timezone`, never from the scheduler's own UTC clock.

Scheduled hourly via `pg_cron` (`recurring_generation`). The schedule is
created inside an exception-guarded block: where `pg_cron` is unavailable the
migration still applies, and the application's on-load safety check (P07 §19)
keeps generation correct — cron affects timeliness, not correctness.

---

## Phase 08 — Notifications

```text
notifications              id, user_id, type, title, message, entity_type,
                           entity_id, scheduled_for, channel, dedupe_key,
                           delivery_status, delivered_at, read_at,
                           expires_at, metadata jsonb, created_at

                           unique (user_id, dedupe_key)

notification_preferences   id, user_id, one boolean per notification type,
                           push_enabled, in_app_enabled,
                           quiet_hours_enabled, quiet_hours_start,
                           quiet_hours_end, timezone

push_subscriptions         id, user_id, endpoint, p256dh, auth, user_agent,
                           is_active, failure_count,
                           last_success_at, last_failure_at

                           unique (endpoint)
```

`dedupe_key` shapes are specified in `PHASE-08` §17. Date-anchored reminders
key on the date; overdue reminders key on the **escalation step**, so they
neither fire hourly nor only once.

`push_subscriptions` holds delivery credentials — service-write-only, and not
client-**readable** either, not even a user's own rows: `p256dh` and `auth` are
the device's encryption keys, and with the VAPID private key they are enough to
push to that device. The device list on `/settings/notifications` is assembled
server-side from the harmless columns. The unique `endpoint` is the device
identity, so a browser re-subscribing updates rather than duplicating.

`failure_count` implements §60: a 404 or 410 from the push service disables the
subscription immediately (it is permanently gone), while transient failures
count to three.

Unread is `read_at IS NULL`.

`notifications.title`/`message` are **not** the in-app copy. In-app rows render
from `metadata` at read time via `lib/notifications/copy.ts`, so a wording fix
reaches reminders already queued; these two columns record what was actually
**sent over push**, which is a different question.

### Generation functions — Phase 08

```text
ensure_notification_preferences(user_id)     -> void
run_notification_generation(user_id = null)  -> jsonb
run_notification_cleanup()                   -> jsonb
```

All `security definer`, `search_path = ''`, revoked from `public`. They read
financial tables and write only `notifications` — a notification never changes
financial state (§4).

Scheduled via `pg_cron`: generation hourly at :05, cleanup daily at 03:30, both
inside the same exception guard Phase 07 uses. Push **delivery** cannot live in
Postgres — it needs the VAPID keys and an HTTPS request per subscription — so
it runs behind `POST /api/scheduler`, authenticated with `SCHEDULER_SECRET`.

The due-soon windows, escalation ladder and dedupe-key shapes exist in both SQL
and `lib/notifications/rules.ts`; `lib/notifications/sql-parity.test.ts` holds
them to the same values.

---

## Phase 09 — Monetization

```text
plans                id, code, name, description, is_active, is_public,
                     billing_interval, price_amount, currency_code

plan_entitlements    id, plan_id, entitlement_key, value_json

subscriptions        id, user_id, plan_id, status, provider,
                     provider_customer_id, provider_subscription_id,
                     current_period_start, current_period_end,
                     cancel_at_period_end, trial_end, grace_period_end

subscription_events  id, user_id, subscription_id, provider,
                     provider_event_id, event_type, payload jsonb,
                     processing_status, processed_at, created_at

                     unique (provider, provider_event_id)

feature_flags        id, key, enabled, config jsonb, updated_at, updated_by
```

`plans.code`: `free` \| `premium` — stable logic keys, never display names.

`subscriptions.status`: `active`, `trialing`, `past_due`, `grace`, `cancelled`,
`expired`, `inactive`. **Free users have no row** — absence resolves to Free,
which also means a failure in entitlement resolution fails closed.

Entitlement keys: `ocr_monthly_limit`, `ai_monthly_limit`, `advanced_analytics`,
`forecast_horizon_days`, `export_enabled`, `ads_shown`,
`document_retention_days`, `max_documents`, `max_accounts`, `premium_support`.

`ads_shown` is the per-user entitlement; `ads_enabled_global` is a feature
flag. An ad renders only when both permit it.

The unique key on `subscription_events` is what makes webhook replay safe.

`usage_records` was specified in the Phase 05 section but never created by that
phase; the Phase 09 migration creates it, closing Phase 05's own criterion.

### Functions — Phase 09

```text
increment_usage(user_id, feature_key, period_start, period_end, quantity = 1)
  -> integer   the quantity AFTER incrementing
```

`security definer`, `search_path = ''`, revoked from `public`, granted to
`service_role`. Insert-or-add in one statement, so §31's race — 29/30, two OCR
jobs start, both read 29, both proceed — cannot occur. Returning the new total
lets the caller compare against the limit without a second read that could see
a third writer's value.

### Write access, specifically

`subscriptions` and `usage_records` carry a SELECT-own policy and **no write
policy of any kind**. This is the phase where a client write would be most
directly profitable: an INSERT into `subscriptions` is free Premium, and an
UPDATE of `usage_records.quantity` is an unlimited quota.

`plans` and `plan_entitlements` are SELECT-able by any authenticated user so
the UI can render tiers; they are written by migration only (§45 keeps
entitlement editing out of the UI, because one edit changes every user on a
plan at once).

`feature_flags` and `subscription_events` have no browser access at all — the
first is read server-side, and the second holds raw provider payloads.

---

## Phase 10 — Content

### `articles` — only if database-backed

```text
id, slug, title, excerpt, content, status, author_id, category,
featured_image, published_at, updated_at, seo_title, seo_description,
canonical_url, created_at
```

`status`: `draft` \| `published` \| `archived`. Only `published` appears in
public queries or the sitemap.

MDX files in the repository are a valid alternative and simpler to start with.

---

## Phase 11 — Billing

```text
billing_customers   id, user_id, provider, provider_customer_id,
                    created_at, updated_at

billing_history     id, user_id, subscription_id, provider,
                    provider_invoice_id, provider_payment_id,
                    amount, currency_code, status,
                    billing_period_start, billing_period_end,
                    receipt_url, created_at
```

Safe metadata only. HelloPera never stores card numbers, CVV or bank
credentials — the provider's hosted checkout and portal handle those. That is
enforced by the absence of any column they could go in, and a schema query in
the Phase 11 verification asserts none appears later.

Both tables: RLS enabled and forced, SELECT-own-row, and **no write policy of
any kind** (criterion 22). Only the webhook handler writes them, using the
service-role key after a verified signature. `billing_customers` has no grant
to `authenticated` at all — the mapping from a provider's customer id to a user
is server-side plumbing that no browser needs.

Two unique indexes carry the idempotency guarantees: `(provider,
provider_customer_id)` is the lookup a webhook performs, and `(provider,
provider_invoice_id)` — partial, since a payment may arrive without an invoice
id — is what stops a replayed webhook writing a second charge.

---

## Phase 12 — AI Assistant

```text
ai_conversations   id, user_id, title, is_archived, created_at, updated_at

ai_messages        id, conversation_id, user_id, role, content, intent,
                   query_metadata jsonb, created_at

ai_usage_logs      id, user_id, conversation_id, intent, provider, model,
                   call_type, input_units, output_units, duration_ms,
                   status, error_code, created_at
```

Store the question, the answer and safe intent metadata — not whole query
result payloads, raw OCR text or account numbers. `query_metadata` holds the
intent and the resolved range: enough to explain why an answer said what it
said, without a second copy of the user's finances in a jsonb column no
retention policy covers.

All three: RLS enabled and forced, SELECT-own, writes only through server
actions. For `ai_messages` that rule carries extra weight — a client able to
insert an `assistant` row could forge the system's own words into history,
indistinguishable afterwards from something HelloPera actually said.
`ai_usage_logs` has no grant to `authenticated` at all: cost analysis is
operational, and it names the provider and model in use.

`ai_usage_logs` tracks provider calls for cost analysis; `usage_records` tracks
the user's quota. One question is one quota unit even when it makes two
provider calls — `call_type` is what tells the two calls apart, and the gap
between the counts is what cost-per-question is made of.

`input_units` / `output_units` rather than tokens: a future provider may not
bill in tokens, and the domain does not take on one provider's vocabulary.

---

## Phase 13 — Admin Operations

```text
admin_support_notes    id, user_id, admin_user_id, note, created_at

entitlement_overrides  id, user_id, entitlement_key, value_json, reason,
                       starts_at, ends_at, created_by, created_at

usage_adjustments      id, user_id, feature_key, quantity_delta, reason,
                       created_by, created_at
```

All three exist to avoid falsifying primary records. Promotional Premium is an
`entitlement_overrides` row, not a fake subscription; a usage credit is a
`usage_adjustments` row, not an edit to history.

None of them has a browser policy at all — RLS enabled and forced, everything
revoked, no policy written. That is stricter than the SELECT-own shape every
user-owned table uses, and it is the right one: none of these rows belongs to
the user it is about. A support note is written by an admin, and letting its
subject read it changes what admins are willing to write down.

`entitlement_overrides` deliberately shares the `{entitlement_key, value_json}`
shape of `plan_entitlements`, because `resolveEntitlements()` reduces rows of
that shape into a map where a later row wins. An override in effect is appended
after the plan's rows, so there is one resolver rather than two answers that
could drift.

Operational tables: no browser access; admin reads through server actions.

---

## Server-only tables (HP-041, 19 December 2026)

These tables have RLS enabled and **no policy on purpose**. With no policy, PostgreSQL returns no rows to `anon` and `authenticated` and refuses their writes. Only the service-role client (`createAdminClient`, which bypasses RLS) and SECURITY DEFINER functions reach them. The Supabase advisor reports each one as `rls_enabled_no_policy` (INFO). That finding is expected. **Do not add a permissive policy to silence it.**

| Table | Purpose | Reached by | Browser access |
| --- | --- | --- | --- |
| `admin_support_notes` | Staff notes on a user | `services/admin.service.ts` | none |
| `ai_usage_logs` | Per-request AI token/cost log | `ai-assistant.service`, `admin.service` | none |
| `billing_customers` | Provider customer ids | `billing-webhook.service` | none |
| `deletion_challenges` | One-time Google re-auth tokens for account deletion (hashed) | `app/actions/account.ts`, `app/auth/callback/route.ts` | none |
| `entitlement_overrides` | Staff-granted plan overrides | `plan.service`, `admin.service` | none |
| `feature_flags` | Kill switches and provider gates | `plan.service`, `system-health.service`, `/api/health/ready`, admin services | none |
| `financial_write_requests` | Idempotency keys for ledger writes | SECURITY DEFINER RPCs only | none |
| `job_runs` | Scheduler run log | `begin_job`/`finish_job`, `admin.service` | none |
| `payment_requests` | Billing provider requests (no provider enabled) | SECURITY DEFINER / future billing adapter | none |
| `push_subscriptions` | Web push endpoints and keys | `push.service`, `push-delivery.service` | none |
| `rate_limits` | Rate-limit counters | `check_rate_limit` RPC | none |
| `schema_migrations` | Migration runner ledger | `scripts/db.mjs` (direct DB connection) | none |
| `subscription_events` | Billing webhook event log | `billing-webhook.service`, `admin-monetization.service` | none |
| `usage_adjustments` | Staff usage corrections | SECURITY DEFINER RPCs | none |

`scripts/test-database.mjs` pins this list. A new public table with RLS and no policy fails the suite until it is added here, so every deny-by-default table is a recorded decision. Production also reports `hellopera.schema_migrations` (a runner ledger outside the exposed schema), which is server-only too.

## Statement reconciliation (HP-046, 19 December 2026)

`account_reconciliations` holds one row per comparison of an account with a statement. Writes go only through two SECURITY DEFINER RPCs called with the service role. Owners can read their own rows (RLS `select own`). The table carries the deletion guard and the ledger-freeze trigger, and it is part of the export.

| Column | Meaning |
| --- | --- |
| `statement_date`, `statement_balance` | What the bank, e-wallet or card statement says. For a liability, the amount owed. |
| `ledger_balance` | `derive_account_balance_as_of(account, statement_date)`: confirmed entries dated on or before the statement date |
| `difference` | `statement_balance - ledger_balance` |
| `status` | `matched` (difference 0), `unreconciled` (recorded, nothing changed) or `adjusted` (one adjustment entry posted) |
| `adjustment_transaction_id` | The single `adjustment` transaction (direction increase/decrease, never income or expense) |
| `request_id` | Unique per user. A replay returns the first result; a different payload under the same id is refused. |
| `voided_at`, `void_reason` | An undo. `void_reconciliation` voids the adjustment through `void_transaction`. |

- `reconcile_account(user, request_id, account, statement_date, statement_balance, adjust, note)` checks ownership, archive state and currency through `assert_account_access`, and locks the account row. An adjustment requires a reason. The function audits `account_reconciled`.
- `void_reconciliation(user, id, reason)` requires a reason and audits `account_reconciliation_voided`.
- An opening balance is dated the day the account was created, so a statement from an earlier date compares against the entries that existed then.
- The DB suite checks that `derive_account_balance_as_of(…, '9999-12-31')` equals `derive_account_balance`, so the two copies of the balance matrix cannot drift.

## Budgets (HP-048)

`budgets` holds one planned monthly amount per category and currency, effective from `effective_month` (always the 1st) until a later row for the same category replaces it. A null `amount` stops the budget from that month. Nothing stores the actual spend: the app recomputes it from `read_analytics_snapshot` with the analytics rules. It counts confirmed expenses net of refunds, with each refund attributed to the original purchase's category. Transfers (loan principal included), adjustments and opening balances are excluded. Unspent money never rolls over (D-010).

Writes go only through `set_budget(user, category, currency, month, amount)`, which is service-role only. It accepts only active categories that are system or the caller's own, of type `expense` or `both`, with an amount above zero to two decimals. RLS allows the owner to read their own rows. Deletion and freeze triggers apply. The `budgets_enabled` flag hides the page and menu entry.

## Savings goals (HP-049)

`savings_goals` sets a target, and optionally a date, for money kept in one asset account. `goal_allocations` is an append-only list of earmarks against it. A negative amount is a release. Progress is the sum of a goal's allocations. Allocating posts no transaction and moves no money, so balances, net worth and cash flow never change. That is how goals avoid double counting.

`allocate_to_goal` locks the account row. It refuses an allocation larger than the account balance minus everything already earmarked there for active goals (`GOAL_EXCEEDS_AVAILABLE`), and any release larger than the goal holds (`GOAL_WITHDRAW_EXCEEDS_SAVED`). Spending can later push the balance below the earmarks. The ledger allows it, and the Goals page shows the account as short. Archiving a goal releases its earmarks. Every write is a service-role RPC with a request id. RLS allows the owner to read their own rows. Deletion and freeze triggers apply. The export includes `budgets`, `savings_goals` and `goal_allocations`. The `savings_goals_enabled` flag hides the page.

## Creation Order

```text
Phase 01   profiles, audit_logs
Phase 02   accounts, categories, transactions, tags, transaction_tags
Phase 03   bills, bill_payments, receivables, receivable_payments,
           expected_income, expected_income_receipts
Phase 04   documents
Phase 05   ocr_jobs, ocr_results, extraction_results, document_links,
           usage_records
Phase 07   recurring_rules, expected_events, job_runs
           (+ recurring columns on bills and expected_income)
Phase 08   notifications, notification_preferences, push_subscriptions
Phase 09   plans, plan_entitlements, subscriptions, subscription_events,
           feature_flags
Phase 10   articles (optional)
Phase 11   billing_customers, billing_history
Phase 12   ai_conversations, ai_messages, ai_usage_logs
Phase 13   admin_support_notes, entitlement_overrides, usage_adjustments
```

Create tables as their phase begins — not all on day one.

---

## Deletion Cascade

Account deletion must reach every user-owned table. Extend this list in the
same commit as any new table, rather than reconstructing it from twelve phase
documents at the end.

```text
ai_messages → ai_conversations → ai_usage_logs
notifications → notification_preferences → push_subscriptions
document_links → extraction_results → ocr_results → ocr_jobs
expected_income_receipts → receivable_payments → bill_payments
expected_events → recurring_rules
expected_income → receivables → bills
transaction_tags → tags → transactions
documents (+ every storage object under <user_uuid>/)
accounts → categories (user-created only)
usage_records → subscriptions → billing_history → billing_customers
admin_support_notes → entitlement_overrides → usage_adjustments
profiles → auth.users
```

The three Phase 13 tables cascade on `user_id`, so deleting an account removes
the notes, overrides and adjustments written *about* that person. They also
carry an admin's id (`admin_user_id`, `created_by`), and that reference is
`on delete set null` instead: deleting a departed operator's account must not
erase the support history of everyone they helped.

Retention exceptions — billing records held for accounting or legal reasons,
minimal audit records — are documented in `PHASE-14` §71–77 and must be
reflected in the privacy policy.

## Launch integrity additions (23 September 2026)

- `payment_requests`: primary key `(user_id, request_id)`, normalized request payload,
  resulting transaction/allocation IDs. Service-only, cascades with the auth user.
  `record_obligation_payment` serializes a user's submissions and atomically creates
  a transaction, allocates payment, and records the idempotent response.
- `fulfill_expected_event`: server-only RPC, owner/status/currency/direction validation
  with transaction-before-event locks. Voiding a transaction reopens its expectations.
- `account_deletions`: one durable `files`/`auth` stage per user. Own-read RLS;
  service-only writes. Mutation triggers freeze user tables and document storage
  inserts/updates during deletion; deletion/cascade operations remain possible.
- `deletion_challenges`: hashed random browser token, user ID, creation/expiry,
  approval/consumption timestamps; service-only. Atomic consumption by
  `begin_account_deletion`. Both tables cascade with the user.
- Auth-user BEFORE DELETE cleanup removes that user's identifying audit and
  subscription-event records and creates one anonymous `account_deleted` event.
- `export_financial_snapshot`: authenticated, SECURITY INVOKER, RLS-scoped snapshot
  including allocations and occurrences. Amounts are decimal strings.
- `read_obligations`: authenticated, SECURITY INVOKER snapshot with complete payment
  sums, owner-scoped ID lookup, optional date/status filters and display pagination.
