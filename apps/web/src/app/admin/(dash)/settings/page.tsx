import { ASSUMED_TOOLS, RESEARCH, SEAT_RULES, SEND_RULES, TARGET, VELOX_PRICING } from '@velox/core/config';
import { connectDb } from '@velox/core/db';
import { getSettings } from '@velox/core/models';
import { PageHeader, Section } from '@/components/admin/parts';
import { ApiForm, Toggle } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await adminOrRedirect();
  await connectDb();
  const settings = await getSettings();
  const has = (name: string) => !!(process.env[name] ?? '').trim();
  const isMock = (process.env.SCAN_MOCK ?? '').trim() === '1';
  // Yes / no only. Values of secrets are never rendered.
  const integrations: Array<[string, boolean]> = [
    ['MongoDB (MONGODB_URI)', has('MONGODB_URI')],
    ['Session secret + encryption key', has('SESSION_SECRET') && has('ENCRYPTION_KEY')],
    ['Gemini key + model (research and email writing)', has('GEMINI_API_KEY') && has('GEMINI_WRITER_MODEL')],
    ['Google Places API (finding agencies)', has('GOOGLE_PLACES_API_KEY')],
    ['Resend (alerts and the daily report to you)', has('RESEND_API_KEY')],
    ['Business postal address (required in every outreach email)', has('BUSINESS_POSTAL_ADDRESS')],
    ['Public address of this dashboard (APP_URL, used in unsubscribe links)', has('APP_URL') && !/localhost|127\.0\.0\.1/.test(process.env.APP_URL ?? '')],
  ];
  const rules: Array<[string, string]> = [
    ['Target agency size', `${TARGET.idealMinStaff}–${TARGET.idealMaxStaff} staff (auto-skip under ${TARGET.skipBelowStaff} or over ${TARGET.skipAboveStaff})`],
    ['Qualifies when replaceable software bill is at least', `$${TARGET.minReplaceableMonthlyUsd}/month`],
    ['VELOX monthly fee', `${VELOX_PRICING.feeShareOfReplacedBill * 100}% of the bill replaced, minimum $${VELOX_PRICING.minMonthlyUsd}`],
    ['Setup / migration', `$${VELOX_PRICING.setupMinUsd}–${VELOX_PRICING.setupMaxUsd}, 50% upfront`],
    ['Ramp-up per account', `${SEND_RULES.rampPerDay.join(' → ')} emails/day, hard cap ${SEND_RULES.hardMaxPerDay}`],
    ['Gap between sends per account', `${SEND_RULES.minGapMinutes}–${SEND_RULES.maxGapMinutes} minutes`],
    ['Follow-ups', `after ${SEND_RULES.followUpBusinessDays[0]} business days, then ${SEND_RULES.followUpBusinessDays[1]} more (maximum ${SEND_RULES.maxFollowUps})`],
    ['Never re-contact within', `${SEND_RULES.recontactDays} days (same agency domain: ${SEND_RULES.sameDomainDays} days)`],
  ];

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Connected services">
          <ul className="space-y-2 text-sm">
            {integrations.map(([name, ok]) => (
              <li key={name} className="flex items-center justify-between gap-3">
                <span>{name}</span>
                <span className={ok ? 'badge-ok' : 'badge-bad'}>{ok ? 'set' : 'missing'}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-bone-dim">Set these as environment variables. Values are never shown here.</p>
        </Section>

        <Section title="Limits">
          <ApiForm
            url="/api/admin/settings"
            method="PATCH"
            fields={[
              { name: 'sendWindowStartHour', label: 'Start hour (recipient local time)', type: 'number', step: '1', required: true, defaultValue: settings.sendWindowStartHour },
              { name: 'sendWindowEndHour', label: 'End hour', type: 'number', step: '1', required: true, defaultValue: settings.sendWindowEndHour },
              { name: 'placesMaxResults', label: 'Agencies per city search (max 60)', type: 'number', step: '1', required: true, defaultValue: settings.placesMaxResults },
              { name: 'researchPerDay', label: 'Agencies researched per day (autopilot)', type: 'number', step: '1', required: true, defaultValue: settings.researchPerDay ?? RESEARCH.researchPerDay },
              { name: 'placesSearchesPerDay', label: 'City searches per day (autopilot)', type: 'number', step: '1', required: true, defaultValue: settings.placesSearchesPerDay ?? RESEARCH.placesSearchesPerDay, help: 'Each search is a paid Google Places request.' },
            ]}
          />
          <p className="mt-3 text-xs text-bone-dim">Emails only go out Monday to Friday inside this window, judged in each agency&rsquo;s own time zone.</p>
        </Section>
      </div>

      <Section title="Qualification rules you can switch">
        <div className="max-w-xl">
          <Toggle
            url="/api/admin/settings"
            name="skipInternalTools"
            value={settings.skipInternalTools !== false}
            label="Skip agencies with their own tools team"
            hint="On (the briefing's rule): an agency whose website talks about building its own tools or technology is skipped, because it is likely to say “we will do it ourselves”. Off: such agencies stay in, with the quote shown as a warning. Switching re-decides every researched agency at once."
          />
        </div>
      </Section>

      <Section title="Sending">
        <div className="grid max-w-3xl gap-4 md:grid-cols-2">
          <Toggle url="/api/admin/settings" name="pauseAllSending" value={!!settings.pauseAllSending} danger label="Pause all sending" hint="The stop switch. While on, no email leaves from any account. Replies are still collected." />
          <Toggle
            url="/api/admin/settings"
            name="autoApprove"
            value={!!settings.autoApprove}
            label="Approve drafts automatically"
            hint="Off: every first email waits for you to read and approve it. On: a draft that passes every automatic check (only tools that were found, only figures from the estimate, no links) is approved without you reading it. Drafts with a problem always wait for you."
          />
        </div>
        {isMock && <p className="mt-4 text-sm text-warn">Test mode is on (SCAN_MOCK=1): emails are recorded as sent but nothing really leaves, and inboxes are not read. Remove SCAN_MOCK to go live.</p>}
      </Section>

      <Section title="Rules built into the code">
        <dl className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
          {rules.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-ink-600 py-1.5">
              <dt className="text-bone-muted">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-bone-dim">These follow the project briefing and are changed in packages/core/src/config/index.ts, not here.</p>
      </Section>

      <Section title="How seats are estimated">
        <p className="mb-4 max-w-3xl text-sm text-bone-muted">
          Seats = headcount × the share below (low / middle / high). These shares are working assumptions, not measured figures. When no project tool or time tracker is found, one typical tool is added and labelled
          &ldquo;assumed&rdquo; ({ASSUMED_TOOLS.map((a) => a.toolKey).join(', ')}).
        </p>
        <dl className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
          {Object.entries(SEAT_RULES)
            .filter(([group]) => group !== 'other')
            .map(([group, r]) => (
              <div key={group} className="flex justify-between gap-4 border-b border-ink-600 py-1.5">
                <dt className="text-bone-muted">
                  {group.replace(/_/g, ' ')} <span className="text-bone-dim">({r.who})</span>
                </dt>
                <dd className="whitespace-nowrap text-right">
                  {Math.round(r.low * 100)}% / {Math.round(r.base * 100)}% / {Math.round(r.high * 100)}%
                </dd>
              </div>
            ))}
        </dl>
        <p className="mt-4 text-xs text-bone-dim">
          Research pace: one DNS lookup per {RESEARCH.dnsGapMs / 1000} second and one page per {RESEARCH.webGapMs / 1000} seconds per agency, at most {RESEARCH.maxPages} pages, robots.txt respected.
        </p>
      </Section>
    </>
  );
}
