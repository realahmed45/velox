import { connectDb } from '@velox/core/db';
import { Agency, Campaign, getSettings, Job, Replacement, Tool } from '@velox/core/models';
import { researchBudget } from '@velox/core/research/autopilot';
import { nextSearch } from '@velox/core/research/leads';
import Link from 'next/link';
import { fmtDate } from '@/components/admin/format';
import { JobsPanel } from '@/components/admin/JobsPanel';
import { PageHeader, Section, Stat } from '@/components/admin/parts';
import { Toggle } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Today' };

export default async function TodayPage() {
  await adminOrRedirect();
  await connectDb();
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [settings, tools, replacements, waiting, qualified, skipped, needSize, failed, found24h, researched24h, qualified24h, campaigns, budget, lastTick] = await Promise.all([
    getSettings(),
    Tool.countDocuments({}),
    Replacement.countDocuments({}),
    Agency.countDocuments({ status: { $in: ['new', 'researching'] } }),
    Agency.countDocuments({ status: 'qualified' }),
    Agency.countDocuments({ status: 'skipped' }),
    Agency.countDocuments({ status: 'researched' }),
    Agency.countDocuments({ status: 'failed' }),
    Agency.countDocuments({ createdAt: { $gte: since } }),
    Agency.countDocuments({ researchedAt: { $gte: since } }),
    Agency.countDocuments({ researchedAt: { $gte: since }, status: 'qualified' }),
    Campaign.find({ status: 'active' }).sort({ createdAt: 1 }).lean(),
    researchBudget(),
    Job.findOne({ type: 'autopilot.tick', status: 'done' }).sort({ finishedAt: -1 }).lean(),
  ]);
  const hasGemini = !!process.env.GEMINI_API_KEY && !!process.env.GEMINI_WRITER_MODEL;
  const hasPlaces = !!process.env.GOOGLE_PLACES_API_KEY;
  const next = campaigns.map((c) => ({ c, s: nextSearch(c) })).find((x) => x.s);

  const phases: Array<[string, string, 'done' | 'next' | 'later']> = [
    ['1. Foundation', 'Database, job queue, dashboard login, price data import.', 'done'],
    ['2. Research engine', 'Find agencies, estimate headcount, detect their software, estimate the bill, qualify.', 'done'],
    ['3. Email writer', 'A different drafted email per agency, follow-ups, the one-page PDF estimate, approve / edit.', 'next'],
    ['4. Sending + inbox', 'Six Gmail accounts, sending rules, replies, unsubscribe, daily report.', 'later'],
    ['5. Go live', 'All accounts at ramp-up stage 1, UK agencies first.', 'later'],
  ];

  return (
    <>
      <PageHeader title="Today" sub="VELOX SaaS Exit: outreach system" />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Waiting for research" value={waiting} sub={`${found24h} found in the last 24 hours`} />
        <Stat label="Researched (24 hours)" value={researched24h} sub={`${budget.usedToday} of ${budget.limit} used today`} />
        <Stat label="Qualified" value={qualified} tone={qualified ? 'ok' : undefined} sub={`${qualified24h} in the last 24 hours`} />
        <Stat label="Skipped" value={skipped} sub="with a reason each" />
        <Stat label="Need a headcount" value={needSize} tone={needSize ? 'gold' : undefined} sub={failed ? `${failed} could not be reached` : 'team size not on the website'} />
      </div>

      {(!tools || !replacements) && (
        <div className="mb-6 border border-bad p-4 text-sm text-bad">
          The price data is not loaded. Press Import price data below, or upload the files on the{' '}
          <Link href="/admin/data" className="underline">
            Price data
          </Link>{' '}
          page. Nothing can be estimated without them.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Autopilot">
          <Toggle
            url="/api/admin/settings"
            name="autopilot"
            value={!!settings.autopilot}
            label="Autopilot"
            hint={`When on, the system researches waiting agencies by itself (up to ${budget.limit} a day) and searches the next city of the active campaign when the waiting list runs low (up to ${settings.placesSearchesPerDay ?? 4} searches a day). It checks every 10 minutes.`}
          />
          <ul className="mt-4 space-y-1.5 text-sm text-bone-muted">
            <li>
              Active campaign:{' '}
              {campaigns.length ? (
                <span className="text-bone">{campaigns.map((c) => c.name).join('; ')}</span>
              ) : (
                <Link href="/admin/campaigns" className="text-gold underline">
                  none yet, start one
                </Link>
              )}
            </li>
            <li>Next city search: {next ? <span className="text-bone">{`${next.s!.query} in ${next.s!.city}`}</span> : 'nothing left to search'}</li>
            <li>Last autopilot check: {lastTick ? `${fmtDate(lastTick.finishedAt)} (${Object.entries((lastTick.result ?? {}) as Record<string, unknown>).map(([k, v]) => `${k}: ${v}`).join(', ')})` : 'not yet'}</li>
          </ul>
          {!hasPlaces && <p className="mt-3 text-sm text-warn">Google Places key is missing, so the system cannot find agencies by itself yet. Until it is added, import lists as CSV on the Campaigns page.</p>}
        </Section>

        <Section title="Keys">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between gap-3">
              <span>Gemini (reads team pages; writes emails in Phase 3)</span>
              <span className={hasGemini ? 'badge-ok' : 'badge-bad'}>{hasGemini ? 'set' : 'missing'}</span>
            </li>
            <li className="flex items-center justify-between gap-3">
              <span>Google Places (finds agencies by city)</span>
              <span className={hasPlaces ? 'badge-ok' : 'badge-bad'}>{hasPlaces ? 'set' : 'missing'}</span>
            </li>
          </ul>
          <p className="mt-4 text-xs text-bone-dim">Values are never shown here. Set them in the .env file (local) or the Render environment group.</p>
        </Section>
      </div>

      <Section title="Run a step now">
        <JobsPanel
          buttons={[
            { type: 'find', label: '1. Find agencies', hint: next ? `Runs the next search: ${next.s!.query} in ${next.s!.city}.` : 'Searches the next city of the active campaign.', url: '/api/admin/research', body: { action: 'find' }, disabled: hasPlaces ? undefined : 'Needs the Google Places key.' },
            { type: 'research', label: '2. Research next 10', hint: 'DNS, website, team size, tools and bill estimate for the next 10 waiting agencies.', url: '/api/admin/research', body: { action: 'research', count: 10 } },
            { type: 'queue-emails', label: '3. Queue emails', hint: '', disabled: 'Built in Phases 3 and 4.' },
            { type: 'data.import', label: 'Import price data', hint: `Last imported: ${settings.dataImportedAt ? `${fmtDate(settings.dataImportedAt)} (${settings.dataImportSummary})` : 'never'}` },
          ]}
        />
      </Section>

      <Section title="Build progress">
        <ul className="space-y-3 text-sm">
          {phases.map(([name, what, state]) => (
            <li key={name} className="flex items-start justify-between gap-4">
              <div>
                <p className="font-bold">{name}</p>
                <p className="text-bone-muted">{what}</p>
              </div>
              <span className={state === 'done' ? 'badge-ok' : state === 'next' ? 'badge-gold' : 'badge'}>{state === 'done' ? 'built' : state === 'next' ? 'next' : 'later'}</span>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
