import { DEFAULT_QUERY_TEMPLATES, SCAN_CONFIG, SEND_RULES } from '@velox/core/config';
import { FOUNDING_OFFER, formatPrice, PLAN_ORDER, PLANS } from '@velox/core/config/pricing';
import { connectDb } from '@velox/core/db';
import { getSettings, ScanQuery, Suppression } from '@velox/core/models';
import { engineStatus } from '@velox/core/scanner/engines';
import { fmtDate } from '@/components/admin/format';
import { Empty, PageHeader, Section, TableWrap } from '@/components/admin/parts';
import { ActionButton, ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

const has = (name: string) => !!(process.env[name] ?? '').trim();

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await adminOrRedirect();
  await connectDb();
  const sp = await searchParams;
  const search = (sp.q ?? '').trim().toLowerCase().slice(0, 100);
  const supFilter = search ? { email: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') } : {};
  const [settings, queries, suppressions, suppressionTotal] = await Promise.all([
    getSettings(),
    ScanQuery.find({}).sort({ niche: 1, createdAt: 1 }).lean(),
    Suppression.find(supFilter).sort({ createdAt: -1 }).limit(100).lean(),
    Suppression.countDocuments({}),
  ]);

  // Yes / no only. Values of secrets are never rendered.
  const integrations: Array<[string, boolean]> = [
    ['MongoDB (MONGODB_URI)', has('MONGODB_URI')],
    ['Session secret + encryption key', has('SESSION_SECRET') && has('ENCRYPTION_KEY')],
    ['Resend (transactional email)', has('RESEND_API_KEY')],
    ['Creem API key + webhook secret', has('CREEM_API_KEY') && has('CREEM_WEBHOOK_SECRET')],
    ['Creem products (audit, starter, growth)', has('CREEM_PRODUCT_AUDIT') && has('CREEM_PRODUCT_STARTER') && has('CREEM_PRODUCT_GROWTH')],
    ['Google Places API', has('GOOGLE_PLACES_API_KEY')],
    ['Cloudflare Turnstile', has('TURNSTILE_SITE_KEY') && has('TURNSTILE_SECRET_KEY')],
    ['Gemini writer model (extraction, emails, classification)', has('GEMINI_API_KEY') && has('GEMINI_WRITER_MODEL')],
    ['Business postal address (required for outreach)', has('BUSINESS_POSTAL_ADDRESS')],
    ['Cal.com booking link', has('CAL_BOOKING_URL')],
    ...engineStatus().map((e): [string, boolean] => [`Scan engine: ${e.label}`, e.configured]),
  ];
  const mock = (process.env.SCAN_MOCK ?? '') === '1';

  return (
    <>
      <PageHeader title="Settings" />
      {mock && <div className="mb-6 border border-warn p-4 text-sm text-warn">SCAN_MOCK=1 is set: scans and emails use fake AI answers. Remove it before going live.</div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Integrations">
          <ul className="space-y-2 text-sm">
            {integrations.map(([name, ok]) => (
              <li key={name} className="flex items-center justify-between gap-3">
                <span>{name}</span>
                <span className={ok ? 'badge-ok' : 'badge-bad'}>{ok ? 'yes' : 'no'}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-bone-dim">Set these as environment variables on Render (web and worker). Values are never shown here.</p>
        </Section>

        <Section title="Pricing (read-only)">
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Price</th>
                  <th>Includes</th>
                </tr>
              </thead>
              <tbody>
                {PLAN_ORDER.map((id) => (
                  <tr key={id}>
                    <td className="font-semibold">{PLANS[id].name}</td>
                    <td className="whitespace-nowrap text-gold">{formatPrice(PLANS[id])}</td>
                    <td className="text-xs text-bone-muted">{PLANS[id].features.join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {FOUNDING_OFFER.enabled && <p className="mt-3 text-sm text-bone-muted">{FOUNDING_OFFER.text}</p>}
          <p className="mt-3 text-xs text-bone-dim">Prices live in packages/core/src/config/pricing.ts. Change them there and in the Creem products.</p>
        </Section>
      </div>

      <Section title="Limits and windows">
        <ApiForm
          url="/api/admin/settings"
          method="PATCH"
          fields={[
            {
              name: 'maxDailyScanSpendUsd',
              label: 'Daily scan spend cap (USD)',
              type: 'number',
              nullable: true,
              defaultValue: settings.maxDailyScanSpendUsd ?? null,
              placeholder: `default ${SCAN_CONFIG.maxDailySpendUsd}`,
              help: 'Outreach scans stop for the day when this is reached. Leave empty to use the env default.',
            },
            { name: 'qualifyMaxScore', label: 'Qualify prospects with score at or below', type: 'number', step: '1', required: true, defaultValue: settings.qualifyMaxScore },
            { name: 'sendWindowStartHour', label: 'Send window start hour (recipient time)', type: 'number', step: '1', required: true, defaultValue: settings.sendWindowStartHour },
            { name: 'sendWindowEndHour', label: 'Send window end hour', type: 'number', step: '1', required: true, defaultValue: settings.sendWindowEndHour },
            { name: 'freeScanPerIpPerDay', label: 'Free scans per IP per day', type: 'number', step: '1', required: true, defaultValue: settings.freeScanPerIpPerDay },
            { name: 'freeScanSitewidePerHour', label: 'Free scans site-wide per hour', type: 'number', step: '1', required: true, defaultValue: settings.freeScanSitewidePerHour },
            { name: 'placesMaxResults', label: 'Max businesses per Find leads run (1–60)', type: 'number', step: '1', required: true, defaultValue: settings.placesMaxResults },
          ]}
          submitLabel="Save settings"
        />
        <p className="mt-4 text-xs text-bone-dim">
          Fixed in code: Monday–Friday only, {SEND_RULES.minGapMinutes}–{SEND_RULES.maxGapMinutes} minutes between sends per account, max {SEND_RULES.maxFollowUps} follow-ups, no re-contact within {SEND_RULES.recontactDays} days, one email per domain per {SEND_RULES.sameDomainDays} days.
        </p>
      </Section>

      <Section title="Query templates">
        <p className="mb-4 text-sm text-bone-muted">
          Custom buyer questions used before the defaults. Use a niche such as “dentist”, or * for every niche. Templates must contain {'{niche}'} and {'{city}'}.
        </p>
        {queries.length === 0 ? (
          <Empty>No custom templates. The defaults below are used.</Empty>
        ) : (
          <TableWrap>
            <table className="table mb-4">
              <thead>
                <tr>
                  <th>Niche</th>
                  <th>Template</th>
                  <th>Active</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {queries.map((q) => (
                  <tr key={String(q._id)}>
                    <td className="font-semibold">{q.niche}</td>
                    <td className="min-w-[260px] text-bone-muted">{q.template}</td>
                    <td>
                      <span className={q.active ? 'badge-ok' : 'badge'}>{q.active ? 'active' : 'off'}</span>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <ActionButton url={`/api/admin/queries/${q._id}`} method="PATCH" body={{ active: !q.active }} label={q.active ? 'Turn off' : 'Turn on'} />
                        <ActionButton url={`/api/admin/queries/${q._id}`} method="DELETE" label="Delete" className="btn-danger btn-sm" confirm="Delete this template?" />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <ApiForm
          url="/api/admin/queries"
          fields={[
            { name: 'niche', label: 'Niche (or *)', required: true, placeholder: 'dentist' },
            { name: 'template', label: 'Template', required: true, placeholder: 'Who is the best {niche} for children in {city}?' },
            { name: 'active', label: 'Active', type: 'checkbox', defaultValue: true },
          ]}
          submitLabel="Add template"
          success="Template added"
          reset
        />
        <details className="mt-5">
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-bone-muted">Default templates</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-bone-muted">
            {DEFAULT_QUERY_TEMPLATES.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </details>
      </Section>

      <Section title={`Suppression list (${suppressionTotal})`}>
        <p className="mb-4 text-sm text-bone-muted">Addresses that will never be emailed. Unsubscribes and bounces are permanent; only manual entries can be removed.</p>
        <ApiForm
          url="/api/admin/suppressions"
          fields={[
            { name: 'email', label: 'Email address', type: 'email', required: true },
            { name: 'wholeDomain', label: 'Suppress the whole domain', type: 'checkbox' },
          ]}
          submitLabel="Add to suppression list"
          success="Added"
          reset
        />
        <form method="get" className="mt-6 flex max-w-md gap-2">
          <input name="q" className="input" placeholder="Search address" defaultValue={search} />
          <button type="submit" className="btn-outline">
            Search
          </button>
        </form>
        {suppressions.length === 0 ? (
          <Empty>{search ? 'No matching entries.' : 'The list is empty.'}</Empty>
        ) : (
          <TableWrap>
            <table className="table mt-4">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Reason</th>
                  <th>Added</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {suppressions.map((s) => (
                  <tr key={String(s._id)}>
                    <td>
                      {s.email}
                      {s.domain && <span className="badge-warn ml-2">whole domain: {s.domain}</span>}
                    </td>
                    <td>
                      <span className="badge">{s.reason}</span>
                    </td>
                    <td className="whitespace-nowrap text-xs text-bone-dim">{fmtDate(s.createdAt, false)}</td>
                    <td>{s.reason === 'manual' && <ActionButton url={`/api/admin/suppressions/${s._id}`} method="DELETE" label="Remove" confirm={`Remove ${s.email} from the suppression list?`} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        {suppressions.length === 100 && <p className="mt-2 text-xs text-bone-dim">Showing the newest 100. Use search to find older entries.</p>}
      </Section>
    </>
  );
}
