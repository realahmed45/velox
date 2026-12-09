import { prisma } from '@velox/core/db';
import { getUsage } from '@velox/core/usage';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Meter, Table, Td, Th } from '@/components/ui/basics';
import { requireUser } from '@/lib/user';
import { SearchForm } from './SearchForm';

export const metadata = { title: 'Search' };

const STATUS = { queued: 'Queued', running: 'Running', done: 'Done', failed: 'Failed' } as const;
const when = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export default async function SearchPage() {
  const user = await requireUser();
  const [{ plan, usage }, searches] = await Promise.all([
    getUsage(user.id),
    prisma.search.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Find local business leads</CardTitle>
            <CardDescription>
              Type a niche and a city. Each search returns up to {plan.leadsPerSearch} businesses on the {plan.name} plan.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SearchForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Your searches</CardTitle>
          </CardHeader>
          <CardContent>
            {searches.length === 0 ? (
              <p className="text-sm text-muted-foreground">No searches yet. Run your first one above.</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Niche</Th>
                    <Th>City</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Results</Th>
                    <Th>Started</Th>
                  </tr>
                </thead>
                <tbody>
                  {searches.map((s) => (
                    <tr key={s.id}>
                      <Td className="font-medium">{s.niche}</Td>
                      <Td>{s.city}</Td>
                      <Td>
                        <Badge variant={s.status === 'done' ? 'good' : s.status === 'failed' ? 'bad' : 'warn'}>
                          {STATUS[s.status]}
                        </Badge>
                        {s.error && <span className="ml-2 text-xs text-muted-foreground">{s.error}</span>}
                      </Td>
                      <Td className="text-right tabular-nums">{s.resultCount}</Td>
                      <Td className="whitespace-nowrap text-muted-foreground">{when(s.createdAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Usage on {plan.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <Meter label="Searches today" used={usage.searchesToday} limit={plan.searchesPerDay} note="Resets at midnight UTC." />
          <Meter
            label="Leads this month"
            used={usage.leadsThisMonth}
            limit={plan.leadsPerMonth}
            note={`Resets on ${usage.periodEnd.toISOString().slice(0, 10)}.`}
          />
        </CardContent>
      </Card>
    </div>
  );
}
