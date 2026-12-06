# Research data

The two research files in this folder are the source of truth for prices, detection signals and replacements.

- `agencies_tools.csv`: 36 SaaS tools agencies pay for: prices, detection signals, replacements.
- `opensource_replacements.csv`: 38 open-source projects: licence checks, hosting costs, import paths.
- `agencies_uk_starter.csv`: a short starter list of UK agencies, written from memory to try the system with.
  Sizes are not checked. Replace it with your own lists.

Load the two price files with `npm run import-data` (or **Import price data** on the Today page, or upload them
on the **Price data** page). Importing replaces the previous list. Every column is kept exactly as written.

## How the price file is read

| Column | What the code takes from it |
|---|---|
| `tool`, `category` | Name and category. The category decides the seat rule (see Settings). |
| `price_per_seat_month_usd` | A price range: only the first statement (before `;`) is read, brackets and trailing notes are ignored. `90 (annual) / 100 (monthly)` gives low 90, middle 90, high 100. The first figure is the middle. |
| `flat_price_month_usd` | Same, for tools sold at a flat price. If the per-seat cell only prices an "extra" or "additional" seat, the flat price is the bill. |
| `detection_script_hosts` | Host names the agency's website would load, e.g. `*.hs-scripts.com`. Parts marked `(unverified)` only ever give a "likely" finding. |
| `detection_dns_txt` | TXT tokens (`hubspot-developer-verification`), SPF hosts (`SPF include mail.zendesk.com`), MX hosts (`MX aspmx.l.google.com`). Anything marked "not tool-specific" is ignored. |
| `detection_cname` | Host names a subdomain or DKIM record would point to. |
| `detection_job_keywords` | Names to look for on careers pages. Vague ones ("client reporting") are ignored; ordinary words (Slack, Notion, Float) only count next to another tool name or a "tools we use" phrase. |
| `replacement_type` | `do not replace` marks a tool we never replace. |

What we replace **now** is decided by the Phase 1 table in the briefing (`PHASE1_OFFER` in
`packages/core/src/config/index.ts`), not by the CSV: for example Calendly → Easy!Appointments. Tools outside
that table are "later, optional". `[src: …]` notes in the cells are ignored.

Tools the briefing names that have no row in the file yet (Freshdesk, Help Scout, Toggl, Clockify, NordPass,
1Password, Zoho, Microsoft 365) are still recognised, but have no price, so they add nothing to an estimate.
Add a row for them to have them costed.

Re-check a price on the vendor's pricing page before quoting it to a real client.

## Agency lists (your own CSV)

Import on the **Campaigns** page. A `website` column is required; `name`, `city`, `country` and `size`
(for example `50 - 249`) are used when present. One agency per domain.
