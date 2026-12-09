import Link from 'next/link';
import { PLANS, type PlanId } from '@velox/core/config';
import { prisma } from '@velox/core/db';
import { dayKey, effectivePlan } from '@velox/core/usage';
import { Badge, Card, CardContent, CardHeader, CardTitle, Table, Td, Th } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { requireAdmin } from '@/lib/user';
import { setPlan } from './actions';

export const metadata = { title: 'Admin' };

const when = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');

export default async function AdminPage() {
  await requireAdmin();
  const today = dayKey(new Date());
  const startOfDay = new Date(`${today}T00:00:00Z`);
  const [users, userCount, searchesToday, pendingJobs, failedJobs, events] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { usage: true } }),
    prisma.user.count(),
    prisma.search.count({ where: { createdAt: { gte: startOfDay } } }),
    prisma.job.count({ where: { status: { in: ['pending', 'running'] } } }),
    prisma.job.findMany({ where: { status: 'failed' }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.webhookEvent.findMany({ orderBy: { receivedAt: 'desc' }, take: 20 }),
  ]);
  const paying = users.filter((u) => effectivePlan(u).id !== 'free').length;

  const stats: Array<[string, string | number]> = [
    ['Users', userCount],
    ['On a paid plan', paying],
    ['Searches today', searchesToday],
    ['Jobs waiting', pendingJobs],
    ['Failed jobs', failedJobs.length],
    ['Places spend today', 'From Phase 2'],
  ];

  return (
    <main className="container space-y-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Admin</h1>
        <Link href="/search" className="text-sm text-primary underline">
          Back to the app
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        {stats.map(([label, value]) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Users (latest 100)</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr>
                <Th>Email</Th>
                <Th>Plan</Th>
                <Th>Status</Th>
                <Th className="text-right">Searches today</Th>
                <Th className="text-right">Leads this month</Th>
                <Th>Joined</Th>
                <Th>Change plan</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <Td className="font-medium">{u.email}</Td>
                  <Td>{effectivePlan(u).name}</Td>
                  <Td>
                    <Badge variant={u.planStatus === 'past_due' ? 'bad' : u.planStatus === 'free' ? 'secondary' : 'good'}>
                      {u.planStatus}
                    </Badge>
                  </Td>
                  <Td className="text-right tabular-nums">{u.usage?.day === today ? u.usage.searchesToday : 0}</Td>
                  <Td className="text-right tabular-nums">{u.usage?.leadsThisMonth ?? 0}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{when(u.createdAt)}</Td>
                  <Td>
                    <form action={setPlan} className="flex items-center gap-2">
                      <input type="hidden" name="userId" value={u.id} />
                      <select
                        name="planId"
                        key={u.planId}
                        defaultValue={u.planId}
                        aria-label={`Plan for ${u.email}`}
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {(Object.keys(PLANS) as PlanId[]).map((id) => (
                          <option key={id} value={id}>
                            {PLANS[id].name}
                          </option>
                        ))}
                      </select>
                      <Button type="submit" size="sm" variant="outline">
                        Set
                      </Button>
                    </form>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Failed jobs</CardTitle>
          </CardHeader>
          <CardContent>
            {failedJobs.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Type</Th>
                    <Th>Error</Th>
                    <Th>When</Th>
                  </tr>
                </thead>
                <tbody>
                  {failedJobs.map((j) => (
                    <tr key={j.id}>
                      <Td>{j.type}</Td>
                      <Td className="max-w-xs break-words text-xs">{j.lastError}</Td>
                      <Td className="whitespace-nowrap text-muted-foreground">{when(j.doneAt)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Creem webhook events</CardTitle>
          </CardHeader>
          <CardContent>
            {events.length === 0 ? (
              <p className="text-sm text-muted-foreground">None received yet.</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Type</Th>
                    <Th>Event id</Th>
                    <Th>Received</Th>
                    <Th>Handled</Th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <Td>{e.type}</Td>
                      <Td className="text-xs text-muted-foreground">{e.eventId}</Td>
                      <Td className="whitespace-nowrap text-muted-foreground">{when(e.receivedAt)}</Td>
                      <Td>{e.processedAt ? 'Yes' : 'Stored only'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
