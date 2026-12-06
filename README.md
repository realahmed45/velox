# VELOX — SaaS Exit outreach system

VELOX replaces a marketing agency's per-seat SaaS tools with open-source software that VELOX hosts and
maintains. This repo is the private system that finds suitable agencies, researches each one from public
information, estimates its software bill, and sends a different, personalised email to each.
The full plan is in [BRIEFING.md](BRIEFING.md).

```
apps/web        Next.js dashboard (/admin) and API routes
apps/worker     Background jobs (MongoDB-backed queue)
packages/core   Shared: models, business rules, price-data import, research engine, Gmail accounts, queue
data            The two research CSV files (see data/README.md)
legacy          The earlier "AI visibility" build, parked. Not compiled. Parts are reused phase by phase.
```

## Build status

| Phase | What | Status |
|---|---|---|
| 1 | Foundation: models, job queue, dashboard login, price-data import | built |
| 2 | Research engine: find agencies, headcount, tool detection, cost estimate, qualify | built |
| 3 | Email writer: drafts, follow-ups, one-page PDF estimate, approve / edit | next |
| 4 | Sending + inbox: 6 Gmail accounts, rules, replies, unsubscribe, daily report | later |
| 5 | Go live | later |

## Run it locally

Requires Node 20+ and MongoDB (a free Atlas cluster is fine; `npm run dev:db` starts a throwaway local one).

```bash
npm install
cp .env.example .env          # fill in at least MONGODB_URI and ADMIN_EMAIL
npm run gen-secrets           # → SESSION_SECRET and ENCRYPTION_KEY
npm run hash-password -- "choose a long admin password"   # → ADMIN_PASSWORD_HASH
npx playwright install chromium --only-shell   # the browser the worker reads agency websites with
npm run dev                   # dashboard on http://localhost:3000/admin + worker
```

Then load the price data: put the two CSV files in [data/](data/README.md) and run `npm run import-data`, or use
the **Import price data** button on the Today page.

## How research works (Phase 2)

1. **Campaigns** page: pick a country and its cities. With autopilot on, the worker searches Google Places for
   "marketing agency in {city}" and "digital agency in {city}", one search at a time, and saves one agency per
   domain. Lists collected by hand can be imported as CSV. Nothing is scraped from Clutch or LinkedIn.
2. For each agency the worker reads public information only, politely (robots.txt respected, one request every
   1 to 1.5 seconds): DNS records (TXT, SPF, MX, DKIM, a few subdomains with a wildcard check) and up to eight
   pages of the website in headless Chromium (home, team, about, careers, three job posts, contact).
3. Headcount comes from the agency's own words ("a team of 60"), a team page listing at least 15 people, or
   a size band typed in by hand. Gemini is a second reader; what it says only counts when the quote is on the page.
4. Tools are matched against the detection columns of the price file. Every finding keeps its evidence and is
   marked confirmed or likely. The bill is estimated as a low / middle / high range; tools almost every agency
   has (project management, time tracking) are added as "assumed" when none is found, and labelled so.
5. The agency is qualified when the replaceable bill is about $1,500 a month or more, otherwise skipped with
   the reason. The **Prospects** page shows each agency with its evidence, estimate and decision, and lets you
   correct the headcount or overrule the decision.

The Campaigns page shows measured results per country and city (found, researched, qualified, qualify rate,
average replaceable bill), which is what to choose the next campaign by.

Useful commands:

```bash
npm run research -- --import data/agencies_uk_starter.csv --limit 10   # research from the command line
npm run peek -- example.co.uk     # show what the engine sees on one website, saving nothing
npm run reset-research            # put every agency back to "new"
```

Checks:

```bash
npm test          # unit tests: CSV and price reader, detection, estimate, headcount, robots.txt, send rules
npm run smoke     # the pipeline from import to decision on a throwaway database (no network)
npm run typecheck
```

## Rules that are enforced in code

They live in [packages/core/src/config/index.ts](packages/core/src/config/index.ts) and are shown on the
dashboard's Settings page: target size 40–80 staff (skip under 30 or over 120), qualify at about $1,500/month
replaceable, fee 25% with a $399 minimum, ramp-up 5 → 10 → 18 emails a day per account with a hard cap of 20,
8–15 minutes between sends, follow-ups after 4 then 6 business days, no re-contact within 90 days.
