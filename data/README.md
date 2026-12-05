# Research data

Put the two research files here. They are the source of truth for prices and replacements.

- `agencies_tools.csv` — the SaaS tools agencies pay for: prices, detection signals, replacements.
- `opensource_replacements.csv` — the open-source projects we install: licence checks, hosting costs, import paths.

Then run `npm run import-data` (or press **Import price data** on the dashboard's Today page, or upload the
files on the **Price data** page).

Every column is kept exactly as written. The importer picks out the fields the code needs by column name and
prints which column it used for what, so a wrong match is easy to spot:

| Field | Column it looks for |
|---|---|
| tool name | `tool`, `name`, `tool_name`, `product` |
| category | `category` |
| price per seat | a header with "price" and "seat" or "user" |
| flat monthly price | a header with "flat" |
| replaceable | `replaceable` (yes / no) |
| replacement | a header with "replacement" |
| DNS signals | `detection_dns_txt` (separate values with `;`) |
| script hosts | `detection_script_hosts` (separate values with `;`) |
| price checked | a header with "checked" |

Re-check a price on the vendor's pricing page before quoting it to a real client.
