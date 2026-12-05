import { connectDb } from '@velox/core/db';
import { Campaign, Prospect } from '@velox/core/models';
import { campaignProgress } from '@velox/core/outreach/overview';
import Link from 'next/link';
import { fmtDate, label } from '@/components/admin/format';
import { Empty, PageHeader, Section } from '@/components/admin/parts';
import { ApiForm, type Field } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campaigns' };

const TIMEZONES = [
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Amsterdam',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Vancouver',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Perth',
  'Pacific/Auckland',
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Africa/Johannesburg',
];

type CampaignFields = { name: string; niche: string; city: string; country: string; timezone: string; dailyLimit: number; active: boolean };

function fields(c?: CampaignFields): Field[] {
  return [
    { name: 'name', label: 'Campaign name', required: true, defaultValue: c?.name, placeholder: 'Dentists, Manchester' },
    { name: 'niche', label: 'Niche (singular)', required: true, defaultValue: c?.niche, placeholder: 'dentist' },
    { name: 'city', label: 'City', required: true, defaultValue: c?.city, placeholder: 'Manchester' },
    { name: 'country', label: 'Country', defaultValue: c?.country, placeholder: 'United Kingdom' },
    {
      name: 'timezone',
      label: 'Timezone (recipient local time)',
      required: true,
      defaultValue: c?.timezone ?? 'Europe/London',
      datalist: TIMEZONES,
      help: 'Emails go out Monday to Friday inside the send window in this timezone.',
    },
    {
      name: 'dailyLimit',
      label: 'Daily email limit',
      type: 'number',
      step: '1',
      required: true,
      defaultValue: c?.dailyLimit ?? 30,
      help: 'Also capped by the accounts’ ramp-up limits.',
    },
    { name: 'active', label: 'Active', type: 'checkbox', defaultValue: c?.active ?? true },
  ];
}

export default async function CampaignsPage() {
  await adminOrRedirect();
  await connectDb();
  const [campaigns, counts] = await Promise.all([
    Campaign.find({}).sort({ active: -1, createdAt: -1 }).lean(),
    Prospect.aggregate<{ _id: { c: unknown; s: string }; n: number }>([{ $group: { _id: { c: '$campaignId', s: '$status' }, n: { $sum: 1 } } }]),
  ]);
  const progress = await campaignProgress();
  const progressFor = (id: string) => progress.campaigns.find((p) => p.id === id);
  const countsFor = (id: string) => counts.filter((x) => String(x._id.c) === id).sort((a, b) => b.n - a.n);

  return (
    <>
      <PageHeader title="Campaigns" sub="One campaign = one niche in one city." />
      <div className="card mb-6 text-sm text-bone-muted">
        <p>
          <span className="font-bold text-bone">How long a campaign runs:</span> about two working weeks. Leads are found and scanned on day 1, first emails go out over the next sending days, the first follow-up
          goes 3 business days after that and the last one 5 business days later. Then it is finished and you start a new city or niche.
        </p>
        <p className="mt-2">
          {progress.autopilot ? (
            <>
              <span className="badge-ok mr-2">Autopilot on</span>The worker finds, scans and queues every active campaign each weekday. You only add campaigns and answer replies.
            </>
          ) : (
            <>
              <span className="badge-warn mr-2">Autopilot off</span>Nothing moves until you press Find leads, Scan leads and Start sending on the Today page, or switch Autopilot on there.
            </>
          )}{' '}
          Your accounts can send {progress.capacityPerDay} emails a day right now.
        </p>
      </div>
      <Section title="New campaign">
        <ApiForm url="/api/admin/campaigns" fields={fields()} submitLabel="Create campaign" success="Campaign created" reset />
      </Section>

      {campaigns.length === 0 && <Empty>No campaigns yet.</Empty>}
      {campaigns.map((c) => {
        const id = String(c._id);
        const cs = countsFor(id);
        const total = cs.reduce((s, x) => s + x.n, 0);
        const p = progressFor(id);
        return (
          <Section
            key={id}
            title={c.name}
            right={
              <div className="flex items-center gap-2">
                {p && <span className={p.stage === 'finished' ? 'badge-warn' : p.stage === 'off' || p.stage === 'not_started' ? 'badge' : 'badge-ok'}>{p.stageLabel}</span>}
                {p?.day && (
                  <span className="badge">
                    day {p.day} of about {p.expectedDays}
                  </span>
                )}
                <Link href={`/admin/prospects?campaign=${id}`} className="btn-outline btn-sm">
                  {total} prospects
                </Link>
              </div>
            }
          >
            <p className="text-sm text-bone-muted">
              {c.niche} in {c.city}
              {c.country ? `, ${c.country}` : ''} · {c.timezone} · up to {c.dailyLimit}/day
            </p>
            {p && (
              <p className="mt-2 text-sm">
                <span className="font-bold">Next: </span>
                {p.next}
                {p.expectedEnd && p.stage !== 'finished' && p.stage !== 'off' ? ` Expected to finish around ${fmtDate(p.expectedEnd)}.` : ''}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {cs.length === 0 && <span className="text-xs text-bone-dim">No prospects yet.</span>}
              {cs.map((x) => (
                <Link key={x._id.s} href={`/admin/prospects?campaign=${id}&status=${x._id.s}`} className="badge hover:border-gold hover:text-gold">
                  {label(x._id.s)} {x.n}
                </Link>
              ))}
            </div>
            <p className="mt-3 text-xs text-bone-dim">
              Leads found {fmtDate(c.lastFoundAt)} · scanned {fmtDate(c.lastScannedAt)} · queued {fmtDate(c.lastQueuedAt)}
            </p>
            <details className="mt-4 border-t border-ink-600 pt-4">
              <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-bone-muted">Edit</summary>
              <div className="mt-4">
                <ApiForm
                  url={`/api/admin/campaigns/${id}`}
                  method="PATCH"
                  fields={fields({ name: c.name, niche: c.niche, city: c.city, country: c.country, timezone: c.timezone, dailyLimit: c.dailyLimit, active: c.active })}
                />
              </div>
            </details>
          </Section>
        );
      })}
    </>
  );
}
