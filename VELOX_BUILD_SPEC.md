# VELOX — AI Visibility Agency: Full Build Spec

> **For the coding agent:** This document is the single source of truth for building the VELOX system.
> Build it **phase by phase** (see Section 12). After each phase, stop, summarise what was built, list anything you could not do, and wait for confirmation before starting the next phase.
> Where this spec names an external API, **check that provider's current docs** for exact model IDs, tool names and request formats. Never hard-code model IDs: always read them from environment variables.

---

## 1. What VELOX is

VELOX (velox.click) is an agency that gets local businesses **recommended by AI assistants**: ChatGPT, Gemini, Claude, Perplexity, Grok, Microsoft Copilot and Meta AI.

When someone asks an AI *"best dentist in Manchester"*, VELOX makes sure the client's business is in the answer.

The system has **one shared engine + four parts**:

| Part | Who sees it | Job |
|---|---|---|
| **A. Scanner engine** | Internal (shared) | Asks AI tools buyer questions, records which businesses get recommended, computes a visibility score |
| **B. Website (velox.click)** | Public | Explains the service, runs a free scan, takes payments, hosts the client portal |
| **C. Outreach system** | Admin only | Finds businesses, scans them, emails the ones AI doesn't recommend, tracks replies |
| **D. Delivery system** | Admin + clients | Onboards paying clients, task checklists, weekly re-scans, monthly reports |

It is **one app**: one database, one codebase, a public side and a private admin side.

---

## 2. Pricing (show on website, configure in payment provider)

| Plan | Price | Includes |
|---|---|---|
| **Free AI Scan** | $0 | Score across 5 AI tools, top 3 competitors AI recommends instead. Full report emailed after email capture. |
| **AI Visibility Audit** | **$49 one-time** | 30 buyer questions × all tracked AI tools, competitor breakdown, prioritised fix list (PDF), 15-min walkthrough video |
| **Starter** | **$99/month** | 1 location, 5 AI tools tracked weekly, foundation fixes (Google/Bing/Apple profiles, schema, directory consistency), review request automation, monthly report |
| **Growth** | **$199/month** | Up to 3 locations, everything in Starter + 2 AI-optimised content pages/month, citation building on niche directories and lists, bi-weekly report |

- **Founding offer (website banner):** first 10 clients get month 1 of Starter for $49.
- No long contracts: cancel anytime.
- Prices must live in config (`/packages/core/config/pricing.ts`), not hard-coded in components.

---

## 3. Tech stack

- **Monorepo:** npm workspaces
- **Web app:** Next.js (App Router) + TypeScript + Tailwind CSS
- **Database:** MongoDB Atlas + Mongoose
- **Worker:** separate Node.js + TypeScript process for long-running/background jobs
- **Job queue:** simple MongoDB-backed queue (`jobs` collection with locking). No Redis needed.
- **Email (transactional: reports, magic links):** Resend
- **Email (outreach):** Nodemailer (SMTP) + ImapFlow (IMAP) using **Gmail App Passwords** (accounts must have 2-Step Verification on)
- **AI writing/classification:** Gemini API
- **Payments:** Creem (Stripe is unavailable for Pakistan merchants), webhooks into the app
- **PDF reports:** `@react-pdf/renderer`
- **Charts:** Recharts
- **Bot protection on free scan:** Cloudflare Turnstile
- **Hosting:** Render (1 web service, 1 background worker) + MongoDB Atlas

### Folder structure

```
velox/
├── apps/
│   ├── web/                 # Next.js: public site, client portal, admin dashboard, API routes
│   └── worker/              # Background jobs: scans, lead finding, sending, inbox polling, reports
├── packages/
│   └── core/                # Shared: Mongoose models, scanner engine, AI providers, config, utils
├── .env.example
├── package.json             # workspaces
└── VELOX_BUILD_SPEC.md
```

---

## 4. Environment variables (`.env.example`)

```bash
# Database
MONGODB_URI=

# App
APP_URL=https://velox.click
ADMIN_EMAIL=relahmedali4@gmail.com
ADMIN_PASSWORD_HASH=            # bcrypt hash; admin login
SESSION_SECRET=
ENCRYPTION_KEY=                 # 32-byte hex; encrypts stored app passwords (AES-256-GCM)

# AI engines used by the scanner (web-search-enabled variants)
OPENAI_API_KEY=
OPENAI_SCAN_MODEL=              # current low-cost model that supports the web_search tool
GEMINI_API_KEY=
GEMINI_SCAN_MODEL=              # current Flash-class model with Google Search grounding
GEMINI_WRITER_MODEL=            # model for writing emails / classifying replies
ANTHROPIC_API_KEY=
ANTHROPIC_SCAN_MODEL=           # current Haiku/Sonnet-class model with the web search tool
PERPLEXITY_API_KEY=
PERPLEXITY_SCAN_MODEL=          # current Sonar model
XAI_API_KEY=
XAI_SCAN_MODEL=                 # current Grok model with web search

# Lead finding
GOOGLE_PLACES_API_KEY=          # Places API (New): Text Search

# Transactional email
RESEND_API_KEY=
RESEND_FROM=VELOX <hello@velox.click>

# Payments
CREEM_API_KEY=
CREEM_WEBHOOK_SECRET=
CREEM_PRODUCT_AUDIT=
CREEM_PRODUCT_STARTER=
CREEM_PRODUCT_GROWTH=

# Free scan protection
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=

# Booking link
CAL_BOOKING_URL=                # Cal.com link for walkthrough calls

# Compliance footer for outreach emails
BUSINESS_POSTAL_ADDRESS=        # required in every cold email footer (CAN-SPAM)
```

---

## 5. Data models (`packages/core/models`)

All models get `createdAt` / `updatedAt` timestamps.

**Business** (any business we know about: prospect or client)
- `name`, `normalizedName` (lowercase, no punctuation; unique index with `domain`)
- `domain`, `website`, `phone`, `address`, `city`, `country`, `niche` (e.g. "dentist"), `googlePlaceId` (unique, sparse)
- `emails: [{ address, source: 'website'|'manual', verifiedMx: boolean }]`
- `rating`, `reviewCount`
- `latestScore` (0–100), `latestScanId`

**ScanQuery** (a reusable buyer question template)
- `niche`, `template` (e.g. `"What is the best {niche} in {city}?"`), `active`

**Scan** (one full scan of one business)
- `businessId`, `type: 'free'|'outreach'|'audit'|'weekly'`
- `queries: [string]` (rendered questions), `engines: [string]`
- `results: [{ engine, query, answerText, citations: [url], recommended: [{ name, domain?, rank }], targetMentioned: boolean, targetRank: number|null, error? }]`
- `score` (0–100), `competitors: [{ name, domain?, mentions }]` (top recommended businesses that aren't the target)
- `costUsd`, `status: 'queued'|'running'|'done'|'failed'`

**Prospect** (outreach pipeline entry: one per business)
- `businessId`, `campaignId`, `email`
- `status: 'new'|'scanned'|'qualified'|'skipped'|'queued'|'contacted'|'followed_up'|'replied'|'interested'|'not_interested'|'unsubscribed'|'bounced'|'converted'`
- `skipReason?` (e.g. "already visible", "no email")
- `lastContactAt`, `followUpCount`

**Campaign**
- `name`, `niche`, `city`, `country`, `timezone` (IANA, for send windows), `active`, `dailyLimit`

**EmailAccount** (the outreach Gmail accounts)
- `address`, `displayName` (e.g. "Ahmed | VELOX"), `appPasswordEncrypted`
- `startedAt` (for ramp-up), `sentToday`, `lastSentAt`, `status: 'active'|'paused'|'error'`, `pausedReason?`
- `bounceCount7d`, `replyCount7d`

**OutboundEmail**
- `prospectId`, `emailAccountId`, `step: 0|1|2` (0 = first email, 1–2 = follow-ups)
- `subject`, `bodyText`, `messageId`, `threadKey`
- `status: 'scheduled'|'sent'|'failed'|'bounced'`, `scheduledFor`, `sentAt`

**InboundReply**
- `prospectId`, `emailAccountId`, `fromAddress`, `subject`, `bodyText`, `receivedAt`, `inReplyTo`
- `classification: 'interested'|'question'|'not_interested'|'out_of_office'|'unsubscribe'|'bounce'|'other'`
- `aiSummary`, `handled: boolean`

**Suppression** (never email again)
- `email` (unique), `domain?`, `reason: 'unsubscribe'|'bounce'|'manual'|'client'`

**Lead** (inbound from website free scan)
- `businessId`, `name`, `email`, `scanId`, `source: 'free_scan'|'contact_form'`, `status: 'new'|'contacted'|'won'|'lost'`

**Client**
- `businessId`, `contactName`, `email`, `plan: 'audit'|'starter'|'growth'`, `status: 'onboarding'|'active'|'paused'|'cancelled'`
- `locations: [{ city, address }]`, `services: [string]`, `targetQueries: [string]`
- `creemCustomerId`, `creemSubscriptionId`, `startedAt`
- `onboarding: { websiteUrl, cmsType, googleProfileAccess: boolean, notes }`

**Task** (delivery checklist item)
- `clientId`, `templateKey`, `title`, `description`, `category: 'foundation'|'website'|'citations'|'reviews'|'content'`
- `status: 'todo'|'in_progress'|'done'|'blocked'`, `dueDate`, `completedAt`, `proofUrl?`, `notes?`

**Report**
- `clientId`, `periodStart`, `periodEnd`, `scoreStart`, `scoreEnd`, `tasksCompleted: [taskId]`, `pdfUrl`, `sentAt`

**User** (portal login)
- `email`, `role: 'admin'|'client'`, `clientId?`, `magicLinkTokenHash?`, `magicLinkExpiresAt?`

**Job** (queue)
- `type`, `payload`, `status: 'pending'|'running'|'done'|'failed'`, `runAt`, `lockedAt`, `lockedBy`, `attempts`, `lastError`

**DailyReport**: snapshot of each day's stats for the admin dashboard.

---

## 6. Part A: Scanner engine (`packages/core/scanner`)

### 6.1 Engines

Create one provider module per engine, all implementing:

```ts
interface ScanEngine {
  id: 'chatgpt' | 'gemini' | 'claude' | 'perplexity' | 'grok';
  label: string;
  ask(query: string): Promise<{ answerText: string; citations: string[]; costUsd: number }>;
}
```

| Engine id | Provider | Notes |
|---|---|---|
| `chatgpt` | OpenAI Responses API **with web search tool enabled** | Without web search, answers come from old training data, which isn't useful |
| `gemini` | Gemini API **with Google Search grounding** | Read citations from grounding metadata |
| `claude` | Anthropic Messages API **with the web search tool** | Read citations from search result blocks |
| `perplexity` | Perplexity Sonar API | Search is built in; citations returned |
| `grok` | xAI API **with its web search tool** | Check current xAI docs for the search tool format |

**Microsoft Copilot and Meta AI** have no suitable public API. Handle them as **manual spot-checks**: the admin dashboard has a "Manual check" form where the operator pastes the answer text for a query; it's stored as a normal `result` with `engine: 'copilot'|'meta_ai'` and `source: 'manual'`. Website copy says: *"We track ChatGPT, Gemini, Claude, Perplexity and Grok automatically, and spot-check Copilot and Meta AI."*

Every engine call:
- 30s timeout, 2 retries with backoff, never crash the whole scan if one engine fails (store `error`)
- Logs `costUsd` (estimate from token usage × price table in config)
- Respects a per-engine concurrency limit (config; default 3)

### 6.2 Query generation

For a business with `niche` + `city`:
- Use active `ScanQuery` templates for the niche; if none exist, fall back to defaults:
  - `What is the best {niche} in {city}?`
  - `Can you recommend a good {niche} in {city}?`
  - `Top rated {niche} near {city} — who should I go to?`
  - `I need a {niche} in {city}. Which ones have the best reviews?`
  - `Which {niche} in {city} would you recommend for a family?`
- **Free scan:** 3 queries × 5 engines = 15 calls
- **Outreach scan:** 2 queries × 3 engines (chatgpt, gemini, perplexity) = 6 calls (keeps cost low across hundreds of businesses)
- **Audit / weekly client scan:** up to 30 queries (client's `targetQueries` + templates) × 5 engines

### 6.3 Extracting who was recommended

For each answer, call Gemini (writer model) with this prompt and force JSON output:

```
You extract business recommendations from an AI assistant's answer.
Return JSON only: {"recommended":[{"name":string,"domain":string|null,"rank":number}]}
- Include only specific businesses that the answer recommends or lists.
- rank = order of appearance starting at 1.
- Do not invent businesses. If none, return {"recommended":[]}.
ANSWER:
"""{answerText}"""
CITATIONS: {citations}
```

### 6.4 Is the target business mentioned?

`targetMentioned = true` if ANY of:
- a recommended item's normalized name fuzzy-matches the business's `normalizedName` (token-set similarity ≥ 0.85, ignore generic words like "dental", "clinic", "ltd", "the")
- a recommended item's domain equals the business domain
- the business domain appears in `citations`

### 6.5 Score

```
score = round(100 × (number of (query, engine) results with targetMentioned) / (total successful results))
```

Bonus detail stored but not in the score: average `targetRank` when mentioned.

`competitors` = recommended businesses aggregated across all results (excluding the target), sorted by mention count, top 10.

### 6.6 Cost guardrails
- Config: `MAX_DAILY_SCAN_SPEND_USD` (default 3). The worker stops queuing outreach scans for the day when this is reached, and shows it on the dashboard.
- Cache: identical `(engine, query)` within 24h → reuse the stored answer (most outreach businesses in one city share the same queries, so **scan the city once, then match every business against the cached answers**). This is the main cost saver: one city-level scan covers every business in that niche + city.

---

## 7. Part B: Website (velox.click)

Keep the existing VELOX brand: **sharp edges, charcoal + gold, premium feel**. Fully responsive, fast (Lighthouse ≥ 90), proper SEO metadata, `Organization` + `ProfessionalService` schema markup on the homepage (we sell AI visibility, so our own site must be a good example), and `sitemap.xml`, `robots.txt`, `llms.txt`.

### 7.1 Pages

| Route | Purpose |
|---|---|
| `/` | Homepage (sections below) |
| `/scan` | Free scan tool (also embedded in homepage hero) |
| `/scan/[id]` | Scan result page (score + top competitors; full report gated by email) |
| `/pricing` | Plans + FAQ |
| `/how-it-works` | Process detail |
| `/for/[niche]` | Niche landing pages (start with `dentists`, `clinics`, `lawyers`, `real-estate`) |
| `/blog` | MDX posts, e.g. "Who ChatGPT recommends for best dentist in Manchester" |
| `/portal` | Client portal (magic-link login) |
| `/admin` | Admin dashboard (password login) |
| `/privacy`, `/terms` | Legal |
| `/unsubscribe/[token]` | One-click unsubscribe for outreach emails |

### 7.2 Homepage sections and copy

1. **Hero**
   - H1: **"Is AI recommending your competitors instead of you?"**
   - Sub: "Customers now ask ChatGPT, Gemini and Perplexity who to choose. VELOX makes sure the answer is you."
   - Free scan form inline: Business name · City · Service type → **"Run my free AI scan"**
   - Under the form: "Free. Takes 30 seconds. No card needed."
2. **The shift:** "Search changed. Your marketing didn't." Three stats-style cards: *People ask AI, not Google* / *AI names 3–5 businesses, not 10 blue links* / *If you're not named, you're invisible.*
3. **Live example:** an anonymised real scan: "We asked 5 AI tools for the best dentist in [City]. Clinic A was named 9 times. The clinic down the road: 0." Show a screenshot-style card.
4. **How it works:** 3 steps: **Scan** (we test what AI says about you) → **Fix** (we fix the signals AI trusts: profiles, reviews, listings, website structure) → **Get recommended** (we track your score every week).
5. **AI tools we cover:** the 7 names as clean text badges (no copied logos): ChatGPT · Gemini · Claude · Perplexity · Grok · Copilot · Meta AI.
6. **What we do:** a grid of 6: Google, Bing & Apple business profiles · Website schema & FAQ structure · Directory & citation building · Review generation · AI-optimised content · Weekly visibility tracking.
7. **Pricing:** the 4 plans from Section 2, founding offer banner.
8. **FAQ:** "Can you guarantee #1?" → *No one honestly can. AI answers change. We guarantee transparent work and weekly measurement, and most businesses see their score rise within 60 days.* · "How is this different from SEO?" · "Which businesses is this for?" · "Do I need to change my website?" · "How do I cancel?"
9. **Final CTA:** "See what AI says about your business." + scan form again.
10. **Footer:** WhatsApp button (keep existing), email, privacy, terms.

### 7.3 Free scan flow

1. User submits name + city + service (+ optional website). Turnstile check. Rate limit: 3 scans per IP per day, 20 site-wide per hour (config).
2. API creates `Business` (or matches existing) + `Scan(type='free')` + queues a job → returns `scanId`.
3. `/scan/[id]` polls status (every 2s), with a progress UI ("Asking ChatGPT… Asking Gemini…").
4. Result page shows: **score gauge (0–100)**, "Mentioned in X of 15 AI answers", **top 3 competitors AI recommends instead**, one example AI answer (truncated).
5. Gate: "Get the full report emailed to you" → name + email → creates `Lead`, sends a PDF report via Resend with a CTA to buy the $49 audit and a Cal.com link.
6. Admin is notified (dashboard + daily report).

### 7.4 Payments (Creem)
- Pricing buttons → Creem checkout for the matching product.
- Webhook endpoint `/api/webhooks/creem`: verify signature; on successful payment/subscription → create/update `Client`, create portal `User`, send welcome email with magic link + onboarding form link, generate the task checklist (Section 9). Handle cancellation and payment-failed events → update `Client.status`.

### 7.5 Client portal (`/portal`)
- Login by magic link (email via Resend, token valid 15 min, stored hashed).
- Shows: current score + trend chart (weekly scans), competitors table, task checklist with status (read-only for client), reports list (download PDFs), onboarding form (if not completed), plan + "Manage billing" link.

---

## 8. Part C: Outreach system (admin + worker)

### 8.1 The daily flow: 3 buttons on the admin "Today" panel

1. **Find leads:** pick an active campaign (niche + city), worker pulls businesses from Google Places Text Search (`"{niche} in {city}"`, paginate up to the configured max, default 60), saves `Business` records, skips existing ones (`googlePlaceId` / domain dedupe), crawls each website for emails.
2. **Scan leads:** worker runs the city-level outreach scan (Section 6.6), matches every new business against it, sets `Prospect.status`:
   - `qualified` → score ≤ 20 **and** has a valid email **and** not in `Suppression`
   - `skipped` → otherwise (with `skipReason`)
3. **Start sending:** queues personalised emails for qualified prospects, spread across accounts and the send window (Section 8.4).

These can also run automatically on a schedule (setting: "Autopilot ON/OFF").

### 8.2 Email finding
- Crawl the homepage, `/contact`, `/contact-us`, `/about` (max 4 pages, 10s timeout each, respect `robots.txt`).
- Regex for emails, plus `mailto:` links. Decode simple obfuscation (`[at]`, `(at)`).
- Prefer, in order: personal-looking owner/doctor emails at the business domain → `info@`/`contact@`/`hello@` at the domain → others. Ignore emails on unrelated domains (e.g. web-designer credits), image filenames, and `noreply`.
- Verify the domain has MX records (DNS lookup) → `verifiedMx`.
- **Only business contact emails** published on the business's own website. Never guess or generate addresses.

### 8.3 Writing the email (Gemini)

Prompt:

```
You write short, honest cold emails for VELOX, an agency that helps local businesses get recommended by AI assistants.
Write ONE email to {businessName}, a {niche} in {city}.
Facts you may use (do not invent anything else):
- We asked AI assistants questions like: "{exampleQuery}"
- {businessName} was mentioned in {mentions} of {total} answers.
- Businesses that were recommended instead: {top3Competitors}
Rules:
- 60–110 words. Plain text. No links, no images, no attachments in the first email.
- Friendly, specific, no hype, no fake urgency, no false claims.
- Subject line: under 6 words, lowercase-style, honest (e.g. "ai answers for {city} {niche}s").
- Offer: send them the free full report. Ask a simple yes/no question.
- Sign off: "Ahmed\nVELOX". Do not add a footer (the system adds it).
Return JSON: {"subject": string, "body": string}
```

The system then appends this footer to every outreach email:

```
—
VELOX · {BUSINESS_POSTAL_ADDRESS}
Not interested? Reply "no" or unsubscribe: {APP_URL}/unsubscribe/{token}
```

**Follow-ups** (same thread, `In-Reply-To` + `References` headers set): step 1 after 3 business days with no reply, step 2 after 5 more business days. Max 2 follow-ups. Each is 40–70 words, written by Gemini with a similar prompt ("gentle follow-up, offer the report again").

### 8.4 Sending rules (enforced in code, not just config)

- **Accounts:** the 6 Gmail accounts, added in Admin → Email Accounts (address, display name "Ahmed | VELOX", app password, which gets encrypted with `ENCRYPTION_KEY` before saving). Test the SMTP + IMAP connection on save.
- **Ramp-up per account** (from `startedAt`): week 1 → 5/day, week 2 → 10/day, week 3+ → 18/day. Hard maximum 20/day per account.
- **Send window:** Monday–Friday, 9:00–17:00 in the **campaign's timezone** (the recipient's local time).
- **Spacing:** each account waits a random 8–15 minutes between sends. Accounts are rotated round-robin.
- **Health auto-pause:** pause an account automatically (and show a red badge) if: 3+ bounces in 24h, any SMTP auth/limit error, or bounce rate over 5% in 7 days. Resume only manually.
- **Never send** to: anything in `Suppression`, an existing `Client`, a prospect already `contacted` in the last 90 days, or two emails to the same domain within 30 days.
- **Kill switch:** a global "Pause all sending" toggle on the dashboard.
- Plain-text emails only. No tracking pixels. No link shorteners.

### 8.5 Inbox watching (worker, every 5 minutes)

- IMAP into each account's INBOX, fetch new messages since the last check.
- Match to `OutboundEmail` by `In-Reply-To` / `References` → `Message-ID`; fallback: sender address = prospect email.
- Detect bounces (from `mailer-daemon`/`postmaster`, or DSN content) → mark `bounced`, add to `Suppression`, increment account bounce count.
- Classify real replies with Gemini:

```
Classify this reply to a cold email. Return JSON only:
{"classification":"interested"|"question"|"not_interested"|"out_of_office"|"unsubscribe"|"other","summary":string (max 20 words)}
REPLY:
"""{bodyText}"""
```

- `unsubscribe` / `not_interested` → add to `Suppression`, stop follow-ups.
- `out_of_office` → push the next follow-up back 7 days.
- Any reply → stop the automatic follow-up sequence for that prospect.
- `interested` / `question` → highlight in the dashboard **and** notify the admin by email immediately (Resend) with the reply text and a link.

### 8.6 Replying
The admin replies **manually**: either directly in Gmail, or from the dashboard's Inbox view (a reply box that sends through the same account, in the same thread). No AI auto-replies.

### 8.7 Daily report (worker, 19:00 Asia/Karachi)
Emailed to `ADMIN_EMAIL` and shown on the dashboard:
- Leads found · scanned · qualified · emails sent (per account) · replies (by classification) · bounces · account health · scan spend today · free scans on the website · new paying clients
- A list of today's **interested** replies with links

---

## 9. Part D: Delivery system

### 9.1 Onboarding
After payment, the client gets an onboarding form (in the portal): business name(s), locations, services, website URL + CMS, Google Business Profile manager access (instructions to add `ADMIN_EMAIL` as manager), top 5–10 questions customers ask, competitors they know of, and a contact for approvals.

### 9.2 Task templates (auto-created per plan)

**Starter + Growth (foundation):**
1. Baseline audit scan (30 queries × 5 engines) + manual Copilot/Meta AI spot-check
2. Google Business Profile: complete every field, categories, services, hours, photos, Q&A
3. Bing Places for Business: claim + complete (Copilot and ChatGPT search draw on Bing)
4. Apple Business Connect: claim + complete
5. Name/address/phone consistency across the top 15 directories for the niche + country
6. Website schema: `LocalBusiness` (niche subtype), `Service`, `FAQPage`, `Review`/`AggregateRating` where valid
7. FAQ section answering the client's top 10 customer questions in plain language
8. About / expertise page: credentials, team, years in business, locations
9. `llms.txt` + clean, crawlable service pages (no important info only in images)
10. Review request automation: after-visit email/WhatsApp message asking **real customers** for a review
11. Monthly report

**Growth adds:**
12. 2 AI-optimised content pages/month (e.g. "How much does teeth whitening cost in {city}?")
13. Get listed on 3–5 niche "best of" lists, local guides and industry directories per month
14. Monitor and respond to new reviews

**Audit (one-time):** tasks 1 + a written prioritised fix list (PDF) + a recorded walkthrough video link.

Each template has a title, description, category, default due offset (days from start) and a "how to" note shown to whoever does the task.

**Hard rules for delivery work (include in task notes):** no fake reviews, no reviews written for customers, no spam posts on Reddit/forums, no fake listings. Only real, accurate information.

### 9.3 Weekly re-scan
Every Monday 06:00 UTC the worker re-runs each active client's query set → new `Scan(type='weekly')` → updates `latestScore` → portal chart updates. If the score drops by 15+ points, alert the admin.

### 9.4 Monthly report
On each client's monthly anniversary:
- Generate PDF: score then vs now (+ chart), engines that mention them now, competitors comparison, tasks completed this month (with proof links), next month's plan.
- Save as `Report`, show in portal, email it to the client via Resend.

---

## 10. Admin dashboard (`/admin`)

Left nav:
1. **Today:** the 3 buttons (Find leads / Scan leads / Start sending) with live job progress, Autopilot toggle, Pause-all toggle, today's numbers, interested replies.
2. **Inbox:** all replies across all 6 accounts, filter by classification, mark handled, reply in thread.
3. **Prospects:** table with filters (campaign, status, score), view scan details, manual skip/suppress.
4. **Campaigns:** create/edit niche + city + country + timezone + daily limit.
5. **Leads:** inbound free-scan leads.
6. **Clients:** list → client detail (tasks board, scans, reports, onboarding answers, notes).
7. **Scans:** run a manual scan for any business; add manual Copilot/Meta AI results.
8. **Email accounts:** health, ramp stage, sent today, pause/resume, test connection.
9. **Reports:** daily report history, spend history.
10. **Settings:** pricing config view, scan limits, spend cap, send windows, query templates.

Auth: single admin login (email + bcrypt password from env), httpOnly session cookie, all `/admin` and `/api/admin/*` routes protected.

---

## 11. Worker jobs (`apps/worker`)

| Job type | Trigger | Does |
|---|---|---|
| `scan.run` | free scan / manual / audit | Runs a scan for one business |
| `scan.city` | Scan leads button / autopilot | City-level scan for a campaign, then matches every new business |
| `leads.find` | Find leads button / autopilot | Places search + website email crawl |
| `outreach.queue` | Start sending button / autopilot | Writes emails for qualified prospects, schedules them |
| `outreach.send` | Every minute | Sends due emails, respecting all rules in 8.4 |
| `outreach.followups` | Hourly | Schedules follow-ups |
| `inbox.poll` | Every 5 min | Reads replies/bounces, classifies, notifies |
| `clients.weeklyScan` | Mondays 06:00 UTC | Re-scans all active clients |
| `clients.monthlyReport` | Daily 07:00 UTC | Generates due monthly reports |
| `accounts.resetDaily` | Daily 00:00 campaign tz | Resets `sentToday` |
| `report.daily` | Daily 19:00 Asia/Karachi | Sends the admin daily report |

The queue: poll `jobs` every 5s, atomically lock one pending job (`findOneAndUpdate`), run, mark done/failed, retry up to 3 times with backoff. Unlock jobs locked for more than 10 minutes (crash recovery). Scheduled jobs are created by a small scheduler in the worker (node-cron).

---

## 12. Build phases (do them in this order)

### Phase 1: Foundation
- Monorepo, TypeScript configs, ESLint/Prettier, `.env.example`, Mongo connection, all models, job queue, admin auth, empty admin layout.
- **Done when:** `npm run dev` starts web + worker; admin can log in; a test job runs through the queue.

### Phase 2: Scanner engine
- All 5 engine providers, query generation, extraction, matching, scoring, caching, cost tracking, spend cap. Admin → Scans page to run a manual scan and view results per engine.
- **Done when:** scanning a real business in a real city returns a score, per-engine answers, citations and a competitor list; the cost is logged.

### Phase 3: Website
- Full redesign per Section 7 (homepage, pricing, how it works, niche pages, legal, blog scaffold), free scan flow with Turnstile + rate limits + email gate + PDF report email, SEO + schema + llms.txt.
- **Done when:** a visitor can run a free scan end to end on mobile and desktop, receive the report email, and the lead appears in admin.

### Phase 4: Outreach system
- Campaigns, Find leads, email crawler, city scan + qualification, Gemini email writer, email accounts (encrypted), sender with all rules, follow-ups, inbox polling + classification, unsubscribe page, suppression, Inbox view with reply, daily report.
- **Done when:** with 1 test account and 1 test campaign (sending to the admin's own test inboxes), the full loop works: find → scan → qualify → send → reply detected → classified → shown in Inbox → daily report emailed.

### Phase 5: Payments + delivery
- Creem checkout + webhooks, client creation, magic-link portal, onboarding form, task templates, tasks board in admin, weekly re-scan, monthly PDF report.
- **Done when:** a test purchase creates a client with tasks, the client can log into the portal, and a monthly report can be generated and emailed on demand.

### Phase 6: Hardening + deploy
- Error logging, input validation (zod) on every API route, rate limits, security headers, backups note, Render deploy config (`render.yaml` with web + worker), README with setup steps (Gmail App Password setup, Creem products, Places API key, Turnstile).
- **Done when:** deployed on Render, connected to velox.click, all phases' "done when" checks pass in production.

---

## 13. Compliance and safety rules (must be built in)

- Every outreach email: real sender name, honest subject, the postal address footer and a working unsubscribe link. Unsubscribes are honoured immediately and permanently.
- Only email business addresses published on the business's own website. B2B only.
- UK/EU campaigns: B2B outreach under legitimate interest. Keep emails relevant to the business, honour opt-outs, link to `/privacy`, and store only business contact data.
- No deceptive tactics: no fake "Re:" subjects, no pretending to be a customer, no fake reviews, no misleading claims about guaranteed rankings.
- Stored secrets (app passwords) encrypted at rest. Never log secrets or email bodies containing them.
- The free scan only queries AI tools about publicly listed businesses.

---

## 14. Quick reference: what the admin does each day

1. Open `/admin` → **Today**.
2. Click **Find leads** → **Scan leads** → **Start sending** (or leave Autopilot on).
3. Check **Inbox** for interested replies and answer them personally.
4. Work through client **tasks** for active clients.
5. Read the 7pm daily report.
