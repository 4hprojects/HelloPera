# Closed beta plan (HP-060)

Status: **prepared, not started.** Recruitment, consent collection and any elapsed retention figures are owner/external evidence (OA-008). Nothing in this document reports a result.

## Goal

Learn whether HelloPera is useful *every week* to people who manage money across cash, e-wallets, cards and informal loans, not whether people sign up. The deciding signal is day-30 retention among people who recorded a first transaction.

## Who and how many

* 20–50 adults in the Philippines who already track money somehow (notebook, spreadsheet, another app) and use at least one e-wallet.
* Opt-in only, with a short written consent covering what is collected (section 4) and the right to leave and delete at any time.
* No incentives tied to activity: those distort retention.

## Before inviting anyone

1. Production carries every migration (OA-010) and the staging deploy is green (OA-002).
2. Privacy page controller details filled in (OA-007).
3. Leaked-password protection decided (OA-001); origin lock done (OA-004).
4. OCR and the assistant remain off unless OA-005 has been completed, with ceilings set.
5. A feedback channel exists: the `/contact` page, plus one private group chat or email address the owner monitors.

## Script for the first session (30 minutes, recorded only with consent)

1. Sign up and add the accounts you actually use, with today's balances. *Observe: do the Philippine templates fit, and is the opening balance understood?*
2. Record yesterday's three most recent purchases. *Time each from tapping "Add" to "Save". The HP-047 target is under 10 seconds for a typical expense. Report the real median, whatever it is.*
3. Record a GCash cash-in from your bank. *Observe: is it recorded as a transfer?*
4. Record one utang, either owed or lent.
5. Set one budget and one goal.
6. Turn on privacy mode, then off.
7. Open the forecast. *Ask: what does "lowest" mean to you here?*

Ask after each step: "What did you expect to happen?" Record confusion verbatim, without names.

## Weekly metrics (admin → Product metrics)

All come from `product_metrics()`. The definitions sit beside each figure on the admin page and in the migration header. Groups under five show counts only.

| Metric | Question it answers |
| --- | --- |
| Added an account / recorded a transaction | Does onboarding work? |
| Median hours to first transaction | How long until first value? |
| Day-7 and day-30 retention | Is it useful repeatedly? |
| Use budgets / goals / reconciliation / documents | Which features earn their place? |
| Account deletions | Who leaves, and when? Follow up only if they consented to contact. |
| Document reads confirmed | Only once OCR is on: is extraction trustworthy? |

Entry latency comes from session timings (step 2), not from instrumentation.

## Weekly review

* Ten minutes: the metric table, against last week.
* Twenty minutes: feedback themes. Turn each recurring confusion into a backlog item with an HP id.
* Decide one change for the coming week. Change nothing based on fewer than five people.

## Exit criteria (proposed, owner to confirm)

* Day-30 retention among activated users at or above a level the owner chooses before the beta starts. Writing it down first stops the target moving to fit the result.
* No open defect that loses or miscounts money.
* Median entry time measured and recorded.
