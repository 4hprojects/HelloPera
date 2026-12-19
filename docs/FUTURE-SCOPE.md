# Future scope: design notes (HP-058, HP-059)

Status: **deferred.** Nothing here is built, enabled or promised on the public site. These notes record the constraints a future implementation must meet.

## HP-058 Premium and HelloPay

* **Core tracking stays free:** accounts, entries, bills, receivables, budgets, goals, reconciliation, export and deletion.
* **Premium candidates** already modelled in `plan_entitlements`: a higher OCR limit (500/month), more assistant questions (100), a 90-day forecast, export, 365-day document retention and no ads. Validate pricing against measured cost per active user (`docs/COSTS.md`) before setting a price.
* **The billing switch** (`billing_enabled`) stays off. With it off, upgrade prompts are hidden and every Premium path is unreachable. Tests already cover this provider-disabled behaviour.
* **A HelloPay integration** needs, before any code is enabled:
  1. A separately approved provider and business configuration (owner).
  2. Idempotent payment events keyed by the provider's event id. The `subscription_events` table and the `billing_webhook` rate limit already exist.
  3. Daily reconciliation of provider settlements against `subscriptions` and `billing_history`, with mismatches raised on `/admin/subscriptions`.
  4. A refund and cancellation path that never edits history: append events only.
  5. Staging-only test mode. No real charge until the owner approves production.

## HP-059 Offline entry and sync

* **Scope when approved:** recording expenses and transfers without a connection. No offline editing of existing entries, and no offline balance authority.
* **Storage:** IndexedDB, holding the pending-entry queue only, encrypted with a per-device key derived at sign-in. Cleared on sign-out and on account deletion.
* **Sync:** each queued entry already carries a client-generated `requestId`. `create_transaction_idempotent` makes a replay safe, so the queue can be retried until acknowledged.
* **Conflicts:** the server stays authoritative. An entry against an account archived or deleted while offline is returned to the user to reassign, never silently dropped. The freeze flag (`financial_writes_enabled`) applies to replayed entries too.
* **Display:** balances shown offline are labelled "as of last sync" plus pending entries. They are never presented as current.
* **Prerequisites:** service-worker update flow verified on real devices, plus a threat model for a lost or shared phone.

## Out of scope unless separately approved

Bank or e-wallet syncing, shared household accounts, multi-currency conversion, native apps, and any investment, lending or payment service. HelloPera records what people tell it; it does not move money.
