import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cheapestPlanWhere, COLUMNS, type Column, type ExportKind } from '@velox/core/config';
import { getLeads, type LeadFilters } from '@velox/core/leads';
import { planOf } from '@velox/core/usage';
import { AutoRefresh } from '@/components/AutoRefresh';
import { LeadsTable } from '@/components/LeadsTable';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/basics';
import { Button, buttonVariants } from '@/components/ui/button';
import { searchFor } from '@/lib/access';
import { requireUser } from '@/lib/user';
import { pushLeads } from './actions';

export const metadata = { title: 'Results' };

type Params = Record<string, string | undefined>;
const tri = (v: string | undefined) => (v === 'yes' ? true : v === 'no' ? false : undefined);

function parseFilters(sp: Params): LeadFilters {
  return {
    minRating: sp.rating ? Number(sp.rating) || undefined : undefined,
    hasWebsite: tri(sp.website),
    runsAds: tri(sp.ads),
    hasWhatsapp: tri(sp.whatsapp),
    hasEmail: tri(sp.email),
    sort: (COLUMNS as readonly string[]).includes(sp.sort ?? '') ? (sp.sort as Column) : undefined,
    dir: sp.dir === 'asc' ? 'asc' : 'desc',
  };
}

const EXPORTS: Array<{ kind: ExportKind; label: string }> = [
  { kind: 'csv', label: 'Download CSV' },
  { kind: 'sheets', label: 'Google Sheets' },
  { kind: 'ghl', label: 'Push to GoHighLevel' },
  { kind: 'webhook', label: 'Push to webhook' },
  { kind: 'whitelabel', label: 'White-label CSV' },
];

function Select({ name, label, value }: { name: string; label: string; value?: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <select name={name} defaultValue={value ?? ''} className="h-8 rounded-md border border-input bg-background px-2 text-sm">
        <option value="">Any</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </label>
  );
}

export default async function ResultsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const search = await searchFor(user, id);
  if (!search) notFound();

  const plan = await planOf(user.id);
  const filters = parseFilters(sp);
  const { columns, rows, total, checking } = await getLeads(id, plan.id, filters);
  const waiting = search.status === 'queued' || search.status === 'running';
  const can = (c: Column) => plan.columns.includes(c);

  const query = (extra: Params) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, notice: undefined, problem: undefined, ...extra })) if (v) q.set(k, v);
    return `/search/${id}?${q}`;
  };

  return (
    <div className="space-y-5">
      {(waiting || checking > 0) && <AutoRefresh />}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/search" className="text-sm text-primary hover:underline">
            ← New search
          </Link>
          <h1 className="mt-1 text-2xl font-bold">
            {search.niche} in {search.city}
          </h1>
          <p className="text-sm text-muted-foreground">
            {waiting ? (search.note ?? 'Finding businesses…') : `${total} businesses`}
            {checking > 0 && ` · checking ${checking} website${checking === 1 ? '' : 's'}…`}
            {search.status === 'failed' && (search.error ?? 'This search failed.')}
          </p>
        </div>
        {search.status === 'done' && (
          <div className="flex flex-wrap gap-2">
            {EXPORTS.map(({ kind, label }) => {
              if (!plan.exports.includes(kind)) {
                const unlock = cheapestPlanWhere(plan, (p) => p.exports.includes(kind));
                if (!unlock) return null;
                return (
                  <Link key={kind} href={`/billing?plan=${unlock.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' }) + ' text-muted-foreground'} title={`Unlock with ${unlock.name}`}>
                    {label} <Badge className="ml-1">{unlock.name}</Badge>
                  </Link>
                );
              }
              if (kind === 'csv' || kind === 'whitelabel') {
                return (
                  <a key={kind} href={`/api/exports/${id}?format=${kind}`} className={buttonVariants({ variant: kind === 'csv' ? 'default' : 'outline', size: 'sm' })}>
                    {label}
                    {kind === 'csv' && plan.exportRowsPerMonth !== null && ` (${plan.exportRowsPerMonth} rows a month)`}
                  </a>
                );
              }
              return (
                <form key={kind} action={pushLeads}>
                  <input type="hidden" name="searchId" value={id} />
                  <input type="hidden" name="kind" value={kind} />
                  <Button type="submit" variant="outline" size="sm">
                    {label}
                  </Button>
                </form>
              );
            })}
          </div>
        )}
      </div>

      {sp.notice && (
        <p role="status" className="break-words rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {sp.notice}
        </p>
      )}
      {sp.problem && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {sp.problem}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Filter</CardTitle>
          <CardDescription>
            Click a column name to sort by it.
            {plan.id === 'free' && ' Blurred columns are part of paid plans: the label next to the column name says which.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Rating at least</span>
              <select name="rating" defaultValue={sp.rating ?? ''} className="h-8 rounded-md border border-input bg-background px-2 text-sm">
                <option value="">Any</option>
                <option value="3">3.0</option>
                <option value="4">4.0</option>
                <option value="4.5">4.5</option>
              </select>
            </label>
            <Select name="website" label="Has website" value={sp.website} />
            {can('email') && <Select name="email" label="Has email" value={sp.email} />}
            {can('whatsappButton') && <Select name="whatsapp" label="Has WhatsApp" value={sp.whatsapp} />}
            {can('runsMetaAds') && <Select name="ads" label="Runs Meta ads" value={sp.ads} />}
            <Button type="submit" size="sm" variant="secondary">
              Apply
            </Button>
            <Link href={`/search/${id}`} className="text-sm text-primary hover:underline">
              Clear
            </Link>
            <span className="text-sm text-muted-foreground">
              Showing {rows.length} of {total}
            </span>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              {waiting ? 'Results appear here in a few seconds.' : total === 0 ? 'Google returned no businesses for this search.' : 'No business matches these filters.'}
            </p>
          ) : (
            <LeadsTable
              columns={columns}
              rows={rows}
              allowCopy={plan.exports.length > 0}
              sortHref={(c) => query({ sort: c.key, dir: sp.sort === c.key && sp.dir !== 'asc' ? 'asc' : 'desc' })}
            />
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Listing data from Google Maps. Website details are read from each business&apos;s own public website. &quot;Runs Meta ads&quot; means the
        Meta Pixel was found on the site; site speed is a rough score from the server&apos;s response time.
      </p>
    </div>
  );
}
