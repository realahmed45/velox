# VELOX — Project Briefing (read this first)

> This file replaces all earlier VELOX plans. Ignore any older spec about "AI search visibility", the scanner engine or the free AI scan: that idea was dropped.

## 1. What VELOX is now

VELOX (velox.click) is a solo agency run by Ahmed (Pakistan-based full-stack developer: MERN, Next.js, automation, WhatsApp API).

**The service: "SaaS Exit" for marketing agencies.**
Marketing agencies pay thousands per month for per-seat SaaS tools. VELOX replaces those tools with **ready-made open-source software that VELOX hosts, configures and maintains for them**. The agency owns its data, keeps working the same way, and pays far less.

- **Target:** independent marketing / digital agencies with **40–80 staff**, in the UK, US, EU and UAE.
- **Skip:** agencies with their own internal tools team, agencies on a cheap Zoho/Google-only stack, agencies owned by big holding groups.
- **Nothing is built in advance.** We sell with research and estimates. We install and configure only after a client pays the setup fee.

### What we replace (Phase 1 offer)

| They pay for | We install (self-hosted, open source) |
|---|---|
| ClickUp / Asana / monday / Teamwork | OpenProject or Plane (free edition) |
| Harvest / Toggl / Clockify | solidtime (imports from Toggl, Clockify, Harvest) or Kimai |
| HubSpot Sales / Pipedrive | Twenty CRM (EspoCRM if lighter) |
| Help Scout / Zendesk / Intercom / Freshdesk | Chatwoot (live chat, WhatsApp) or Zammad / FreeScout (email tickets) |
| PandaDoc / DocuSign | Documenso |
| Typeform / Jotform | Formbricks |
| Calendly | Easy!Appointments (Cal.com went closed source in 2026, do not use) |
| Zapier / Make | Activepieces (MIT licence) |
| NordPass / 1Password | Vaultwarden |
| Notion / Confluence | BookStack |
| Mailchimp (bulk sends) | listmonk + Amazon SES |

**Not in Phase 1:** social scheduling (Sprout, Hootsuite), client reporting tools (AgencyAnalytics), Slack. Mention them only as "later, optional".
**Never replace:** Google Workspace / Microsoft 365, accounting (Xero, QuickBooks), payroll, Semrush/Ahrefs, design tools.

### Licence rules (must follow)
- **n8n:** internal use only. VELOX may use it as a hidden engine, but clients must never log into it.
- **Do not use for clients:** Outline, Invoice Ninja, Windmill, AFFiNE (their licences forbid this hosting model).
- Never switch on the paid "enterprise" features of Twenty, Chatwoot, Documenso, Formbricks, Metabase or Activepieces.
- AGPL apps: if we modify them, the client's users must be able to get the modified source.
- Don't use other projects' trademarks in marketing ("Nextcloud hosting", "Bitwarden").

### Pricing
- **Setup / migration:** $2,000–5,000, 50% upfront.
- **Monthly:** 25% of the software bill we replace, **minimum $399/month**, including hosting, backups, updates and support.
- **Guarantee:** if their monthly total isn't lower than before, the first month is free.
- Our cost per client: hosting about $125–240/month (one server per client, Docker Compose, nightly off-site backups) plus 2–4 hours/month of maintenance.

### Research data in this repo
- `data/agencies_tools.csv`: 36 agency SaaS tools with current prices (checked 2026-12-04), detection signals and replacements.
- `data/opensource_replacements.csv`: 38 open-source projects with licence checks, hosting costs and import paths.
Treat these as the source of truth for prices and replacements. Re-check a price on the vendor's pricing page before quoting it to a real client.

---

## 2. The outreach system (what to build)

Goal: every day, find suitable agencies, research each one, estimate its software bill, and send **a different, personalised email to each**, all from Ahmed's 6 Gmail accounts, with replies collected in one dashboard. Ahmed answers replies himself.

### 2.1 Stack
- Next.js (App Router) + TypeScript + Tailwind for the dashboard
- MongoDB (Mongoose)
- A separate Node.js worker process for background jobs (MongoDB-backed job queue, no Redis)
- Gemini API for extraction and email writing (`GEMINI_API_KEY`, model name from env)
- Nodemailer (SMTP) + ImapFlow (IMAP) with **Gmail App Passwords** (2-Step Verification on each account)
- Node's built-in `dns` module for DNS lookups (runs locally, no third-party API needed)
- Playwright (headless Chromium) to load agency websites and capture third-party scripts

### 2.2 The pipeline, per agency

**Step 1: Find agencies (lead sources)**
- Google Places API (New) Text Search: `"marketing agency in {city}"`, `"digital agency in {city}"` for a list of target cities. Save name, website, address, phone, rating, review count.
- Manual CSV import (Ahmed pastes lists he collects from Clutch, DesignRush, Sortlist). Do **not** scrape Clutch or LinkedIn automatically: their terms forbid it.
- Deduplicate by domain.

**Step 2: Size and qualify**
- Estimate headcount from: the website's team/about page (count people, or Gemini extracts "team of 50+"), Clutch size band if Ahmed entered it, and job-post volume.
- Store `headcountEstimate`, `headcountSource`, `headcountConfidence`.
- Auto-skip with a reason: estimated under 30 or over 120 staff; part of a holding group (website says "part of …"); signs of an internal tools team; already a client; in the suppression list.
- Flag (don't skip) agencies that sell web/app development: they may push back with "we'll do it ourselves".

**Step 3: Detect their software (public signals only)**
For each domain, record every tool with `evidence` and `confidence` (`confirmed` / `likely` / `assumed`):
1. **DNS** (the strongest signal): TXT records (e.g. `hubspot-developer-verification`, `atlassian-domain-verification`, `zoho-verification`, `nordpass-domain-verification`), SPF includes (`_spf.google.com`, `mailgun.org`, `servers.mcsv.net`, `zcsend.net`), MX (Google vs Microsoft), DKIM selectors (`k2._domainkey`/`k3._domainkey` → Mailchimp, `s1._domainkey` → SendGrid). Match against the `detection_dns_txt` column in `data/agencies_tools.csv`.
2. **Subdomains:** check `help.`, `support.`, `portal.`, `book.`, `status.`, `go.` CNAMEs. **First check a random subdomain** (e.g. `x7k2q.domain.com`): if it resolves, the domain has a wildcard record and subdomain results are meaningless.
3. **Website:** load the homepage, contact page and careers page in Playwright, capture every third-party script/iframe host, and match against `detection_script_hosts` (and the open-source Wappalyzer fingerprints from github.com/enthec/webappanalyzer).
4. **Careers page and job posts:** look for tool names ("experience with ClickUp, HubSpot, Harvest"). These are often the best clue to the expensive tools.
5. Throttle DNS and web requests (1–2 seconds apart per domain). Be polite: respect robots.txt.

**Step 4: Estimate the bill**
- Seats: derive from headcount (e.g. project tool = all staff, CRM = sales/BD/account managers ≈ 10–15%, helpdesk = support staff, time tracking = all billable staff).
- Prices: from `data/agencies_tools.csv`.
- For tools not detected but almost universal in agencies (project management, time tracking), add them as `assumed` using a typical choice, clearly labelled.
- Output: low / base / high monthly estimate, the **replaceable** part, the VELOX fee (25%, min $399) and the estimated saving per month and per year.
- Save as `costEstimate` with every line's source (`detected` vs `assumed`).

**Step 5: Qualify on money**
- Mark `qualified` only if the estimated replaceable bill is at least about **$1,500/month** (otherwise the saving is too small to sell).
- Otherwise `skipped` with the reason.

**Step 6: Write the personalised email (Gemini)**
Every email must be different and based on that agency's real findings. Prompt rules:
- Use only facts from the research record: agency name, first name (if found on the team page), detected tools (only `confirmed` or `likely`), headcount band, the estimated range. Never invent tools, people or numbers.
- Always present money as an **estimate and a range** ("likely $3,000–4,500 a month"), never as a fact.
- 70–120 words, plain text, no links, no images, no attachments in the first email.
- Friendly, specific, no hype, no fake urgency, no "Re:" or "Fwd:" tricks.
- One clear ask: a free 20-minute software cost audit, or "reply 'send it' for the one-page estimate".
- Signed "Ahmed, VELOX". The system adds the footer.
- Return JSON `{ "subject": string, "body": string }`. Subject under 7 words, honest (e.g. "software costs at {Agency}").
- Follow-up 1 (after 4 business days) and follow-up 2 (after 6 more): 30–60 words each, same thread, each with a different angle (e.g. the one-page PDF offer; one specific tool's per-seat cost growing with hires). Maximum 2 follow-ups.

Footer added to every email:
```
—
VELOX · {BUSINESS_POSTAL_ADDRESS}
Not relevant? Reply "no" and I won't email again, or unsubscribe: {APP_URL}/unsubscribe/{token}
```

**Step 7: The one-page estimate (sent only when they ask)**
When a prospect replies "send it" or asks for details, generate a one-page PDF: detected tools with evidence, estimated bill (range), proposed replacements, VELOX price, estimated savings, and a clear note that it's an estimate from public information to be confirmed on a call. Ahmed reviews it before it goes out.

### 2.3 Sending rules (enforce in code)
- **Accounts:** 6 older Gmail accounts, added in the dashboard with display name "Ahmed | VELOX". App passwords encrypted at rest (AES-256-GCM, key from env).
- **Ramp-up per account:** week 1 → 5/day, week 2 → 10/day, week 3+ → 18/day. **Hard cap 20/day per account.**
- **Send window:** Monday–Friday, 9:00–17:00 in the **recipient's** time zone.
- **Spacing:** random 8–15 minutes between sends per account. Rotate accounts round-robin.
- **Never send to:** suppressed addresses, existing clients, anyone contacted in the last 90 days, or the same agency domain twice within 30 days. One contact per agency at a time.
- **Auto-pause an account** on 3+ bounces in 24h, any SMTP auth/limit error, or a bounce rate over 5% in 7 days. Resume manually only.
- **Global kill switch** on the dashboard.
- Plain-text emails only. No tracking pixels, no link shorteners.

### 2.4 Replies
- Worker polls each inbox over IMAP every 5 minutes.
- Match replies to sent emails by `In-Reply-To` / `References`, falling back to the sender's address.
- Bounces (mailer-daemon/postmaster) → mark bounced, add to suppression.
- Gemini classifies each reply: `interested`, `question`, `not_interested`, `out_of_office`, `unsubscribe`, `other`, plus a 20-word summary.
- `not_interested` / `unsubscribe` → suppress forever, stop follow-ups. `out_of_office` → push the next follow-up back 7 days. Any reply stops the follow-up sequence.
- `interested` / `question` → highlight in the dashboard and email Ahmed immediately.
- **No AI auto-replies.** Ahmed replies himself, from Gmail or from the dashboard (same thread, same account).

### 2.5 Dashboard
1. **Today:** buttons for Find agencies → Research → Queue emails, with live job progress; autopilot on/off; pause-all switch; today's numbers.
2. **Prospects:** table with filters (status, country, estimated saving), and a detail page per agency showing detected tools with evidence, the cost estimate, the email draft and the email history. Ahmed can edit or approve a draft before it's queued.
3. **Inbox:** all replies across the 6 accounts, filtered by classification, with a reply box.
4. **Email accounts:** health, ramp stage, sent today, pause/resume, test connection.
5. **Daily report** (also emailed to Ahmed at 19:00 Asia/Karachi): agencies found, researched, qualified, emails sent per account, replies by type, bounces, interested replies with links.

### 2.6 Compliance (must be built in)
- **UK:** B2B cold email to company addresses is allowed with a clear opt-out; don't email sole traders or partnerships, and don't email personal addresses. Mention the agency's company name, and include an opt-out.
- **EU/UK GDPR:** legitimate interest for relevant B2B outreach. Store only business contact data, honour opt-outs immediately, and link a privacy page (`{APP_URL}/privacy`).
- **US CAN-SPAM:** real sender name, honest subject line, postal address in the footer, working unsubscribe honoured permanently.
- Only use email addresses published on the agency's own website or contact pages. Never guess addresses.
- Never claim certainty about a prospect's tools or costs. Everything is "from public information" and "estimated".

---

## 3. Build order (stop after each phase, show results, wait for approval)

1. **Foundation:** project setup, MongoDB models (Agency, Contact, ToolDetection, CostEstimate, Prospect, EmailAccount, OutboundEmail, InboundReply, Suppression, Job), job queue, dashboard login, CSV import of `data/*.csv`.
   *Done when:* the dashboard runs locally and the price data is loaded.
2. **Research engine:** lead finding (Places API + CSV import), headcount estimate, DNS/website/careers detection, cost estimate, qualification.
   *Done when:* researching 10 real agencies produces a detected-tools list with evidence and a cost estimate for each, viewable in the dashboard.
3. **Email writer:** Gemini drafts + follow-ups + one-page PDF estimate, with an approve/edit step.
   *Done when:* 10 qualified agencies each have a different, accurate draft that only mentions detected tools.
4. **Sending + inbox:** accounts, sending rules, follow-ups, IMAP polling, classification, unsubscribe page, suppression, daily report.
   *Done when:* the full loop works end to end with 1 account sending to Ahmed's own test addresses.
5. **Go live:** connect all 6 accounts at ramp-up stage 1, start with UK agencies, review the first 2 weeks of results before increasing volume.

## 4. Working rules for this session
- Ask before adding paid services or new dependencies beyond this list.
- Keep secrets in `.env`, never in code or logs.
- Prefer simple, readable code over clever abstractions. This is a one-person business.
- When unsure about a price, licence or legal point, say so instead of guessing.
