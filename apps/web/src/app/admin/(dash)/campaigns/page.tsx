import { connectDb } from '@velox/core/db';
import { Agency, Campaign } from '@velox/core/models';
import { nextSearch } from '@velox/core/research/leads';
import { MARKETS } from '@velox/core/research/markets';
import { marketStats, recommendMarket, type PlaceStats } from '@velox/core/research/stats';
import Link from 'next/link';
import { AgencyCsvImport } from '@/components/admin/AgencyCsvImport';
import { CampaignForm, type MarketOption } from '@/components/admin/CampaignForm';
import { badgeClass, fmtDate, money } from '@/components/admin/format';
import { Empty, PageHeader, Section, TableWrap } from '@/components/admin/parts';
import { ActionButton } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campaigns' };

const rate = (s: PlaceStats) => (s.qualifyRate === null ? (s.researched ? 'too few yet' : '—') : `${s.qualifyRate}%`);

export default async function CampaignsPage() {
  await adminOrRedirect();
  await connectDb();
  const [stats, campaigns, perCampaign] = await Promise.all([
    marketStats(),
    Campaign.find({}).sort({ createdAt: -1 }).lean(),
    Agency.aggregate<{ _id: { c: unknown; s: string }; n: number }>([{ $match: { campaignId: { $ne: null } } }, { $group: { _id: { c: '$campaignId', s: '$status' }, n: { $sum: 1 } } }]),
  ]);
  const recommended = recommendMarket(stats);
  const searchedCities = new Set(campaigns.flatMap((c) => c.cities.map((city) => `${c.country}|${city}`)));
  const count = (id: unknown, ...statuses: string[]) => perCampaign.filter((p) => String(p._id.c) === String(id) && (!statuses.length || statuses.includes(p._id.s))).reduce((a, p) => a + p.n, 0);

  const options: MarketOption[] = MARKETS.map((m) => {
    const s = stats.find((x) => x.code === m.code)!;
    return {
      code: m.code,
      name: m.name,
      summary: s.researched ? `${s.researched} researched${s.qualifyRate !== null ? `, ${s.qualifyRate}% qualified` : ''}` : '',
      cities: m.cities.map((c) => {
        const cs = s.cities.find((x) => x.city === c.name);
        const inCampaign = searchedCities.has(`${m.code}|${c.name}`);
        return { name: c.name, searched: inCampaign, note: cs?.found ? `${cs.found} found, ${cs.qualified} qualified` : inCampaign ? 'in a campaign' : '' };
      }),
    };
  });
  const withData = stats.filter((s) => s.found > 0);

  return (
    <>
      <PageHeader title="Campaigns" sub="Choose the country and cities. Autopilot does the rest: finds agencies, researches each one, keeps the ones worth emailing." />

      <Section title="Results by country">
        <p className="mb-4 max-w-3xl text-sm text-bone-muted">
          <span className="text-bone">Suggested next: {stats.find((s) => s.code === recommended.code)?.name}.</span> {recommended.reason} These numbers are measured by this system as it works; a qualify rate appears once 10
          agencies in a place are researched.
        </p>
        <TableWrap>
          <table className="table">
            <thead>
              <tr>
                <th>Country</th>
                <th>Region</th>
                <th>Agencies found</th>
                <th>Researched</th>
                <th>Qualified</th>
                <th>Qualify rate</th>
                <th>Avg. replaceable bill (qualified)</th>
                <th>Waiting</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.code} className={s.found ? '' : 'text-bone-dim'}>
                  <td className="font-semibold">
                    {s.found ? (
                      <Link href={`/admin/prospects?country=${s.code}`} className="hover:text-gold">
                        {s.name}
                      </Link>
                    ) : (
                      s.name
                    )}
                    {s.code === recommended.code && <span className="badge-gold ml-2">suggested</span>}
                  </td>
                  <td>{s.region || '—'}</td>
                  <td>{s.found || 'not started'}</td>
                  <td>{s.researched || '—'}</td>
                  <td>{s.qualified || '—'}</td>
                  <td>{rate(s)}</td>
                  <td>{s.avgReplaceableUsd ? `${money(s.avgReplaceableUsd)} / month` : '—'}</td>
                  <td>{s.waiting || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Section>

      {withData.length > 0 && (
        <Section title="Results by city">
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>City</th>
                  <th>Country</th>
                  <th>Agencies found</th>
                  <th>Researched</th>
                  <th>Qualified</th>
                  <th>Qualify rate</th>
                  <th>Avg. replaceable bill (qualified)</th>
                </tr>
              </thead>
              <tbody>
                {withData
                  .flatMap((s) => s.cities.filter((c) => c.found > 0).map((c) => ({ ...c, country: s.name })))
                  .sort((a, b) => b.qualified - a.qualified || b.found - a.found)
                  .map((c) => (
                    <tr key={`${c.country}-${c.city}`}>
                      <td className="font-semibold">{c.city}</td>
                      <td>{c.country}</td>
                      <td>{c.found}</td>
                      <td>{c.researched || '—'}</td>
                      <td>{c.qualified || '—'}</td>
                      <td>{rate(c)}</td>
                      <td>{c.avgReplaceableUsd ? `${money(c.avgReplaceableUsd)} / month` : '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </TableWrap>
        </Section>
      )}

      <Section title="Start a campaign">
        <p className="mb-4 max-w-3xl text-sm text-bone-muted">
          The first six cities not yet covered are ticked for you. The order of cities is a starting guess at where most agencies are, not a measured ranking; the tables above show what the system actually finds. Each city
          is searched once per phrase (up to 60 results each, a Google Places limit).
        </p>
        <CampaignForm markets={options} recommended={recommended.code} />
      </Section>

      <Section title={`Campaigns (${campaigns.length})`}>
        {campaigns.length === 0 ? (
          <Empty>No campaign yet. Start one above, or import a list below.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>City searches done</th>
                  <th>Next search</th>
                  <th>Found</th>
                  <th>Researched</th>
                  <th>Qualified</th>
                  <th>Started</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => {
                  const next = nextSearch(c);
                  const lastError = [...c.searches].reverse().find((s) => s.error)?.error;
                  return (
                    <tr key={String(c._id)}>
                      <td>
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-xs text-bone-dim">{c.cities.join(', ')}</p>
                        {lastError && <p className="text-xs text-bad">Last search failed: {lastError}</p>}
                      </td>
                      <td>
                        <span className={badgeClass(c.status)}>{c.status}</span>
                      </td>
                      <td>
                        {c.searches.filter((s) => !s.error).length} of {c.cities.length * c.queries.length}
                      </td>
                      <td>{next ? `${next.query} in ${next.city}` : '—'}</td>
                      <td>{count(c._id)}</td>
                      <td>{count(c._id, 'qualified', 'skipped', 'researched')}</td>
                      <td>{count(c._id, 'qualified')}</td>
                      <td className="whitespace-nowrap">{fmtDate(c.createdAt, false)}</td>
                      <td>
                        {c.status === 'active' && <ActionButton url={`/api/admin/campaigns/${c._id}`} method="PATCH" body={{ status: 'paused' }} label="Pause" />}
                        {c.status === 'paused' && <ActionButton url={`/api/admin/campaigns/${c._id}`} method="PATCH" body={{ status: 'active' }} label="Resume" />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title="Import your own list">
        <p className="mb-4 max-w-3xl text-sm text-bone-muted">
          For lists you collect by hand from Clutch, DesignRush or Sortlist. Those sites are never scraped automatically: their terms forbid it. A website column is required; name, city, country and size (for example
          &ldquo;50 - 249&rdquo;) are used when present. Agencies already in the system are not added twice.
        </p>
        <AgencyCsvImport countries={MARKETS.map((m) => ({ code: m.code, name: m.name }))} />
      </Section>
    </>
  );
}
