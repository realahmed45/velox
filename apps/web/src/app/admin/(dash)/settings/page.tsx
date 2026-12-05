import { SEND_RULES, TARGET, VELOX_PRICING } from '@velox/core/config';
import { connectDb } from '@velox/core/db';
import { getSettings } from '@velox/core/models';
import { PageHeader, Section } from '@/components/admin/parts';
import { ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await adminOrRedirect();
  await connectDb();
  const settings = await getSettings();
  const has = (name: string) => !!(process.env[name] ?? '').trim();
  // Yes / no only. Values of secrets are never rendered.
  const integrations: Array<[string, boolean]> = [
    ['MongoDB (MONGODB_URI)', has('MONGODB_URI')],
    ['Session secret + encryption key', has('SESSION_SECRET') && has('ENCRYPTION_KEY')],
    ['Gemini key + model (research and email writing)', has('GEMINI_API_KEY') && has('GEMINI_WRITER_MODEL')],
    ['Google Places API (finding agencies)', has('GOOGLE_PLACES_API_KEY')],
    ['Resend (alerts and the daily report to you)', has('RESEND_API_KEY')],
    ['Business postal address (required in every outreach email)', has('BUSINESS_POSTAL_ADDRESS')],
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

        <Section title="Send window">
          <ApiForm
            url="/api/admin/settings"
            method="PATCH"
            fields={[
              { name: 'sendWindowStartHour', label: 'Start hour (recipient local time)', type: 'number', step: '1', required: true, defaultValue: settings.sendWindowStartHour },
              { name: 'sendWindowEndHour', label: 'End hour', type: 'number', step: '1', required: true, defaultValue: settings.sendWindowEndHour },
              { name: 'placesMaxResults', label: 'Agencies per city search (max 60)', type: 'number', step: '1', required: true, defaultValue: settings.placesMaxResults },
            ]}
          />
          <p className="mt-3 text-xs text-bone-dim">Emails only go out Monday to Friday inside this window. Sending itself is built in Phase 4.</p>
        </Section>
      </div>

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
    </>
  );
}
