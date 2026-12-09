# VELOX — local lead finder

A user types a niche and a city and gets a table of local businesses with contact details and sales flags.
The full plan is in [CLAUDE.md](CLAUDE.md). It is built in six phases.

## Build status

| Phase | What | Status |
|---|---|---|
| 1 | Foundation: database, sign-in, plans, limits, job queue, admin, Creem webhook | **Built** |
| 2 | Search with Google Places, results table, cost guard | Not started |
| 3 | Billing with Creem | Not started |
| 4 | Enrichment (emails, WhatsApp, ads, tech) | Not started |
| 5 | Exports and integrations | Not started |
| 6 | Landing page, SEO pages, referral, deploy | Not started |

## What is where

- `apps/web` — the website and app (Next.js). Pages: `/`, `/login`, `/search`, `/billing`, `/admin`.
- `apps/worker` — runs background jobs from the `Job` table.
- `packages/core` — shared code: `config/plans.ts` (every price and limit), `usage.ts` (`enforcePlan`, `startSearch`),
  `queue.ts` (job queue), `creem.ts` (webhook signature), `prisma/schema.prisma` (database).

## Run it on your computer

```
npm install
npm run dev:db          # local Postgres in ./.devdb (keep this window open)
node scripts/setup-env.mjs   # adds local settings to .env
npm run db:deploy       # creates the tables
npm run dev             # site on http://localhost:3000 plus the worker
```

Without `RESEND_API_KEY`, the sign-in link is printed in the terminal instead of emailed.
Put your own email in `ADMIN_EMAIL` to see `/admin`.

## Checks

```
npm run typecheck
npm test                # plan rules (no database needed)
npm run smoke           # limits, queue and webhook storage against the database
node --env-file=.env scripts/e2e.mjs http://localhost:3100 <server log file>   # browser test of sign-up and the 4th-search block
```

## Changing a plan or a limit

Edit `packages/core/src/config/plans.ts`. The plan table, the usage meters and the server checks all read it.

## Hosting (Phase 6 covers this fully)

One service can run everything: build `npm ci --include=dev && npm run build:all`, start `npm run start:all`,
health check `/api/health`. `build:all` also applies database migrations. Settings are listed in `.env.example`.
