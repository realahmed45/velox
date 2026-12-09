# VELOX — local lead finder

A user types a niche and a city ("dentists in Dubai") and gets a table of local businesses with contact
details and sales flags. Free plan with locked columns, paid plans at $8, $20 and $40 a month, payments
through Creem.io. The product plan is in [CLAUDE.md](CLAUDE.md).

## What is built

| Phase | What | Status |
|---|---|---|
| 1 | Database, sign-in, plans and limits, job queue, admin | Built and tested |
| 2 | Search with Google Places, cache, blurred locked columns, cost guard | Built. Tested with made-up places; not yet run against real Google |
| 3 | Creem checkout, webhooks, billing page, one-click cancel | Built. Tested with signed sample events; not yet run against Creem test mode |
| 4 | Website checks: emails, WhatsApp, socials, tech, speed, Meta Pixel, email domain check | Built and tested on sample sites |
| 5 | CSV, white-label CSV, Google Sheets, GoHighLevel and generic webhooks, API key | Built. Google Sheets not yet run against real Google |
| 6 | Landing page with preview search, SEO lead pages, comparison pages, referral links, legal pages | Built |

Different from CLAUDE.md, on purpose:

- Websites are read with a plain HTTP request and an HTML parser, not a headless browser. It is much lighter
  to host. Sites that only show their content through JavaScript give fewer details.
- "Runs Meta ads" means the Meta Pixel was found on the website. The Meta Ad Library is not queried.
- Site speed is a rough score from the server's response time, not a full page-load test.
- Referral rewards are recorded and listed in /admin; the free month itself is given by hand.
- Sub-workspaces are not built. Workspaces have members, seats and white-label branding.
- In the plan list but not built yet (the pricing table marks them "coming soon"): decision-maker names,
  HubSpot, saved searches with weekly alerts, new-business flag, client reports, priority data refresh.
- Creem spells the event `subscription.canceled` (one L); the code follows Creem.

## What is where

- `apps/web` — website and app (Next.js). Public: `/`, `/try/…`, `/leads/…`, `/vs/…`, `/remove-my-business`,
  `/terms`, `/privacy`, `/bot`. App: `/search`, `/searches`, `/exports`, `/integrations`, `/billing`, `/workspace`.
  Owner only: `/admin`.
- `apps/worker` — runs background jobs (searches and website checks) from the `Job` table.
- `packages/core` — shared code:
  - `config/plans.ts` — every price, limit and column per plan. Change plans here only.
  - `usage.ts` — `enforcePlan`, `startSearch`: the server-side limits.
  - `places.ts`, `search.ts` — Google Places, cache and cost guard.
  - `enrich/` — website checks. `leads.ts` — rows per plan, locked columns, CSV.
  - `billing.ts`, `creem.ts` — Creem checkout and webhook events.
  - `integrations.ts`, `account.ts` — webhooks, Sheets, API key, workspace, referrals.
  - `prisma/schema.prisma` — the database.

## Go live

1. **Database.** Create a Postgres database at Neon or Supabase and copy its connection string.
2. **Host.** Render runs the worker (and a copy of the website); Vercel serves velox.click. Both need the
   same settings from step 3, because both read the same database.
   - Render web service: build `npm install --include=dev && npm run build`, start `node server.js`
     (updates the database tables, then starts website and worker), health check path `/api/health`.
   - Vercel: import the repository and leave the root directory as the repository root.
     [vercel.json](vercel.json) sets the framework, build command and output folder.
   - Running only on Render also works: point the domain at Render and skip Vercel.
3. **Settings.** Add the names from [.env.example](.env.example) under Environment. `npm run gen-secrets`
   prints values for `AUTH_SECRET` and `ENCRYPTION_KEY`.
4. **Resend.** Verify the velox.click domain, create an API key. Without it nobody can sign in.
5. **Google Places.** Enable "Places API (New)", create a key, and set a daily quota in Google Cloud as a second safety net.
6. **Creem.** Create the seven products (see `.env.example`), paste their ids, add the webhook
   `https://velox.click/api/webhooks/creem` and paste its secret. Start with a test key (`creem_test_…`):
   buy a plan with a test card and check that /billing shows the new plan and /admin lists the event.
7. **Domain.** Point velox.click at the Render service and set `APP_URL=https://velox.click`.
8. Sign in with the email in `ADMIN_EMAIL` and open `/admin`.

## Run it on your computer

```
npm install
npm run dev:db               # local Postgres in ./.devdb (keep this window open)
node scripts/setup-env.mjs   # adds local settings to .env
npm run db:deploy            # creates the tables
npm run dev                  # site on http://localhost:3000 plus the worker
```

Without `RESEND_API_KEY` the sign-in link is printed in the terminal. Add `PLACES_MOCK=1` to `.env` to try
searches without a Google key.

## Checks

```
npm run typecheck
npm test          # rules that need no database: plans, website reader, robots.txt, CSV
npm run smoke     # limits, search, cache, cost guard, website checks, Creem events, integrations (needs the database)
```

Browser test of the whole flow (see the top of `scripts/e2e.mjs` for the test-mode settings the server needs):

```
node --env-file=.env scripts/e2e.mjs http://localhost:3100 <server log file>
```

## Everyday tasks

- **A business asks to be removed:** /admin → Removal requests → "Hide". Promise on the site: within 48 hours.
- **Give a referral reward:** /admin → Referral rewards owed → give the free month, then "Mark as given".
- **Change a user's plan by hand:** /admin → Users → Change plan.
- **Google costs:** /admin shows today's estimated spend against `MAX_DAILY_PLACES_SPEND_USD`.
- **Change a price or limit:** `packages/core/src/config/plans.ts`, and the matching product price in Creem.
