<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# HelloPera agent mandate

Autonomous work on this repository follows [AGENT-INSTRUCTIONS.md](AGENT-INSTRUCTIONS.md). The backlog and its current statuses are in `to do/02-prioritized-backlog.md` (December status table), decisions are in `to do/DECISION-LOG.md`, and owner-only steps are in `to do/OWNER-ACTIONS.md`.

- The local `.env` targets the **production** Supabase project. Never run `npm run db:migrate`, write tests or fixtures with it. New migrations go to PGlite (`npm run test:db`) and the `hellopera-staging` project only. Production receives them through the manual release workflow.
- Use Node 22 (`source ~/.nvm/nvm.sh && nvm use 22`).
