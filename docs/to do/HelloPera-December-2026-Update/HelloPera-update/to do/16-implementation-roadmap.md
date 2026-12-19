# Implementation roadmap — December 2026

Read root AGENT-INSTRUCTIONS.md. Implement autonomously, not merely produce another plan. Maintain existing backlog as source of truth; reconcile proposed IDs before assigning. All immediate work is approved for implementation within delegated boundaries; future items are explicitly deferred. Dependencies determine order, not a requirement to stop all work when a gate is blocked.

| Phase | Scope | Exit evidence |
|---|---|---|
| 0 | Baseline: HP-043/044, existing HP-001–038 | Current HEAD/deploy/migration inventory, status reconciliation, website and CI evidence or precise blockers |
| 1 | Security/operational hardening: HP-039–042, existing security and resource defects | Policy/grant review, negative tests, limits, advisors, regression evidence |
| 2 | Financial correctness: HP-045/046 and existing financial defects | Exact-money, concurrency, ownership, correction, reconciliation and export test matrix |
| 3 | Production readiness: existing launch gates and hosted testing | Staging evidence, restore, performance, rollback and explicit release gate report |
| 4 | UX: HP-047/053 | Tested fast-entry, onboarding, mobile and accessibility flows |
| 5 | Financial expansion: HP-048/049/052 | Tested budgets, goals, local templates, verified ledger consistency |
| 6 | Financial intelligence: HP-050/051 | Verified dashboard metrics, forecast/calendar and scenario handling |
| 7 | Document and AI hardening | Tested pipeline, quotas, privacy, provider readiness or disabled state |
| 8 | Sustainability: HP-056/057 | Operational controls, cost model, privacy alignment and owner-dependent compliance register |
| 9 | Growth: HP-054/055/060 | Accurate public site, SEO verification, analytics and beta plan/evidence where available |
| 10 | Future: HP-058/059 | Document design/dependencies; no real paid service activation or offline rollout without approval |

## Priorities and concurrency
P0: exploitable security, data loss, financial corruption, broken core access. P1: unresolved security/financial risks, staging/release blockers, resource exhaustion. P2: core product usability and operational improvements. P3: growth polish and future expansion. Reassess actual severity based on evidence. Run validation throughout. Work on independent documentation, tests, UX or local implementation while external release gates remain blocked; do not ship unsafe dependent features. Use feature flags to isolate incomplete work.

## Proposed issue map
HP-039 privileged functions; HP-040 leaked passwords; HP-041 server-only policies; HP-042 index/query optimization; HP-043 deployment/website; HP-044 docs/migrations; HP-045 financial test matrix; HP-046 reconciliation; HP-047 quick entry; HP-048 budgets; HP-049 goals; HP-050 dashboard; HP-051 forecast/calendar; HP-052 local templates; HP-053 privacy mode; HP-054 public site/SEO; HP-055 analytics; HP-056 quotas/costs/admin; HP-057 privacy; HP-058 premium/HelloPay future; HP-059 offline future; HP-060 beta. Refer to phase documents for acceptance. Existing HP IDs retain original definitions; avoid duplicates.

## Completion output
Maintain existing backlog/evidence and owner actions; produce final implementation summary, verified requirements count, outstanding risks, migration and rollback instructions, release readiness with blockers, and exact resume checkpoint if incomplete. Do not claim all work complete merely because local tests pass. Manual production release remains owner-authorized. Actual beta retention requires elapsed time and real consenting users; prepare measurement, not invented outcomes.
