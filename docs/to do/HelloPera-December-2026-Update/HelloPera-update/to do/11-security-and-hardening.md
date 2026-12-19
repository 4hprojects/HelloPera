# Security and operational hardening

Revalidate HP-002, 008, 013, 015, 025, 027, 030–032, 035–038. Proposed IDs below must be checked for collisions.

## HP-039 privileged database functions
Inventory exposed schemas, grants, views, RPCs, SECURITY DEFINER functions, search_path, owner checks and trigger bindings. Review handle_new_user; restrict unnecessary EXECUTE without breaking signup. Verify anon/authenticated/service roles, ownership and server-side privileged writes. Check user-editable metadata is not used for authorization, storage policies, signed URL expiry, no-store, session revocation, stale sessions and role spoofing. Test with two isolated users and an admin who is not the owner. Evidence: grant/policy inventory, migration and behavioral tests; rerun advisor.

## HP-040–041 authentication and server-only tables
Verify Turnstile token paths for signup/login/reset/deletion, CSP and trusted proxy/origin configuration. Assess leaked password protection and MFA/session controls using supported plan features; record owner action if needed. Document each no-policy table and expected denial; preserve deny-by-default. Verify least-privilege admin, no secrets in client bundles or logs, auth rate limits, CSRF/XSS protections and deletion guards including staged uploads/new tables. Evidence: negative tests, configuration verification and redacted audit output.

## HP-042 database performance
Review 30 missing FK index and 14 unused index findings against actual workload, query plans, locks and statistics age. Add justified indexes via migrations, compare plans/performance; do not drop blindly. Verify pagination, bounded query counts and medium/large staging profiles.

## HP-031/032 resource abuse
Set explicit decoded pixel, input dimensions, MIME/content and file-size limits; avoid repeat decodes; bounded Sharp concurrency/cache, memory budgets, queue/backpressure. Verify direct-to-storage versus proxy upload path and reconcile 8 MB documentation with 25 MiB bucket. Rate limit prepare/finalize/draft and expensive public/export/readiness routes; restrict platform-check appropriately without breaking probes. Implement atomic quotas for bytes/count/hour, abandoned-object cleanup with retry/backoff and no starvation; choose conservative defaults based on measured infrastructure and plan, configurable and documented. Validate UUIDs, signed URLs and cache headers. Test oversized/malformed/decompression-heavy images, burst requests, retry races and quota boundaries in staging; never stress production.

## Release safety
Ensure financial freeze applies to all mutation paths and fails closed where required; admin errors surface honestly, correlate audit events, minimize PII. Verify backup/restore, monitoring, secrets rotation and rollback. Refresh dependency audit including dev/CI dependencies; distinguish advisory evidence from exploitable incidents. Record new advisor evidence and any intentionally accepted findings.
