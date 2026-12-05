import { connectDb } from '@velox/core/db';
import { Agency, EmailAccount, getSettings, Prospect, Replacement, Tool } from '@velox/core/models';
import Link from 'next/link';
import { fmtDate } from '@/components/admin/format';
import { JobsPanel } from '@/components/admin/JobsPanel';
import { PageHeader, Section, Stat } from '@/components/admin/parts';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Today' };

export default async function TodayPage() {
  await adminOrRedirect();
  await connectDb();
  const [settings, tools, replacements, agencies, prospects, accounts] = await Promise.all([
    getSettings(),
    Tool.countDocuments({}),
    Replacement.countDocuments({}),
    Agency.countDocuments({}),
    Prospect.countDocuments({}),
    EmailAccount.countDocuments({}),
  ]);
  const hasGemini = !!process.env.GEMINI_API_KEY && !!process.env.GEMINI_WRITER_MODEL;
  const hasPlaces = !!process.env.GOOGLE_PLACES_API_KEY;

  const phases: Array<[string, string, 'done' | 'next' | 'later']> = [
    ['1. Foundation', 'Database, job queue, dashboard login, price data import.', 'done'],
    ['2. Research engine', 'Find agencies, estimate headcount, detect their software, estimate the bill, qualify.', 'next'],
    ['3. Email writer', 'A different drafted email per agency, follow-ups, the one-page PDF estimate, approve / edit.', 'later'],
    ['4. Sending + inbox', 'Six Gmail accounts, sending rules, replies, unsubscribe, daily report.', 'later'],
    ['5. Go live', 'All accounts at ramp-up stage 1, UK agencies first.', 'later'],
  ];

  return (
    <>
      <PageHeader title="Today" sub="VELOX SaaS Exit: outreach system" />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Tools priced" value={tools} tone={tools ? 'ok' : 'bad'} sub={tools ? undefined : 'Not loaded yet'} />
        <Stat label="Replacements" value={replacements} tone={replacements ? 'ok' : 'bad'} sub={replacements ? undefined : 'Not loaded yet'} />
        <Stat label="Agencies" value={agencies} />
        <Stat label="Prospects" value={prospects} />
        <Stat label="Gmail accounts" value={accounts} />
      </div>

      {(!tools || !replacements) && (
        <div className="mb-6 border border-bad p-4 text-sm text-bad">
          The price data is not loaded. Put <strong>agencies_tools.csv</strong> and <strong>opensource_replacements.csv</strong> in the <strong>data</strong> folder and press Import price data below, or
          upload them on the{' '}
          <Link href="/admin/data" className="underline">
            Price data
          </Link>{' '}
          page. Nothing can be estimated without them.
        </div>
      )}

      <Section title="Background jobs">
        <JobsPanel
          buttons={[
            { type: 'test.echo', label: 'Run test job', hint: 'Proves the dashboard, the database and the worker are connected.' },
            { type: 'data.import', label: 'Import price data', hint: 'Loads the two CSV files from the data folder.' },
          ]}
        />
        <p className="mt-3 text-xs text-bone-dim">
          Price data last imported: {settings.dataImportedAt ? `${fmtDate(settings.dataImportedAt)} (${settings.dataImportSummary})` : 'never'}
        </p>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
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
        <Section title="Keys needed for the next phases">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between gap-3">
              <span>Gemini (reads team pages, writes emails)</span>
              <span className={hasGemini ? 'badge-ok' : 'badge-bad'}>{hasGemini ? 'set' : 'missing'}</span>
            </li>
            <li className="flex items-center justify-between gap-3">
              <span>Google Places (finds agencies)</span>
              <span className={hasPlaces ? 'badge-ok' : 'badge-bad'}>{hasPlaces ? 'set' : 'missing'}</span>
            </li>
          </ul>
          <p className="mt-4 text-xs text-bone-dim">Values are never shown here. Set them in the .env file (local) or the Render environment group.</p>
        </Section>
      </div>
    </>
  );
}
