# VELOX — SaaS Exit outreach system

VELOX replaces a marketing agency's per-seat SaaS tools with open-source software that VELOX hosts and
maintains. This repo is the private system that finds suitable agencies, researches each one from public
information, estimates its software bill, and sends a different, personalised email to each.
The full plan is in [BRIEFING.md](BRIEFING.md).

```
apps/web        Next.js dashboard (/admin) and API routes
apps/worker     Background jobs (MongoDB-backed queue)
packages/core   Shared: models, business rules, price-data import, Gmail accounts, queue
data            The two research CSV files (see data/README.md)
legacy          The earlier "AI visibility" build, parked. Not compiled. Parts are reused phase by phase.
```

## Build status

| Phase | What | Status |
|---|---|---|
| 1 | Foundation: models, job queue, dashboard login, price-data import | built |
| 2 | Research engine: find agencies, headcount, tool detection, cost estimate, qualify | next |
| 3 | Email writer: drafts, follow-ups, one-page PDF estimate, approve / edit | later |
| 4 | Sending + inbox: 6 Gmail accounts, rules, replies, unsubscribe, daily report | later |
| 5 | Go live | later |

## Run it locally

Requires Node 20+ and MongoDB (a free Atlas cluster is fine; `npm run dev:db` starts a throwaway local one).

```bash
npm install
cp .env.example .env          # fill in at least MONGODB_URI and ADMIN_EMAIL
npm run gen-secrets           # → SESSION_SECRET and ENCRYPTION_KEY
npm run hash-password -- "choose a long admin password"   # → ADMIN_PASSWORD_HASH
npm run dev                   # dashboard on http://localhost:3000/admin + worker
```

Then load the price data: put the two CSV files in [data/](data/README.md) and run `npm run import-data`, or use
the **Import price data** button on the Today page.

Checks:

```bash
npm test          # unit tests: CSV reader, fee rule, send window, ramp-up
npm run smoke     # models, queue and import on a throwaway database, using made-up sample rows
npm run typecheck
```

## Rules that are enforced in code

They live in [packages/core/src/config/index.ts](packages/core/src/config/index.ts) and are shown on the
dashboard's Settings page: target size 40–80 staff (skip under 30 or over 120), qualify at about $1,500/month
replaceable, fee 25% with a $399 minimum, ramp-up 5 → 10 → 18 emails a day per account with a hard cap of 20,
8–15 minutes between sends, follow-ups after 4 then 6 business days, no re-contact within 90 days.
