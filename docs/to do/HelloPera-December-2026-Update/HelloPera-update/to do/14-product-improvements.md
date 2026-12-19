# Product and user experience

Inventory existing modules and screens first. Implement missing or defective approved immediate scope; improve rather than duplicate. Preserve Jade brand and existing architecture. Keep finance tracker independent of money movement/bank credential collection. Prioritize accuracy and security dependencies before enabling expanded features.

| ID | Work and measurable acceptance |
|---|---|
| HP-047 | Quick entry/onboarding: first account and transaction with clear opening balances; recent categories, last-used account, templates/duplicate, mobile keypad, accessible validation, undo/correction, loading/error/empty states. Benchmark representative expense flow, target under 10 seconds in usability tests, record actual results rather than claim success. |
| HP-048 | Monthly category budgets, planned vs actual, remaining/overspend, period rollover policy, exclude transfers/principal; tests for refunds and period boundaries. |
| HP-049 | Savings goals with target, date, contributions and progress; distinguish allocations from transfers and avoid double-counting cash. |
| HP-050 | Dashboard: liquid available cash, assets/liabilities/net worth, income/expenses, upcoming bills, receivables, forecast, actionable comparisons; clear as-of dates, consistent figures with ledger, customizable view where practical. Deterministic insights with transparent formulas. |
| HP-051 | Financial calendar and forecast: obligations, expected income, recurring events, lowest projected balance and shortfall date; scenario toggles, uncertain income separate, no guarantees/double counting. |
| HP-052 | Configurable Philippine templates for cash, GCash/Maya, banks, credit, BNPL, contributions, informal loans and freelance income. No integrations or implied partnerships. Custom accounts remain available. |
| HP-053 | Privacy mode masks amounts consistently across dashboard/widgets and accessible labels, persists safe preference; no claim of encryption from masking. |

Review credit card statements/due dates/utilization, loans, installments, split transactions, reimbursements, refunds, subscription monitoring, search and emergency reserves against existing specs. Implement gaps in approved core scope; record dependencies and avoid speculative complexity. Responsive mobile-first design, WCAG 2.2 AA target, keyboard/focus/contrast/labels, dark mode, PHP formatting and local timezone. Verify actual PWA installation and update behavior on supported devices. Keep offline financial entry as future HP-059 unless independently approved; design secure local storage, conflict resolution/idempotency before enabling.

## Documents and AI
Use existing OCR/draft pipeline: validated upload → queued extraction → normalized typed suggestion → duplicate check → explicit user confirmation → atomic audited financial write. Support applicable receipts, transfer screenshots, statements, bills, payslips and invoices through tested parsers; no automatic balance mutation. Treat document content as untrusted, including prompt injection; minimize sent data, configurable model, timeouts, retry/backoff, usage caps, consent/disclosure, redacted logs, private storage, deletion and export. Mock provider for local tests; actual provider readiness requires credentials, cost caps, staging verification and approved enablement. Do not equate OCR with authentic evidence. AI insights must not replace deterministic calculations or offer investment recommendations. Keep disabled features accurately labeled.
