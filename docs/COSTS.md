# Operating costs, caps and fail-safes (HP-056)

Updated 2026-12-20. This document describes the controls the code actually enforces, the formula for the monthly bill, and the figures only the owner can confirm. It does not quote provider prices: plans change, and a stale price written here would be wrong. Read the current prices from each provider's pricing page when filling in the table in section 3.

## 1. What can cost money

| Service | What HelloPera uses it for | Billing driver | Current state |
| --- | --- | --- | --- |
| Supabase (Postgres, Auth, Storage) | All data, sign-in, private document bucket | Plan tier, plus database size, storage GB, egress and monthly active users beyond the plan | Production and `hellopera-staging` projects |
| HelloDeploy | Hosting the Next.js app | Plan | Production promotion is manual (OA-009) |
| Cloudflare | DNS, proxy, Turnstile | Free tier covers current use | In front of the app |
| Resend | Auth and notification email over SMTP | Emails a month and a day, by plan | Verify the domain and the plan quota; HelloPay's quota does not carry over (OA-003) |
| Anthropic API | Document reading (OCR) and the assistant | Input and output tokens per call, by model | **Off** (`ocr_enabled`, `ai_enabled` false on staging and production; OA-005) |
| Google AdSense | Income, not cost | n/a | Off (`ads_enabled_global`) |

## 2. Caps enforced in code

Every cap below is a server-side check. Hiding a button is never the control.

| Bound | Value | Where | When exceeded |
| --- | --- | --- | --- |
| OCR per user per month | Free 30, Premium 500 | `plan_entitlements.ocr_monthly_limit`, `assertWithinLimit` | Refused before the provider is called; manual entry offered |
| AI questions per user per month | Free 5, Premium 100 | `plan_entitlements.ai_monthly_limit` | Refused before the provider is called |
| **OCR across all users per month** | Default 1,000; `OCR_PLATFORM_MONTHLY_LIMIT` | `assertPlatformCeiling`, `platform_usage_this_month` | Paused for everyone until the next month. An unreadable total also pauses (fails closed) |
| **AI across all users per month** | Default 2,000; `AI_PLATFORM_MONTHLY_LIMIT` | as above | as above |
| OCR submissions | 6 a minute per user (fails closed) | `lib/security/rate-limit.ts` | Rate-limit message |
| AI questions | 10 a minute per user (fails closed) | same | same |
| Uploads | 30 an hour per user; images ≤ 25 MiB, PDFs ≤ 20 MiB | same, `lib/documents/validation.ts` | Refused |
| Exports | 10 an hour per user | same | Refused |
| OCR call duration | 90 s timeout, 2 SDK retries with backoff | `lib/ocr/claude-provider.ts` | Job fails and is recorded in `job_runs` |
| OCR output | `max_tokens` 8,192 | same | Truncated output is rejected by validation |
| Assistant call duration | 20 s timeout | `lib/ai/model.ts` | "That took too long" |
| Document retention | Free 30 days, Premium 365 | `document_retention_days`, `retention_enabled` (off) | Originals deleted by the retention job once it is enabled |
| Scheduled jobs | Recurring generation hourly, notifications at :05, rate-limit cleanup daily at 04:15 | pg_cron migrations | Failures land in `job_runs` and show on `/admin/system` |

The admin **Usage** page shows each platform ceiling with this month's total. A total at or over the ceiling, or an unreadable total, is shown in red.

## 3. Monthly bill formula

```
monthly cost ≈ Supabase plan + overages(db GB, storage GB, egress GB, MAU)
             + HelloDeploy plan
             + Resend plan (if above the free quota)
             + OCR calls × (avg input tokens × input price + avg output tokens × output price)
             + AI questions × (intent call + explanation call token cost)
```

The ceilings make the last two terms bounded regardless of user count:

```
max provider spend = OCR_PLATFORM_MONTHLY_LIMIT × worst-case OCR call cost
                   + AI_PLATFORM_MONTHLY_LIMIT × worst-case question cost
```

Worst case per OCR call is one page image or PDF in, at most 8,192 tokens out, times at most three attempts. Worst case per assistant question is two calls with the token limits in `lib/ai/model.ts`.

| Input the owner must confirm | Where to read it | Value |
| --- | --- | --- |
| Supabase plan and overage prices | Supabase pricing page and billing dashboard | _owner_ |
| HelloDeploy plan | HelloDeploy account | _owner_ |
| Resend plan and daily/monthly quota | Resend dashboard | _owner_ |
| Anthropic price for `OCR_MODEL` and the assistant models | Anthropic pricing page | _owner_ |
| Approved monthly provider budget | Owner decision | _owner_; then set both ceilings so the maximum spend stays under it |

## 4. Before turning on OCR or the assistant

1. Confirm the Anthropic key is a project key with a spend limit set in the Anthropic console. This is a second ceiling, independent of the app.
2. Compute the two ceilings from the approved budget with the formula above, and set `OCR_PLATFORM_MONTHLY_LIMIT` and `AI_PLATFORM_MONTHLY_LIMIT`.
3. Turn on the flag on **staging** first, run the document and assistant journeys, and check `/admin/usage` and `/admin/ai`.
4. Only then enable it in production through the manual release (OA-005, OA-009).

## 5. Fail-safe behaviour

* Metering read fails: the per-user and platform checks refuse the call. They never treat an unreadable count as zero.
* Metering write fails after a provider call: the user's action still completes, and the failure is logged at error level. That call is not counted.
* Provider down or slow: bounded by the timeouts above. The document stays uploaded and manual entry is always available.
* Ledger problem: `financial_writes_enabled` off freezes every financial write (including budgets and goals) while reads continue.
* Maintenance: the `MAINTENANCE_MODE` environment variable, which does not depend on the database being healthy.

Backups, restore drills, monitoring and the incident playbook are in `docs/DEPLOYMENT.md` and `docs/SUPPORT-RUNBOOK.md`. The restore drill and alert routing remain owner actions (`to do/OWNER-ACTIONS.md`).
