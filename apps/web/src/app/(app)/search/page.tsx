import Link from 'next/link';
import { prisma } from '@velox/core/db';
import { placesConfigured } from '@velox/core/places';
import { getUsage } from '@velox/core/usage';
import { AutoRefresh } from '@/components/AutoRefresh';
import { SearchList } from '@/components/SearchList';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Meter } from '@/components/ui/basics';
import { mySearches } from '@/lib/access';
import { requireUser } from '@/lib/user';
import { SearchForm } from './SearchForm';

export const metadata = { title: 'Search' };

export default async function SearchPage() {
  const user = await requireUser();
  const [{ plan, usage }, searches] = await Promise.all([
    getUsage(user.id),
    prisma.search.findMany({ where: mySearches(user), orderBy: { createdAt: 'desc' }, take: 8 }),
  ]);
  const busy = searches.some((s) => s.status === 'queued' || s.status === 'running');

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      {busy && <AutoRefresh seconds={4} />}
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Find local business leads</CardTitle>
            <CardDescription>
              Type a niche and a city. Each search returns up to {plan.leadsPerSearch} businesses on the {plan.name} plan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!placesConfigured() && (
              <p role="alert" className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                Search is not connected yet: the server has no Google Places key.
              </p>
            )}
            <SearchForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent searches</CardTitle>
            <Link href="/searches" className="text-sm text-primary hover:underline">
              All searches
            </Link>
          </CardHeader>
          <CardContent>
            {searches.length === 0 ? <p className="text-sm text-muted-foreground">No searches yet. Run your first one above.</p> : <SearchList searches={searches} />}
          </CardContent>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Usage on {plan.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <Meter label="Searches today" used={usage.searchesToday} limit={plan.searchesPerDay} note="Resets at midnight UTC." />
          <Meter label="Leads this month" used={usage.leadsThisMonth} limit={plan.leadsPerMonth} note={`Resets on ${usage.periodEnd.toISOString().slice(0, 10)}.`} />
        </CardContent>
      </Card>
    </div>
  );
}
