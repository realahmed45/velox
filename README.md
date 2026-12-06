# VELOX — SaaS Exit outreach system

VELOX replaces a marketing agency's per-seat SaaS tools with open-source software that VELOX hosts and
maintains. This repo is the private system that finds suitable agencies, researches each one from public
information, estimates its software bill, and sends a different, personalised email to each.
The full plan is in [BRIEFING.md](BRIEFING.md).

```
apps/web        Next.js dashboard (/admin) and API routes
apps/worker     Background jobs (MongoDB-backed queue)
packages/core   Shared: models, business rules, price-data import, research engine, email writer, sending, inbox, queue
data            The two research CSV files (see data/README.md)
legacy          The earlier "AI visibility" build, parked. Not compiled, no longer needed.
```

## Build status

| Phase | What | Status |
|---|---|---|
| 1 | Foundation: models, job queue, dashboard login, price-data import | built |
| 2 | Research engine: find agencies, headcount, tool detection, cost estimate, qualify | built |
| 3 | Email writer: drafts, follow-ups, one-page PDF estimate, approve / edit | built |
| 4 | Sending + inbox: 6 Gmail accounts, rules, replies, unsubscribe, daily report | built, tested on a test database only (no real Gmail account yet) |
| 5 | Go live | needs keys, accounts and hosting: see "Go live" below |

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

## How emails work (Phases 3 and 4)

1. **Draft.** For every qualified agency Gemini writes a first email from the stored research only: the agency's
   name, tools that were actually found (never the assumed ones), a team-size band and the estimate as a range.
   The code then checks the draft: a product that was not found, a dollar figure that is not in the estimate, a
   link, hype, certainty wording or a wrong length sends it back for a rewrite, and a draft that still fails is
   shown with the problem and is never approved automatically.
2. **Approve.** You read, edit and approve each draft on the agency page (Prospects → an agency → Email).
   "Approve drafts automatically" in Settings skips this step for drafts that pass every check. It is off by default.
3. **Send.** Approved emails are queued and leave Monday to Friday, 9:00 to 17:00 in the agency's own time zone,
   from the Gmail accounts in rotation: 5 a day per account in week 1, 10 in week 2, 18 after that, 8 to 15
   minutes apart. Never to a suppressed address, a client, a personal mailbox, an address contacted in the last
   90 days or a second address at the same agency within 30 days. An account pauses itself on a login or limit
   error, on 3 bounces in a day, or on a bounce rate over 5% in a week. "Pause all sending" stops everything.
4. **Follow up.** After 4 business days of silence, and once more 6 business days later, a short follow-up goes
   out in the same thread from the same account. Any reply stops them.
5. **Replies.** Every 5 minutes the worker reads the inboxes, matches replies to their thread, and sorts them
   (interested, question, not interested, out of office, unsubscribe). "No" and unsubscribe are permanent and
   cover the whole agency. Interested replies and questions are highlighted in the **Inbox** and emailed to you.
   You answer yourself from the Inbox reply box (same thread, same account). Nothing is answered by AI.
6. **The one-page estimate.** When someone asks for it, the PDF is made for you to read (agency page → Make the
   PDF; it is made automatically when a reply is sorted as interested). You attach it from the reply box.
7. **Daily report.** The Daily report page shows today's numbers; the same report is emailed at 19:00 Asia/Karachi.

Every email ends with the footer (postal address, "reply no", unsubscribe link). The public pages are
`/unsubscribe/{token}` and `/privacy`. The privacy text is plain-language and has not been checked by a lawyer.

With `SCAN_MOCK=1` in the environment the system is in test mode: emails are recorded as sent but nothing leaves,
and inboxes are not read.

```bash
npm run drafts -- --limit 10            # write drafts from the command line and print them with the check results
npm run drafts -- --qualify 10          # first qualify by hand up to 10 researched agencies, to try the writer
```

## Go live (Phase 5): what you need to do

1. **Database.** Create a MongoDB Atlas cluster and put its connection string in `MONGODB_URI`.
2. **Hosting.** One Render web service runs everything (public site, dashboard and worker). Build command
   `npm ci --include=dev && npm run build:all`, start command `npm run start:all`, health check path `/api/health`.
   Add the variables of `.env.example` to that one service and point the velox.click domain at it. Set `APP_URL` to
   the public address: unsubscribe links are built from it. The worker runs headless Chromium, so the smallest plan
   may not have enough memory; this has not been tried on Render yet.
3. **Keys.** `GEMINI_API_KEY` + `GEMINI_WRITER_MODEL`, `GOOGLE_PLACES_API_KEY` (without it agencies only come
   from CSV lists), `RESEND_API_KEY` + a verified sender in `RESEND_FROM` (alerts and the daily report),
   `BUSINESS_POSTAL_ADDRESS` (a real postal address; it is in every email).
4. **Do not set `SCAN_MOCK`** in production.
5. **Gmail accounts.** On each of the six accounts switch on 2-Step Verification, create an App Password, and add
   the account on the Email accounts page (the connection is tested when you save). Start with one account and
   send to your own test addresses first.
6. **Price data.** Press Import price data once.
7. **Start.** Create a UK campaign, switch autopilot on, approve the first drafts by hand, and read the Daily
   report for two weeks before raising volume.

Checks:

```bash
npm test          # unit tests: price reader, detection, estimate, headcount, robots.txt, email checks
npm run smoke     # everything from import to send, follow-up, reply, bounce and unsubscribe, on a throwaway database (no network, no real email)
npm run typecheck
```

## Rules that are enforced in code

They live in [packages/core/src/config/index.ts](packages/core/src/config/index.ts) and are shown on the
dashboard's Settings page: target size 40–80 staff (skip under 30 or over 120), qualify at about $1,500/month
replaceable, fee 25% with a $399 minimum, ramp-up 5 → 10 → 18 emails a day per account with a hard cap of 20,
8–15 minutes between sends, follow-ups after 4 then 6 business days, no re-contact within 90 days.
