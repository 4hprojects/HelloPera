# Financial correctness and data integrity

Revalidate HP-003–007, 025–026, 028–030, 033–035, 038 and proposed HP-045–046. Preserve existing domain model unless evidence requires a change. Audit service/RPC/schema/report/export boundaries and migrations. Use exact decimal or integer-minor-unit operations end to end; serialize amounts without lossy JSON-number conversions; define rounding, limits, currency and timezone rules. Keep positive amounts/direction conventions where existing. Never silently round or mutate prior financial records without a trace.

## Acceptance matrix
| Scenario | Required result |
|---|---|
| Bank to e-wallet, ATM withdrawal | Asset transfer; fee separately classified; no duplicate income/expense |
| Credit purchase/payment | Purchase increases liability and records spending; repayment principal reduces liability, not repeat expense; interest/fees separate |
| Loan proceeds/repayment | Borrowing increases asset and liability, principal reduces both; interest and fees are expenses |
| Installment | Avoid duplicate purchase/repayment spending; schedule reconciles to principal/fees; rounding remainder explicit |
| Lending/collection | Principal moves between cash and receivable; interest is income; partial payments preserve outstanding balance |
| Bill/expected income | Obligation/forecast not actual cash movement until settlement; document cash-flow vs expense-recognition model |
| Refund/correction | Link original, reverse/adjust consistently; prevent excessive or duplicate refunds |
| Opening balance/adjustment | No fabricated income; reason and audit trail; reconciliation reflects actual statement date |
| Recurring events | Idempotent generation; edits preserve manually modified/settled occurrences; atomic all-later operations |
| Archived accounts/category | Reject disallowed mutations and foreign/mismatched categories; preserve historical reporting |
| Concurrent/retry writes | One logical operation per idempotency key; mismatched payload rejected; distinct legitimate repeats allowed |
| Deletion/void | Consistent balances, links, audit and forecast; no writes during account deletion |
| Forecast | Avoid double counting actual vs expected; show assumptions and uncertain receipts separately |
| Export | All applicable user records, including loans, details, installments, borrowed dates; correct amounts and portability |

Test PHP decimal edge cases, maximum values, negative/zero rules, leap days, month-end, timezone, partial settlement, failures mid-write, two-user isolation and concurrent retry/lost response. Use staging PostgREST round-trip and transactional DB tests, not source-text assertions alone. Add integrity checks that detect discrepancies without leaking data. Fix recurring income atomicity/idempotency; verify linked expected-event changes, archive guards, legacy loan edits and atomic account/detail creation. Document corrections and migration/backfill dry runs; require owner approval for irreversible production data correction.

## HP-046 reconciliation
Inventory existing implementation. If missing, implement statement/as-of balance comparison, discrepancy explanation, explicit adjustment with reason, reconciliation history and undo/correction with audit. Do not fabricate transactions or overwrite computed balances. Test reconciled and unreconciled scenarios, transfers, pending items and archived accounts.
