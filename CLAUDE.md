# VELOX — Local Lead Finder SaaS (build briefing)

> This file is the source of truth for this project. It replaces every earlier VELOX plan (agency site, AI visibility, SaaS-exit outreach). Build it phase by phase (Section 10). After each phase: stop, summarise what was built and what's missing, wait for approval.

## 1. What VELOX is

VELOX (velox.click) is a **simple lead-generation SaaS for agencies, freelancers and small B2B sellers who sell to local businesses**.

A user types a **niche + city** ("dentists in Dubai", "plumbers in Manchester") and gets a table of local businesses with contact details and sales-relevant flags (no website, runs ads, slow site, no WhatsApp button, low rating). They filter, export, and push leads to their tools.

- **Free plan** gives a small taste with locked columns, so users see the value and upgrade.
- **Paid plans** ($8 / $20 / $40) unlock contact data, exports, enrichment and volume.
- **Payments:** Creem.io (card payments; Stripe is not available for Pakistan merchants).
- Owner: Ahmed, solo developer. Keep everything simple and cheap to run.

## 2. Tech stack

- **Monorepo:** `apps/web` (Next.js App Router + TypeScript + Tailwind + shadcn/ui), `apps/worker` (Node.js + TypeScript background jobs), `packages/core` (shared models, enrichment, config)
- **Database:** PostgreSQL (Neon or Supabase Postgres) + Prisma
- **Queue:** Postgres-backed job queue (`jobs` table with row locking). No Redis.
- **Auth:** email magic link + Google OAuth (Auth.js). Email via Resend.
- **Payments:** Creem.io checkout + webhooks (subscriptions and one-time lifetime deals)
- **Scraping/enrichment:** Playwright (headless Chromium) in the worker; Node `dns` module; `cheerio` for HTML parsing
- **Lead sources:** Google Places API (New) Text Search + Place Details as the primary source; business websites for email/WhatsApp/tech enrichment. Optional later: OpenStreetMap/Overpass as a free fallback.
- **Hosting:** Vercel (web) + Render or a small VPS (worker). Env-driven config everywhere.

## 3. Plans and limits (put in `packages/core/config/plans.ts`, never hard-code in UI)

| Plan | Price | Searches/day | Leads/month | Columns unlocked | Export | Enrichment | Seats |
|---|---|---|---|---|---|---|---|
| **Free** | $0 | 5 | 150 (30 per search) | name, category, rating, reviews, address, website URL, has website, all sales flags (no website, runs ads, slow site, no SSL, no booking, no WhatsApp button). Locked: phone, email, WhatsApp number, social links | CSV of unlocked columns, 50 rows/month, watermarked | Basic flags + website check | 1 |
| **Starter** | $8/mo | 50 | 3,000 | + phone, email, WhatsApp number, social links | CSV, Google Sheets (watermarked) | website crawl, Meta ads check, site speed, MX-verified emails | 1 |
| **Pro** | $20/mo | 200 | 15,000 | all columns incl. decision-maker names (not built) | + GoHighLevel, HubSpot (not built), Zapier/Make webhooks; saved searches + weekly new-business alerts (not built) | everything + tech stack, new-business flag (not built) | 2 |
| **Agency** | $40/mo | unlimited (fair use 1,000/day) | 60,000 | all columns | all + API key, white-label exports (no watermark); client reports, priority data refresh (not built) | all | 5 + sub-workspaces (not built) |
| **Lifetime deal** (AppSumo launch) | $59 one-time | = Starter limits | 3,000/mo | Starter columns | CSV, Sheets | Starter enrichment | 1 |

Rules:
- Annual billing at 2 months free (configurable).
- Locked columns are **shown blurred** with a tooltip "Unlock with Starter" etc. The user must see exactly what they're missing.
- Hitting a limit shows an inline upgrade card with the specific plan that lifts that limit. Never a dead end.
- No per-lead credits anywhere. Monthly lead caps reset on the billing date; free caps reset daily/monthly as above.
- Limits are enforced server-side in one middleware (`enforcePlan(userId, action)`), never only in the UI.

## 4. Data model (Prisma)

- **User**: id, email, name, planId, planStatus (`free|active|past_due|cancelled|lifetime`), creemCustomerId, creemSubscriptionId, billingCycleStart, workspaceId, role
- **Workspace** (for Agency plan): id, name, ownerId, seats, branding (name, logo URL for white-label exports)
- **Search**: id, userId, workspaceId, niche, city, country, status, resultCount, createdAt, cacheKey
- **Business** (global, deduped, shared across users): id, placeId (unique), name, category, address, city, country, lat/lng, phone, website, rating, reviewCount, hours, googleMapsUrl, lastRefreshedAt
- **Enrichment** (1:1 with Business): email(s) with source + confidence, whatsappNumber, hasWhatsappButton, socialLinks (JSON), runsMetaAds (bool + checkedAt), siteSpeedScore, techStack (JSON), hasWebsite, siteIssues (JSON: no SSL, mobile broken, etc.), enrichedAt
- **SearchResult**: searchId, businessId, rank
- **Export**: id, userId, searchId, format, rowCount, createdAt
- **UsageCounter**: userId, periodStart, searchesToday, leadsThisMonth
- **Job**: id, type, payload, status, runAt, attempts, lastError, lockedAt
- **WebhookEvent** (Creem): id, eventId (unique), type, payload, processedAt

## 5. The search pipeline (worker jobs)

1. **`search.run`**: normalise niche + city → `cacheKey`. If a cached search for the same key is < 7 days old, reuse its businesses (this is how free users stay cheap). Otherwise call Google Places Text Search (paginate up to the plan's max), upsert `Business` rows by `placeId`, write `SearchResult`s.
2. **`enrich.basic`** (all plans): has website, rating band, review count band, category. Cheap, from Places data.
3. **`enrich.site`** (Starter+): visit the website with Playwright (10 s timeout, respect robots.txt): extract emails (`mailto:`, regex, decode `[at]`), WhatsApp links (`wa.me/`, `api.whatsapp.com/send?phone=`), social links, detect booking/chat widgets, basic tech (Wappalyzer-style fingerprints from `github.com/enthec/webappanalyzer`), SSL, mobile viewport tag, rough load time → `siteSpeedScore`.
4. **`enrich.ads`** (Starter+): check Meta Ad Library for the business name/page (public, via its web UI or API where allowed) → `runsMetaAds`.
5. **`enrich.verify`** (Pro+): MX check on email domains; flag role addresses (info@, contact@).
6. Rate limits: 1–2 s between requests per domain, global concurrency 5, exponential backoff. Cache every enrichment for 30 days.
7. Enrichment runs **only up to the requesting user's plan level**, but results are stored globally so later users benefit.

Cost guard: `MAX_DAILY_PLACES_SPEND_USD` env var; when reached, new uncached searches queue until next day and the UI says so.

## 6. Product surface (web)

- **Landing page** (velox.click): headline "Find local business leads in seconds", search box in the hero that works without login (shows 10 blurred-contact results, then asks to sign up to see more), plan table, FAQ, Creem checkout buttons.
- **App**:
  - `/search`: niche + city form with autocomplete; results table (sortable, filterable by rating, has website, runs ads, has WhatsApp); locked columns blurred; "Export" and "Push to…" buttons gated by plan.
  - `/searches`: history, re-run, share within workspace.
  - `/exports`: download history.
  - `/integrations`: Google Sheets connect, GHL webhook URL, generic webhook, API key (Agency).
  - `/billing`: current plan, usage meters, upgrade/downgrade, Creem customer portal link, invoices.
  - `/workspace` (Agency): members, sub-workspaces, white-label branding.
- **Admin** (`/admin`, owner only): users, plans, usage, Places spend today, failed jobs, manual plan override, refund/cancel notes.

## 7. Creem.io billing

- Products in Creem: Starter, Pro, Agency (monthly + annual each) and the Lifetime deal (one-time). IDs in env.
- Checkout: server creates a Creem checkout session with `metadata.userId`; redirect to Creem; success URL returns to `/billing?status=success`.
- Webhook `/api/webhooks/creem`: verify the signature with `CREEM_WEBHOOK_SECRET`; store the event by `eventId` (idempotent); handle `checkout.completed`, `subscription.active`, `subscription.paid`, `subscription.past_due`, `subscription.cancelled`, `refund.created`. Update `User.planId/planStatus/billingCycleStart`. Downgrade to Free on cancellation at period end; keep data, re-lock columns.
- Lifetime deal: `checkout.completed` for the LTD product sets `planStatus = lifetime`, `planId = ltd`.
- Customer portal link from Creem for card updates and cancellation. One-click cancel inside the app, no email required (this is a selling point).
- Check Creem's current docs for exact event names and the webhook signature header before implementing.

## 8. Legal and safety guardrails (build them in)

- Only collect **public business information** (business listings, business websites). Never personal profiles.
- Respect `robots.txt` and rate limits; identify the crawler with a clear user agent and a contact URL.
- Follow Google Places API terms: display attribution where required, don't cache Places data beyond allowed periods, don't store what the terms forbid. Read the current terms and configure `PLACES_CACHE_TTL_DAYS` accordingly.
- Provide a public "Remove my business" page and honour requests within 48 hours (`Business.suppressed = true`).
- Terms of service forbid using exports for spam; link to a privacy policy. No cold-email sending is built into VELOX (exports and webhooks only).
- Store API keys and OAuth tokens encrypted at rest.

## 9. Growth features (cheap, build after Phase 2)

- Public SEO pages generated from cached searches: `/leads/dentists-in-dubai` showing 10 unlocked-free rows and a signup prompt (big organic channel).
- Referral: one free month per referred paying user.
- Comparison pages: "VELOX vs Outscraper", "VELOX vs Apify", "flat-price alternative to per-lead credits".
- AppSumo listing: LTD = Starter limits; clear table of what's included, no "unlimited" wording that credits later contradict.

## 10. Build order (stop after each phase)

1. **Foundation**: monorepo, Prisma schema, auth, plans config, usage middleware, job queue, admin skeleton, Creem webhook endpoint with signature verification and event storage.
   *Done when:* a user can sign up, is on Free, and `enforcePlan` blocks a 4th daily search.
2. **Search + basic results**: Places integration, caching, results table with blurred locked columns, usage meters, cost guard.
   *Done when:* "dentists in Dubai" returns 25 results for Free with phone/email blurred, and Starter sees phone, email and WhatsApp.
3. **Billing**: Creem checkout for all plans + LTD, webhooks updating plan, billing page, cancel flow. Test with Creem test mode end to end.
   *Done when:* upgrading to Starter in test mode unlocks the contact columns within seconds of the webhook.
4. **Enrichment**: site crawl (emails, WhatsApp, socials, tech, speed), Meta ads check, MX verification, all plan-gated; filters on flags.
   *Done when:* a Starter user sees WhatsApp numbers and "runs Meta ads" for a real city search.
5. **Exports + integrations**: CSV, Google Sheets, GHL webhook, generic webhook, Agency API key, white-label CSV.
6. **Landing page + SEO lead pages + referral**, then **deploy** (Vercel + worker host), monitoring, backups, README with setup (Places key, Creem products, Resend, OAuth).

## 11. Working rules
- Ask before adding paid services beyond: Google Places, Creem, Resend, hosting.
- Secrets only in `.env`; `.env.example` kept current.
- Prefer boring, readable code. One-person business.
- When unsure about a Places term, Creem event name or legal point, say so instead of guessing.
