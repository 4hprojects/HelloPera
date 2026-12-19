# Owner action register

Maintained under `AGENT-INSTRUCTIONS.md`. Each item was checked against the current state on the date shown. No credential values appear here. Work that does not depend on an item continues. Status values: **needed**, **needs verification**, **done (verified)**, **not needed**.

Smallest useful handoff, in order: **OA-002 → OA-010 → OA-004 → OA-001**. Together they unblock every hosted test and the staging release path.

| ID | Related | Action | Status (checked 2026-12-19) |
| --- | --- | --- | --- |
| OA-001 | HP-040 | Enable leaked-password protection on production Auth | needed |
| OA-002 | HP-016–019, HP-009–012 | Repair the staging deploy and give hosted test access | needed: **staging deploy has failed on every main push since 2026-09-23** |
| OA-003 | HP-018, HP-019 | Isolated restore target and monitoring access | needs verification |
| OA-004 | HP-015, HP-027, HP-043 | Lock the origin to Cloudflare, then set the trusted IP header. Confirm CAPTCHA in Supabase. | needed |
| OA-005 | HP-020, HP-056, documents/AI | Provider credentials, an Anthropic console spend limit and the two platform ceilings, only when activation is wanted | not needed now: providers stay disabled |
| OA-006 | HP-054 | Search Console verification and sitemap submission | needed when the public site is final |
| OA-007 | HP-057 | Controller identity, contact and privacy obligations | needed |
| OA-008 | HP-060 | Recruit consenting beta participants | external: when beta starts |
| OA-009 | Release | Review readiness and authorise manual production promotion | awaiting readiness |
| OA-010 | HP-044 | Apply the 12 pending migrations to production through the release | needed after OA-002 |

---

## OA-001 — Leaked-password protection (production)

- **Why:** the production security advisor reports `auth_leaked_password_protection` disabled. The staging advisor does not report it.
- **Where:** Supabase Dashboard → project *HelloPera* → Authentication → Providers → Email → "Prevent use of leaked passwords" (some dashboard versions: Authentication → Policies / Password security).
- **Prerequisite:** Supabase documents this as a Pro-plan feature. Check the plan first. If it is unavailable on the current plan, record "accepted: plan limitation". The app already enforces its own strength rules (`lib/auth/password-strength.ts`).
- **Cost:** none beyond the plan.
- **Verify:** rerun the security advisor, or ask me to. The finding should disappear.

## OA-002 — Staging deploy and hosted test access

- **Finding:** `release.yml` stops at "Check release inputs" on every push to main. The GitHub `staging` environment has `DATABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_URL` (secrets) and `APP_URL`, `PRODUCTION_SUPABASE_PROJECT_REF`, `SUPABASE_PROJECT_REF` (variables). It has **no `HELLODEPLOY_HOOK_URL` secret**, which the workflow requires. Run `50504109620` is the latest example.
- **Steps:**
  1. In HelloDeploy, create (or copy) the deploy hook URL for the **staging** app.
  2. GitHub → repository → Settings → Environments → `staging` → Add secret `HELLODEPLOY_HOOK_URL`.
  3. Confirm that the staging `SUPABASE_URL`/`DATABASE_URL` point at `hellopera-staging` (ref ending `mqje`), not production. The workflow's `verify-release-target` step enforces this.
  4. Re-run the latest main CI run: Actions → CI → latest → Re-run all jobs.
- **For local hosted tests** (optional, lets me run `npm run test:integration` and `test:e2e:staging`): create `.env.staging.local` (git-ignored) holding `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SECRET_KEY` for **staging**, plus `TEST_SUPABASE_PROJECT_REF`, `PRODUCTION_SUPABASE_PROJECT_REF` and `E2E_BASE_URL` (the staging app URL). Tell me the file exists. I will never print it.
- **Verify:** a green "Deploy and verify staging" job on main, with the staging smoke checks passing.

## OA-003 — Restore target and monitoring

- Needs an isolated, empty Supabase project, or a branch you approve the cost of, to act as the `RESTORE_TARGET_*` for `npm run verify:restore`, and access to whichever alerting you use for `monitor.yml`. Unverified until OA-002 is done. See `docs/LAUNCH-CHECKLIST.md`.

## OA-004 — Origin lock and CAPTCHA

1. Restrict the origin firewall to [Cloudflare's IP ranges](https://www.cloudflare.com/ips/), or use Cloudflare Tunnel (`docs/DEPLOYMENT.md` § client IP).
2. From outside Cloudflare, check that `curl -sk --resolve hellopera.online:443:<origin-ip> https://hellopera.online/api/health` fails to connect.
3. Then set the runtime variable `TRUSTED_CLIENT_IP_HEADER=cf-connecting-ip` in HelloDeploy (production and staging).
4. Supabase → Authentication → Attack Protection: confirm CAPTCHA is enabled with Turnstile, and that the secret matches the site key in `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (a build-time variable).
- **Verify:** run step 2 again, then sign in on production once.

## OA-005 — Turning on OCR or the assistant (when wanted)

Follow `docs/COSTS.md` §4:
1. Create a project-scoped Anthropic API key and set a monthly spend limit for it in the Anthropic console.
2. Decide the approved monthly provider budget. Then set `OCR_PLATFORM_MONTHLY_LIMIT` and `AI_PLATFORM_MONTHLY_LIMIT` (runtime variables in HelloDeploy) so that the worst case stays under that budget. The defaults (1,000 and 2,000) are placeholders.
3. Enable `ocr_enabled` / `ai_enabled` on **staging** first, try one document and one question, and check `/admin/usage`.
4. Promote through the manual release (OA-009).

## OA-007 — Privacy controller details

Needed for HP-057. The policy (`app/(public)/privacy/page.tsx`, updated 20 December 2026) now matches actual practice: it lists the processors (Supabase in Seoul, the hosting provider, Cloudflare, Resend, Google sign-in, and Anthropic only once enabled), states the cross-border storage, lists the cookies, and sets out Data Privacy Act rights with the NPC complaint route. It does **not** state any of the following, which only you can decide or confirm:

1. The legal name and address of the personal information controller, to name on the page.
2. A privacy contact: a dedicated email, or confirmation that `/contact` is the channel.
3. Whether a Data Protection Officer is designated, and their contact.
4. Whether NPC registration applies at your scale. Check with the NPC or counsel.
5. Whether the hosting provider should be named (HelloDeploy), and whether a data processing agreement is in place with each processor.
6. Retention periods to publish once `retention_enabled` is switched on.

Send me 1–3 and 5 and I will add them to the page. I will not invent legal status.

## OA-010 — Production migrations

Production has applied 45 migrations (latest `20261103000300_category_ownership`). The repository now has 63. The 18 pending files are the November P1/P2 schema changes and the December files (HP-039, HP-042, HP-045 refund guard, HP-046 reconciliation, HP-048 budgets, HP-049 goals, HP-056 platform usage, HP-055 product metrics). The code merged to main expects them: for example, document deletion, the storage quota and edit guards. **Deploying main to production before migrating will break those paths.** Apply them through the release workflow (`scripts/release.mjs` runs migrations against the target). Do not run `npm run db:migrate` locally with production credentials. Every pending file has run on staging without error. Verify with `npm run db:status` against production, which should show 0 pending.
