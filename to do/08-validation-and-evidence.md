# Validation and evidence

## Audit identity and boundaries

Date: **1 October 2026**, Asia/Manila. Baseline commit: `d3b03ad1937dbbcf82aa30e6a75daa6971d43273`. The existing rate-limit modification was included in the inspected source and temporary build copy and was preserved byte-for-byte. Documentation files are the only additions from this audit.

The default shell ran Node 20.20.2. All execution checks below explicitly selected **Node 22.23.1** from the installed nvm version. Dependencies were already installed. No application code, dependency version, migration, flag, live data or deployment was changed.

Build/browser work used `/tmp/hellopera-audit-vxrr_633`, a copy of tracked files with current working-tree contents, excluding `.env*`, with a local dependency copy. Supabase URL/key and application URL were placeholders; the server key was an unmistakably fake audit placeholder. Real environment files were not copied or printed. Temporary build/browser artifacts are local diagnostics, not durable release evidence.

## Executed checks

| Check                       | Command / method                                                                                   | Result                                                        | Limitation                                                                                       |
| --------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Runtime                     | `npm run check:node` with Node 22 PATH                                                             | Passed, 22.23.1                                               | Default interactive shell still needs version selection                                          |
| Types                       | `npm run typecheck`                                                                                | Passed                                                        | Static contracts do not validate JSON runtime types                                              |
| Lint                        | `npm run lint`                                                                                     | Passed                                                        | Not a security or accessibility proof                                                            |
| Unit/operational regression | `npm test`                                                                                         | **57 files, 765 tests passed**; reported duration 45.04 s     | Live integration excluded by script                                                              |
| Isolated database           | `npm run test:db`                                                                                  | Passed all six reported behavior groups and all 28 migrations | Minimal platform schema; no hosted HTTP, real Storage/Auth, cron or parallel hosted transactions |
| Production build            | `npm run build` in isolated copy                                                                   | Passed; compilation 83 s, TypeScript 40 s                     | Local Linux runtime, not Alpine hosting                                                          |
| Public browser              | `npm run test:e2e` against isolated standalone artifact                                            | **9 passed**, approximately 1.2 min                           | Chromium at three viewports; public subset only                                                  |
| Visual review               | Viewed `features-375.png`, `features-768.png`, `features-1280.png`                                 | Screenshots inspected; observations below                     | One light-theme public page, not a private-screen visual audit                                   |
| Production dependency audit | `npm audit --omit=dev --json`                                                                      | Exit 1: **one critical finding**, direct dependency Next      | Dependency finding; application exploit not demonstrated; see HP-001                             |
| Input contract probe        | Transpiled existing schema, passed grouped amount and impossible date                              | Both accepted unchanged                                       | Isolated validation proof, not browser submission                                                |
| Numeric SQL/JSON probe      | PGlite numeric parameter and JSONB result                                                          | Grouped amount rejected; uncast numeric JSON lost precision   | Hosted PostgREST boundary needs regression coverage                                              |
| Documentation integrity     | Local paths, fragment links, canonical task IDs, phase assignments and focused Markdown formatting | Verified after document creation                              | External release evidence remains pending                                                        |
| Scope preservation          | Git diff plus comparison with temporary baseline rate-limit file                                   | Only `to do/` added; original rate-limit file preserved       | No commit created                                                                                |

An initial temporary build failed because a `node_modules` symlink pointed outside Turbopack's root. Replacing it with a local dependency copy allowed the unmodified application to build. This was a test-harness problem, not an application build defect. Public pricing requests logged expected lookup failures against the placeholder Supabase endpoint; the browser checks passed using the fallback catalog. That verifies fallback rendering, not real catalog connectivity.

Local diagnostic paths from this run:

- `/tmp/hellopera-audit-build.log`
- `/tmp/hellopera-audit-browser.log`
- `/tmp/hellopera-audit-dependencies.json`
- `/tmp/hellopera-audit-vxrr_633/test-results/`
- `/tmp/hellopera-audit-vxrr_633/playwright-report/`

These paths may disappear with temporary-directory cleanup. The checked-in report records the results; future releases must retain their own CI evidence artifacts rather than rely on these local files.

## Database behavior actually executed

The existing [database runner](../scripts/test-database.mjs) uses [minimal platform bootstrap SQL](../tests/database/bootstrap.sql) with PGlite and reports:

1. All migrations execute on isolated PostgreSQL; the latest migration group is reapplied for replay checks.
2. Receivable and expected-income settlement works.
3. Payment retries, changed-payload refusal, rollback and cross-user rejection work.
4. Settlement, recurring fulfillment validation, void/reopen and balance behavior work.
5. Complete snapshot export, RLS isolation, exact exported decimal strings and selected RPC execute grants work, including more than 1,000 obligations.
6. Deletion challenge expiry/replay, financial/storage write freeze, cascade and identifying audit erasure work.

The unit suite includes pure recurrence/finance/forecast/analytics logic, schema/auth guards, provider contracts, flags, logs, CSV safety, upload/deletion failure mocks and release-target/CLI regression tests. SQL-parity tests compare source/logic; they should not be mistaken for independent execution of every hosted database function.

## Coverage matrix

| Scenario                          | Evidence available now                                                                   | Required follow-up                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Obligation payment retry/rollback | Isolated database checks; staging concurrency tests exist                                | Execute concurrent hosted tests at release SHA, HP-008/HP-016                        |
| Ordinary transaction replay       | No request-key contract in inspected source                                              | HP-006 implementation and regression                                                 |
| Transfer accounting               | Pure balance tests and RPC inspection                                                    | Hosted same-currency/cross-currency browser journeys, HP-009                         |
| Void/correction                   | Database void/reopen cases; staged browser path exists                                   | Full private browser run and refreshed totals, HP-009                                |
| Cross-user access                 | Selected RLS/RPC tests and guard unit tests                                              | Full action/API/storage matrix including suspended owners, HP-002/HP-008             |
| Upload validation and cleanup     | Byte-validation unit tests, upload failure mocks                                         | Actual codecs, sizes, signed/private object access and retries, HP-010/HP-011/HP-016 |
| Export                            | Snapshot/grants/exact-text DB checks; CSV helper tests                                   | HTTP export at representative size and concurrent activity, HP-011                   |
| Deletion                          | Mocked failure/retry and isolated freeze/cascade                                         | Real multi-page bucket, Google round trip and interrupted hosted deletion, HP-011    |
| Disabled providers                | Gate source and provider-flag tests                                                      | Reachable action denial plus zero provider calls, HP-003/HP-020                      |
| Analytics completeness            | Pure aggregate tests and paginated source                                                | Concurrent snapshot and numeric wire tests, HP-005/HP-007                            |
| Public accessibility              | Eight routes in default theme, Features in dark theme, login keyboard and header targets | Full route/theme/zoom/device and manual checks, HP-009/HP-024                        |
| Admin operations                  | Privacy/source tests, guarded pages/actions inspected                                    | Complete counts, failure states and atomic audit evidence, HP-013/HP-026             |
| Scheduling                        | SQL and scheduler source inspected                                                       | Live schedules, successful execution and alert drill, HP-019                         |
| Performance                       | Existing measurement harness inspected                                                   | Medium/large hosted runs; no current latency baseline, HP-012                        |
| Release/recovery                  | Local release guard tests                                                                | Hosted platform, exact-SHA staging, restore and rollback, HP-016–HP-019              |

## Public browser and visual observations

The existing suite visits `/`, `/features`, `/pricing`, `/faq`, `/privacy`, `/contact`, `/login` and `/register`. It checks HTTP success, an h1, CSP presence/violations, axe WCAG 2/2.1 tags and horizontal overflow. Separate tests check login labels/keyboard focus and Features dark-theme accessibility with header targets at least 44 px tall. Three tests across phone/tablet/desktop produce nine results; this is not nine distinct workflows.

Viewed Features screenshots show consistent Jade branding, clear availability badges, readable card content and a two-column tablet/desktop versus one-column phone layout. At 375 px the header spans several rows; at 768 px navigation wraps. The fixed consent banner occupies substantial phone viewport space and overlays some content in a full-page capture. The capture alone does not prove that content is unreachable: scroll, dismissal, focus and zoom behavior need HP-024 verification. No authenticated screenshots were captured or inspected.

## Reproducible local commands

From the repository, activate the required runtime and run the inspected local checks:

```sh
nvm use
npm run check:node
npm run typecheck
npm run lint
npm test
npm run test:db
npm audit --omit=dev --json
```

For build/browser verification, first prepare a disposable copy of tracked source using current file contents, excluding `.env*`, with its own dependency directory. Do not symlink dependencies outside Turbopack's project root. In that copy, with provider secrets absent:

```sh
export NEXT_PUBLIC_SUPABASE_URL=https://ci-placeholder.supabase.co
export NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ci_placeholder
export NEXT_PUBLIC_APP_URL=http://localhost:3030
export SUPABASE_SECRET_KEY=sb_secret_audit_placeholder
npm run build
npm run test:e2e
```

The browser starter copies static assets into the standalone artifact and launches port 3030. Ensure an unrelated server is not already using that port; the current Playwright config allows reuse outside CI. No existing server was reused for this audit's temporary build run.

Do not substitute `preflight`, key checks, operations checks or staging runners indiscriminately: several commands use environment configuration and may contact real services. Inspect each script and verify its target first.

### Isolated input and transport probe

This reproduces the audit's additional observations without changing tracked files or contacting a database server. Run under Node 22 from the repository. The small loader transpiles the existing schema and its local dependencies; it does not replace them with a reimplementation.

```js
// Run with: node <<'JS' ...this block... JS
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(file) {
  const module = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const localRequire = (id) => {
    if (!id.startsWith('@/')) return require(id);
    const base = path.resolve(id.slice(2));
    return load(fs.existsSync(`${base}.ts`) ? `${base}.ts` : `${base}/index.ts`);
  };
  new Function('require', 'module', 'exports', js)(localRequire, module, module.exports);
  return module.exports;
}
const { createTransactionSchema } = load('schemas/finance.schema.ts');
console.log(
  createTransactionSchema.safeParse({
    type: 'income',
    amount: '1,234.56',
    transactionDate: '2026-02-31',
    destinationAccountId: '11111111-1111-4111-8111-111111111111',
  }),
);
const { PGlite } = require('@electric-sql/pglite');
(async () => {
  const db = new PGlite();
  try {
    try {
      await db.query('select $1::numeric', ['1,234.56']);
    } catch (error) {
      console.log('Grouped amount cast:', error.code);
    }
    console.log(
      (
        await db.query(`
      select jsonb_build_object('amount', 9999999999999999.99::numeric(18,2)) as raw,
             jsonb_build_object('amount', 9999999999999999.99::numeric(18,2)::text) as exact
    `)
      ).rows,
    );
  } finally {
    await db.close();
  }
})();
```

Observed: schema success with unchanged amount/date; cast error `22P02`; raw JSON amount `10000000000000000` versus exact text `9999999999999999.99`. The installed PostgREST client uses `JSON.parse(body)`. These observations justify HP-004/HP-005; they do not establish how many real user records, if any, have encountered these boundaries.

## Checks deliberately not performed

No live integration fixtures, hosted performance runs, operations/key validation, migration application, restore, DNS/TLS probes, email sends, OAuth login, provider calls, production promotion or monitor activation were performed. No current secret/configuration inventory was collected. These remain explicitly unverified external gates, not failed local tests.

Future evidence rows should include: task ID, commit SHA, timestamp, environment identity, command or manual steps, expected/actual outcome, redacted artifact link, owner and any remaining limitation. A screenshot or green local build alone cannot close a hosted release gate.

## Phase 1 local implementation run — 2026-10-04

Environment: local, Node 22.23.1, uncommitted working tree on `feat/hellodeploy-release-readiness` (base d3b03ad). No hosted staging evidence yet.

| Check | Result |
| ----- | ------ |
| `npm run typecheck`, `npm run lint` | Pass |
| `npm test` | 57 files / 767 tests pass (Node 20 fails `proxy.test.ts`; Node 22 required) |
| `npm run test:db` | Pass, including new cases: idempotent account/transaction replay and mismatch rejection, RLS-scoped bounded analytics snapshot (single statement), recurring generation fail-closed |
| `npm audit --omit=dev` after Next 16.3.5 → 16.3.8 (+ eslint-config-next) | 0 vulnerabilities; no `next/og` usage |
| `npm run build` | Pass |

Status: HP-001–HP-007 and HP-025 are **in progress**: implemented and locally verified, awaiting hosted staging evidence and committed SHA. HP-008 (full authorization matrix) and HP-026 (transactional privileged audit) remain open.

## Phase 1 — HP-008 / HP-026 local implementation — 2026-10-04

Environment: local, Node 22.23.1, on top of commit 82f1a30. Hosted staging evidence still outstanding.

- HP-026: migration `20261004000200_admin_atomic_audit.sql` adds service-only `admin_apply_change`, which applies the privileged change and its audit row in one transaction and re-validates active admin, reason and self-target. `adminAction` now calls it; the separate best-effort audit write and the non-atomic service mutations were removed. `npm run test:db` proves: injected audit failure rolls the change back; self-target, non-admin, suspended-admin and short-reason requests are refused; `authenticated` cannot call the function. This also fixes feature-flag audit rows, which previously passed a non-uuid key as `entity_id` and were silently lost.
- HP-008: `lib/auth/entrypoint-matrix.test.ts` enumerates every server action and route handler and fails if one lacks a declared, source-verified boundary. It found and fixed `updateProfile` (session only; suspended/disabled/unverified accounts could write via the admin client — now `requireUser`). `GET /api/export` now returns 401/403 JSON instead of redirecting. Still outstanding for HP-008: two-user RLS/direct-write cases against hosted Auth/Storage/PostgREST (needs HP-016).
- Checks: typecheck, lint, 820 unit tests, 10 isolated DB test blocks, build all pass.

## Phase 2 — HP-009 currency selection and date default — 2026-10-04

Local, Node 22.23.1. `createTransactionAction` now derives currency from the selected account(s) via `lib/finance/currency.ts` and ignores the browser value; cross-currency and same-account transfers are refused with a clear message. The form shows the derived currency, filters transfer destinations to same-currency accounts, clears stale destinations, and defaults the date from the profile timezone (`todayInTimezone`, tested around local midnight). Typecheck, lint, 827 unit tests pass. **Outstanding for HP-009:** browser journeys (expense, transfer, collection, recurrence, correction), keyboard/screen-reader/WCAG checks, and a PHP-profile user transacting in a USD account on staging.

## Phase 2 — HP-010 document and payment recovery — 2026-10-04

Local, Node 22.23.1. Migration `20261004000300_payment_candidates.sql` adds invoker-security `list_payment_candidates` (search, keyset pagination, remaining allocatable amount, fully allocated hidden). The payment form pages and searches it through `searchPaymentCandidatesAction`; "Record another payment" mounts a form with a fresh request key while an error keeps the same key. Failed documents show an explanation, "Upload again" with the document type preserved, and "Remove failed entry". `npm run test:db` (11 blocks) proves pagination past 100, hidden fully-allocated rows, remaining amounts, literal search wildcards and no cross-user leak. Typecheck, lint, 828 unit tests and build pass. **Outstanding:** browser tests for picker pagination, repeated payment, duplicate upload, failed rendition and retry (need staging).

## Phase 3 — HP-013 admin metrics — 2026-10-04

Local, Node 22.23.1. Migration `20261004000400_admin_aggregates.sql` adds service-only exact aggregates (`admin_overview_counts`, `admin_ai_aggregates`, `admin_notification_aggregates`); the overview, AI, notification, job-run and integrity reads return `Availability<T>` and the admin pages show an "unavailable" notice with a logged reference instead of zeros. Job failures are counted over an explicit 24h window. `npm run test:db` proves exact totals with 1,200–1,500 fixture rows and the window; `services/admin.availability.test.ts` proves injected failures yield unavailable. Typecheck, lint, 831 unit tests, build pass. **Outstanding:** admin browser check on staging; the user list, user detail, flags, OCR jobs and audit viewer still use the older empty-on-failure wrapper.

## Phase 3 — HP-014 docs and maintainability — 2026-10-04

Local. README now names `to do/README.md` as the current readiness entrypoint, labels `docs/LAUNCH-IMPLEMENTATION.md` as the historical 25 Sep record, documents Node 22 activation, build-time vs runtime variables, and which commands are live/mutating. `dev`, `build` and `test` run a Node-version guard (verified: Node 20 refuses, Node 22 passes). Stale "two-step payment" and "services cannot be reached from a test" comments corrected. No blanket reformat. Typecheck, lint, 831 tests pass. **Outstanding:** consolidating action field-error mapping (deferred until touched by functional work, per the task) and a link review of the remaining phase docs.

## First hosted run — staging Supabase project — 2026-10-04

Environment: disposable Supabase project `ebtkpymtrouewzwxmqje` (staging; production is a different ref), migrated directly with `psql` from a local machine over the direct IPv6 host. This is **database-only evidence**: the HelloDeploy staging app, GitHub staging release run, hosted integration/browser suites, auth/email, and performance runs have not happened.

- All 33 migrations applied cleanly, in order, one transaction each, on a real Supabase database (previously only in-memory PostgreSQL). Six cron jobs active, private `hello-pera-documents` bucket (8 MB limit, not public), provider flags off, `financial_writes_enabled` on.
- **Defect found only on the hosted database and fixed:** the six `*_exact` views created by `20261004000100` inherited Supabase's default grants, giving `authenticated` INSERT/UPDATE/DELETE/TRUNCATE (base tables remained read-only, so no write path was demonstrated). Fixed by forward migration `20261004000500_exact_views_read_only.sql`; applied to staging; browser roles now hold zero write privileges on public tables/views. The isolated database test bootstrap now mirrors Supabase default privileges and asserts this, and was confirmed to fail before the fix.
- New service-only functions (`admin_apply_change`, `admin_overview_counts`, idempotent creators, `assert_financial_writes_enabled`, `run_recurring_generation`) are not executable by `anon` or `authenticated`; `read_analytics_snapshot` and `list_payment_candidates` are executable by `authenticated` only.
- Local: typecheck, lint, 831 unit tests, 13 isolated DB test blocks pass.

<a id="december-2026"></a>

## December 2026 implementation evidence

Executor: Claude Code under `AGENT-INSTRUCTIONS.md`. Local runtime: Node 22.23.1 (nvm). The local `.env` targets **production**, so no local command wrote to it. Hosted writes went only to `hellopera-staging` (ref ending `mqje`), through a scratch env file. Each run first checked the connection user's ref and the applied-migration count. No secret, URL or user record appears here.

### Baseline (19 Dec)

| Item | Result |
| --- | --- |
| `origin/main` before work | `21c2483` (PR #2 merged 3 Nov). PRs #3, #4, #5 open; six October commits unmerged on `feat/hellodeploy-release-readiness` |
| CI on main | Unit job green. **"Deploy and verify staging" failed on every main push since 2026-09-23** at "Check release inputs": the staging environment lacks `HELLODEPLOY_HOOK_URL` (OA-002) |
| Migrations | Repo 55 → 57 after December work. Production 45 applied (latest `20261103000300`); staging 33 → 57 applied |
| Production advisors (read-only) | Security: 15 RLS-no-policy (INFO), `handle_new_user` anon + authenticated SECURITY DEFINER (WARN), leaked-password protection off (WARN). These match the December audit. |
| Production dependency audit | `npm audit --omit=dev`: 2 moderate (next 16.0.0–16.4.4, 7 advisories; semver via sharp). Not critical/high, so the CI gate passes. Tracked under HP-001. |

### Integration gate (main + p2 + back-to-top, scratch worktree, CI placeholder env)

| Command | Result |
| --- | --- |
| `npm ci` | 443 packages |
| `npm run typecheck`, `npm run lint` | pass |
| `npm test` | 83 files, 1015 tests pass |
| `npm run test:db` | exit 0, 23 PASS groups, all migrations |
| `npm run build` | pass. The first attempts were stopped by Next's security-upgrade notice and a missing env; the third passed. |

Merged: #3 → `3801643`, #4 → `22d56e3`, #5 → `31c08a0` (one e2e conflict, both tests kept).

### October branch merge (`feat/dec-2026-roadmap`, `99a1fd1` and later)

8 conflicting files were resolved (DECISION-LOG D-004). The merged tree exposed 7 failing tests: forms missing `requestId`, and a forged `type` in an account test. Both were fixed without weakening: the account test now asserts the forged field is refused. A later sweep found that the strict schemas refused the Turnstile field (D-008, fixed in `cf72676`).

| Command (commit `cf72676`) | Result |
| --- | --- |
| typecheck / lint | pass, 0 errors |
| `npm test` | 88 files, **1093 tests** pass |
| `npm run test:db` | pass, including the new HP-039/041/042 groups |
| `npm run build` | pass |

### Hosted evidence on staging

| Check | Method | Result |
| --- | --- | --- |
| Pending migrations | `npm run db:migrate` with staging env (count 33 checked first) | 22 applied, 0 errors. `npm run db:verify` ran clean. |
| HP-039 | Migration `20261219000100` applied; security advisor re-run | Both SECURITY DEFINER warnings cleared. Remaining: 14 RLS-no-policy INFO (documented, HP-041). |
| HP-039 sign-up | psql transaction: insert a synthetic `auth.users` row, read profile, `set local role anon`, call the function; the transaction rolled back | profile_created=1; anon: `permission denied for function handle_new_user` |
| SECURITY DEFINER inventory | catalog query | 60 definer functions, all `search_path=""`; none executable by anon/authenticated after HP-039 |
| HP-042 | Migration `20261219000200` applied; FK catalog query | 30 → 8 unindexed, exactly the accepted list |
| HP-006 / HP-007 | `node scripts/probe-staging-concurrency.mjs` (synthetic user, deleted afterwards) | 12 concurrent same-key calls → 1 entry; mismatched payload → `REQUEST_ALREADY_USED`; 12 concurrent distinct writes → stored 777.00 = derived 777.00 = expected. Cleanup: 0 accounts left. |

Probe limitation: the session pooler caps clients at 15, so the probe uses 12 sessions. A first run with 20 sessions lost 5 connections at the pooler, but the balance stayed consistent. This tests DB-level RPC concurrency, not the PostgREST/HTTP path, which stays in `test:integration` (OA-002).

### Not run, and why

`npm run test:integration`, `test:e2e:staging` and `test:performance:*` need the staging secret key and app URL (OA-002). `verify:restore` needs OA-003. Nothing ran against production except read-only catalog queries and advisors.

### Product, operations and privacy (19–20 Dec)

Branch `feat/dec-2026-roadmap`, head `f31835e`. Local gates on each commit: typecheck, lint, `npm test` (now 101 files / 1,172 tests), `npm run test:db` (exit 0, new groups HP-048, HP-049, HP-055, HP-056), and `npm run build`. `npm run test:e2e` passed 21 of 21 after HP-054.

**Live UI checks.** These ran on local `next dev` from a scratch worktree, pointed at **staging** with the publishable key only, signed in as one synthetic user (`qa-hp053@example.test`, seeded by SQL with made-up data). Without the secret key (OA-002), saving from the UI and the flag reads could not run. Flag-gated pages were therefore exercised with the flag check stubbed in the scratch worktree only; the stub was reverted and never committed. With the real check, `/budgets` returned 404, which confirms it fails closed.

| Item | Check | Result |
| --- | --- | --- |
| HP-053 privacy mode | Playwright over dashboard, accounts, forecast, transactions | 93 figures shown; 0 left after the toggle; the toggle sets aria-pressed; chart ticks masked |
| HP-052 templates | 390 px, BNPL / SSS loan / utang | type, nature, name and lender filled; the liability label follows the choice |
| Phone top bar | Element boxes at 360 px | fits with 14 px spare; the search box no longer overlaps the toggle |
| HP-048 budgets | Seeded `set_budget` rows | Food 1,850.40 + 245.00 = 2,095.40 against 1,500.00 → over by 595.40; total left 3,404.60 |
| HP-049 goals | Seeded goals and allocations | free 31,250.75 = 81,250.75 − 50,000.00; 14,000.00 a month over 5 months; the allocation posted no transaction |
| HP-050 dashboard | Card text | liquid 86,205.75 (81,250.75 + 4,955.00); projected 98,085.20; as-of line with Asia/Manila |
| HP-051 forecast | With and without `?income=0` | 98,085.20 vs 83,085.20, lowest 2026-12-25; calendar has 31 cells, screen-reader text lists the 22 Dec inflow and the 25 Dec outflow |
| HP-047 quick entry | Playwright | defaults GCash for expense, BPI for income, BPI→GCash for transfer; Food chip; Duplicate prefills 245.00 Jollibee GCash Food |

**Staging migrations.** `20261220000100` budgets, `000200` savings goals, `000300` platform usage and `000400` product metrics were applied one at a time after the ref and count checks: 59 → 63, all OK. Advisors re-run afterwards (security and performance): no new findings. The 14 documented server-only RLS INFO notices remain, plus leaked-password protection (OA-001) and the 8 accepted unindexed foreign keys.

**Defects found and fixed this pass.**
- The phone top-bar search overlapped the privacy toggle.
- The balance label for "Other" accounts ignored the liability choice.
- The OCR client had no explicit timeout (SDK default of about 10 minutes).
- The assistant lost its timeout when constructed with a key.
- OCR output truncated at `max_tokens` could become a partial draft.
- The privacy page claimed admins cannot see balances, but the integrity check shows them for drifting accounts.
- The privacy page omitted processors and the storage region.

**Not run.** Hosted HTTP-path tests, saving from the UI, and the 10-second entry benchmark with real people. These need OA-002 and OA-008.

### Dependency and action-test pass (20 Dec)

| Check | Result |
| --- | --- |
| `npm audit` (full, dev included) before | 10: 2 critical (vite 8.3.0–8.3.6 dev-server RCE; cross-spawn 7.0.0–7.1.0 Windows injection) and 8 moderate (minimatch, semver, typescript-eslint) |
| `npm audit fix` (no `--force`) | Lockfile only: vite 8.4.4, cross-spawn 7.1.2, typescript-eslint 8.76.0. Both full and `--omit=dev` audits: 0 vulnerabilities |
| Gates after | typecheck and lint clean; `npm test` 103 files / 1,196 tests; `npm run test:db` exit 0; build OK |
| HP-037 | New `app/actions/budgets.test.ts` (8 cases) and `goals.test.ts` (16 cases). They cover the form allow-list, flag-off, frozen ledger, field errors, the signed-in user id passed through, service refusals shown as written, and unexpected errors hidden and logged by message only |

### Merge to main (20 Dec)

PR #6 merged as `e0daef8` after both PR CI runs passed. On `main`, CI run 50541562960 passed typecheck, lint, test and build. The staging deploy job failed at its first step, "Check release inputs", because the deploy secrets are not set (OA-002). The previous `main` run (`31c08a0`) failed the same way. Production was not touched.
