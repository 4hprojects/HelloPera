# Decision log

Reuse existing equivalent if present. Record material autonomous decisions, not trivial edits.

| ID/date | Related HP | Problem and alternatives | Selected solution and rationale | Financial/security/cost impact | Evidence and rollback |
|---|---|---|---|---|---|
| D-001 / 2026-12-19 | Roadmap | Rewrite versus extend existing project | Extend existing Next.js/Supabase architecture and HP backlog; preserve prior work | Avoid unnecessary migration and risk | Revalidate current architecture at start |
| D-002 / 2026-12-19 | Release | Unrestricted deployment versus staged promotion | Autonomous implementation with manual production promotion and owner-only irreversible actions | Protect financial records and costs | Existing deployment runbook; verify gates |
