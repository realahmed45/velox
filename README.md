# VELOX — AI Visibility Agency

One app that gets local businesses recommended by AI assistants. It has a shared scanner engine and four parts:
the public website (velox.click), the outreach system, the delivery system and the client portal.
The full specification is in [VELOX_BUILD_SPEC.md](VELOX_BUILD_SPEC.md).

```
apps/web        Next.js: public site, client portal (/portal), admin dashboard (/admin), API routes
apps/worker     Background jobs: scans, lead finding, sending, inbox polling, PDF reports, schedules
packages/core   Shared: Mongoose models, scanner engine, AI providers, outreach + delivery logic, config
```

## Run it locally

Requires Node 20+ and a MongoDB database (a free MongoDB Atlas cluster is fine).

```bash
npm install
cp .env.example .env          # then fill in at least MONGODB_URI
npm run gen-secrets           # prints SESSION_SECRET and ENCRYPTION_KEY → paste into .env
npm run hash-password -- "choose a long admin password"   # → paste into .env as ADMIN_PASSWORD_HASH
npm run dev                   # web on http://localhost:3000 + worker
```

For local work set `APP_URL=http://localhost:3000`.

**No API keys yet?** Set `SCAN_MOCK=1` in `.env`. Every AI engine, the email writer and the reply classifier
then return fake answers, so you can click through the whole product (free scan, admin, portal) for free.
In this mode outreach emails are not really sent and inboxes are not read. Remove it before going live.

Checks:

```bash
npm test          # unit tests: matching, scoring, send window, ramp-up, email extraction
npm run smoke     # end-to-end run on a throwaway in-memory database with mock AI (writes sample PDFs to tmp-smoke/)
npm run typecheck
```

## Deploy on Render

1. Push this repo to GitHub.
2. Render dashboard → **New → Blueprint** → select the repo and branch. [render.yaml](render.yaml) creates
   `velox-web` (web service), `velox-worker` (background worker) and the `velox-env` environment group.
3. Open **Environment Groups → velox-env** and add the secrets from the table below (the group editor accepts a
   pasted `.env` block). Both services pick them up and redeploy.
4. `velox-web` → **Settings → Custom Domains** → add `velox.click` and `www.velox.click`, then set the DNS records
   Render shows at your domain registrar.
5. Open `https://velox.click/admin`, log in, and open **Setup check** → **Run all checks**. It makes one small real
   request to every service (database, worker, each AI engine, Resend, Creem, Google Places, each Gmail account)
   and shows what works, what does not, and how to fix it. Run it again after every change to the environment.

Both services need a paid instance type (Starter). The free web tier sleeps after inactivity, which breaks
Creem webhooks, and Render has no free background workers.

**MongoDB Atlas:** create the cluster in a region near the Render region (Frankfurt by default), create a database
user, and under **Network Access** allow `0.0.0.0/0` (Render's outbound IPs are not fixed on Starter).
**Backups:** the free Atlas tier has no automatic backups. Use M10+ with cloud backups enabled, or schedule
`mongodump` yourself. Report PDFs are stored inside MongoDB, so a database backup covers them too.

## Environment variables

| Variable | What it is | Where to get it |
|---|---|---|
| `MONGODB_URI` | Database connection string | MongoDB Atlas → Connect → Drivers |
| `APP_URL` | Public URL, no trailing slash | `https://velox.click` |
| `ADMIN_EMAIL` | Admin login + where alerts and the daily report go | your email |
| `ADMIN_PASSWORD_HASH` | bcrypt hash of the admin password | `npm run hash-password -- "password"` |
| `SESSION_SECRET` | Signs login cookies and unsubscribe links | `npm run gen-secrets` |
| `ENCRYPTION_KEY` | Encrypts stored Gmail app passwords. **Never change it** after adding accounts | `npm run gen-secrets` |
| `OPENAI_API_KEY`, `OPENAI_SCAN_MODEL` | ChatGPT engine (Responses API + web search) | platform.openai.com |
| `GEMINI_API_KEY`, `GEMINI_SCAN_MODEL`, `GEMINI_WRITER_MODEL` | Gemini engine + the writer/classifier/extractor | aistudio.google.com |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_SCAN_MODEL` | Claude engine (web search tool) | console.anthropic.com |
| `PERPLEXITY_API_KEY`, `PERPLEXITY_SCAN_MODEL` | Perplexity engine | perplexity.ai → API |
| `XAI_API_KEY`, `XAI_SCAN_MODEL` | Grok engine (web search tool) | console.x.ai |
| `GOOGLE_PLACES_API_KEY` | Lead finding | Google Cloud → enable **Places API (New)** → create an API key restricted to it |
| `RESEND_API_KEY`, `RESEND_FROM` | Reports, magic links, admin alerts | resend.com → verify the `velox.click` domain first |
| `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET` | Payments | creem.io → Developers |
| `CREEM_PRODUCT_AUDIT`, `CREEM_PRODUCT_STARTER`, `CREEM_PRODUCT_GROWTH` | Product ids (`prod_…`) | see "Creem setup" |
| `CREEM_FOUNDING_DISCOUNT_CODE` | Optional. Applied automatically to Starter checkouts | see "Creem setup" |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Bot protection on the free scan | Cloudflare → Turnstile → add widget for velox.click |
| `CAL_BOOKING_URL` | Booking link shown in emails and on the site | cal.com |
| `BUSINESS_POSTAL_ADDRESS` | Printed in every outreach email footer. **Outreach refuses to send without it** | your real postal address |

Model ids are never hard-coded. Pick a current low-cost model with web search support in each provider's console.
An engine with a missing key or model is skipped (shown as "not configured" on the admin Today page) and the
scan carries on with the others. The Gemini writer model is required for real scans, because it extracts
which businesses each answer recommended.

## Gmail outreach accounts

For each of the 6 Gmail accounts:

1. Turn on **2-Step Verification** (Google Account → Security).
2. Create an **App Password** at https://myaccount.google.com/apppasswords (name it "VELOX").
3. In Gmail → Settings → Forwarding and POP/IMAP, make sure **IMAP is enabled**.
4. Admin → **Email accounts** → Add account: address, display name (`Ahmed | VELOX`), the 16-character app password.
   The app tests SMTP and IMAP before saving, and stores the password encrypted (AES-256-GCM).

Sending rules are enforced in code: ramp-up 5 → 10 → 18 emails/day per account (hard maximum 20), Monday to
Friday 9:00–17:00 in the campaign's timezone, 8–15 minutes between sends per account, round-robin rotation,
auto-pause on bounces or SMTP errors (resume manually), and a global **Pause all sending** switch.

## Creem setup

1. Create three products: **AI Visibility Audit** ($49, one-time), **Starter** ($99/month), **Growth** ($199/month).
   Copy each product id into the matching `CREEM_PRODUCT_*` variable.
2. Developers → **Webhooks** → add `https://velox.click/api/webhooks/creem` and copy the signing secret into
   `CREEM_WEBHOOK_SECRET`.
3. Founding offer (optional): create a discount code that takes $50 off the first Starter payment, limited to
   10 redemptions, and put the code in `CREEM_FOUNDING_DISCOUNT_CODE`.
4. Test first with a `creem_test_…` API key: the app switches to Creem's test API automatically.

After a successful payment the webhook creates the client, the task checklist and the portal login, then emails
a welcome link to the onboarding form. Clients can also be added by hand in Admin → Clients.

## Daily routine

1. Open `/admin` → **Today**.
2. Click **Find leads** → **Scan leads** → **Start sending** (or switch Autopilot on).
3. Check **Inbox** for interested replies and answer them yourself. There are no AI auto-replies.
4. Work through client **tasks**.
5. Read the 7pm (Asia/Karachi) daily report email.

## Automatic delivery

When a subscriber finishes onboarding, the baseline scan runs and the worker then writes their **kit**: the
finished text and code for each task (Google Business Profile description, services and Q&A, Bing and Apple
listing details, exact name/address/phone block and listings to fix, schema code, FAQ section, About page,
llms.txt, review request messages, and two content pages a month on Growth). The client is emailed, opens the
portal, copies each item to where it says and presses **I have done this**. Unknown facts are written as
`[ADD: …]`, never invented.

The system cannot log into a client's Google profile or website, so applying the material is the client's step
(or yours, if they give you access). Everything else — writing it, tracking it, weekly re-scans, the monthly
report — is automatic. Admin → Clients → a client → **Write the client's kit again** regenerates it.

## Personal report pages

Every finished scan has a private report page at `/report/<signed link>`: score, competitors, every answer, the
first three fixes and a pay button. The visitor fills in nothing. Only links the app hands out can be opened.

- **Inbox → Send their report**: when a prospect replies "yes", one click sends an editable, pre-written reply
  with their link and makes the PDF copy.
- **Report page (share link)** on any prospect or scan page in the admin: copy it to send by hand.

## Scheduled jobs (worker)

| Job | When |
|---|---|
| Send due outreach emails | every minute |
| Read inboxes: replies, bounces, classification | every 5 minutes |
| Schedule follow-ups (after 3, then 5 more business days) | hourly |
| Weekly client re-scan | Mondays 06:00 UTC |
| Monthly client reports | daily 07:00 UTC (for clients whose anniversary is that day) |
| Daily admin report | 19:00 Asia/Karachi |
| Autopilot (only when switched on) | weekdays, every 3 hours |

## Compliance built in

- Every outreach email has the real sender name, an honest subject, the postal address footer and a working
  one-click unsubscribe link. Unsubscribes, "no" replies and bounces go on the suppression list permanently.
- Only addresses published on the business's own website are used. Addresses are never guessed.
- Plain text only: no tracking pixels, no link shorteners, no fake "Re:" subjects.
- Existing clients, suppressed addresses, anyone contacted in the last 90 days, and a second address at the same
  domain within 30 days are all blocked at send time.
- Delivery tasks carry the hard rules: no fake reviews, no spam posts, no fake listings.
