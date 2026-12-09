import Link from 'next/link';
import { PLANS, type PlanId } from '@velox/core/config';
import { prisma } from '@velox/core/db';
import { maxDailySpendUsd, placesConfigured, spendToday } from '@velox/core/places';
import { dayKey, effectivePlan } from '@velox/core/usage';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Table, Td, Th } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { requireAdmin } from '@/lib/user';
import { closeRemoval, hideBusinesses, markRewarded, retryJob, setPlan } from './actions';

export const metadata = { title: 'Admin' };

const when = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ notice?: string; problem?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const today = dayKey(new Date());
  const startOfDay = new Date(`${today}T00:00:00Z`);
  const [users, userCount, searchesToday, pendingJobs, failedJobs, events, spend, removals, rewards, hidden] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { usage: true } }),
    prisma.user.count(),
    prisma.search.count({ where: { createdAt: { gte: startOfDay } } }),
    prisma.job.count({ where: { status: { in: ['pending', 'running'] } } }),
    prisma.job.findMany({ where: { status: 'failed' }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.webhookEvent.findMany({ orderBy: { receivedAt: 'desc' }, take: 20 }),
    spendToday(),
    prisma.removalRequest.findMany({ where: { status: 'open' }, orderBy: { createdAt: 'asc' }, take: 50 }),
    prisma.referral.findMany({ where: { status: 'paid' }, orderBy: { paidAt: 'asc' }, take: 50 }),
    prisma.business.count({ where: { suppressed: true } }),
  ]);
  const people = await prisma.user.findMany({ where: { id: { in: rewards.flatMap((r) => [r.referrerId, r.referredUserId]) } }, select: { id: true, email: true } });
  const emailOf = (id: string) => people.find((p) => p.id === id)?.email ?? id;
  const paying = await prisma.user.count({ where: { planStatus: { in: ['active', 'lifetime', 'past_due'] } } });

  const stats: Array<[string, string | number]> = [
    ['Users', userCount],
    ['On a paid plan', paying],
    ['Searches today', searchesToday],
    ['Jobs waiting', pendingJobs],
    ['Failed jobs', failedJobs.length],
    ['Places spend today', `$${spend.usd.toFixed(2)} of $${maxDailySpendUsd().toFixed(2)}`],
  ];

  return (
    <main className="container space-y-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Admin</h1>
        <Link href="/search" className="text-sm text-primary underline">
          Back to the app
        </Link>
      </div>
      {sp.notice && (
        <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {sp.notice}
        </p>
      )}
      {sp.problem && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {sp.problem}
        </p>
      )}
      {!placesConfigured() && (
        <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          GOOGLE_PLACES_API_KEY is not set, so searches cannot run.
        </p>
      )}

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
      <p className="text-xs text-muted-foreground">
        Places spend is an estimate: {spend.requests} request{spend.requests === 1 ? '' : 's'} today at the price set in PLACES_COST_PER_REQUEST_USD. When the daily limit is reached, new
        searches wait until tomorrow.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Removal requests ({removals.length} open)</CardTitle>
          <CardDescription>Promise on the public page: hidden within 48 hours. {hidden} businesses are hidden in total.</CardDescription>
        </CardHeader>
        <CardContent>
          {removals.length === 0 ? (
            <p className="text-sm text-muted-foreground">None open.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Business</Th>
                  <Th>Link</Th>
                  <Th>From</Th>
                  <Th>Received</Th>
                  <Th>Hide businesses matching</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {removals.map((r) => (
                  <tr key={r.id}>
                    <Td className="font-medium">
                      {r.businessName}
                      {r.note && <p className="text-xs font-normal text-muted-foreground">{r.note}</p>}
                    </Td>
                    <Td className="max-w-[220px] truncate text-xs">{r.link}</Td>
                    <Td className="text-xs">{r.email}</Td>
                    <Td className="whitespace-nowrap text-muted-foreground">{when(r.createdAt)}</Td>
                    <Td>
                      <form action={hideBusinesses} className="flex items-center gap-2">
                        <input type="hidden" name="requestId" value={r.id} />
                        <Input name="match" defaultValue={r.businessName} aria-label={`Text to match for ${r.businessName}`} className="h-8 w-52 text-xs" />
                        <Button type="submit" size="sm">
                          Hide
                        </Button>
                      </form>
                    </Td>
                    <Td>
                      <form action={closeRemoval}>
                        <input type="hidden" name="requestId" value={r.id} />
                        <input type="hidden" name="status" value="rejected" />
                        <Button type="submit" size="sm" variant="outline">
                          Close without hiding
                        </Button>
                      </form>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </CardContent>
      </Card>

      {rewards.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Referral rewards owed ({rewards.length})</CardTitle>
            <CardDescription>Give the inviter one free month (in Creem, or with a plan change below), then mark it as given.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <thead>
                <tr>
                  <Th>Inviter (gets the free month)</Th>
                  <Th>Invited person who paid</Th>
                  <Th>Paid on</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {rewards.map((r) => (
                  <tr key={r.id}>
                    <Td className="font-medium">{emailOf(r.referrerId)}</Td>
                    <Td>{emailOf(r.referredUserId)}</Td>
                    <Td className="text-muted-foreground">{when(r.paidAt)}</Td>
                    <Td className="text-right">
                      <form action={markRewarded}>
                        <input type="hidden" name="referralId" value={r.id} />
                        <Button type="submit" size="sm" variant="outline">
                          Mark as given
                        </Button>
                      </form>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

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
                    <Badge variant={u.planStatus === 'past_due' ? 'bad' : u.planStatus === 'free' ? 'secondary' : 'good'}>{u.planStatus}</Badge>
                  </Td>
                  <Td className="text-right tabular-nums">{u.usage?.day === today ? u.usage.searchesToday : 0}</Td>
                  <Td className="text-right tabular-nums">{u.usage?.leadsThisMonth ?? 0}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{when(u.createdAt)}</Td>
                  <Td>
                    <form action={setPlan} className="flex items-center gap-2">
                      <input type="hidden" name="userId" value={u.id} />
                      <select key={u.planId} name="planId" defaultValue={u.planId} aria-label={`Plan for ${u.email}`} className="h-8 rounded-md border border-input bg-background px-2 text-xs">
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
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {failedJobs.map((j) => (
                    <tr key={j.id}>
                      <Td>{j.type}</Td>
                      <Td className="max-w-xs break-words text-xs">{j.lastError}</Td>
                      <Td className="whitespace-nowrap text-muted-foreground">{when(j.doneAt)}</Td>
                      <Td>
                        <form action={retryJob}>
                          <input type="hidden" name="jobId" value={j.id} />
                          <Button type="submit" size="sm" variant="outline">
                            Retry
                          </Button>
                        </form>
                      </Td>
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
                    <Th>Received</Th>
                    <Th>Result</Th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <Td>{e.type}</Td>
                      <Td className="whitespace-nowrap text-muted-foreground">{when(e.receivedAt)}</Td>
                      <Td className="text-xs">
                        {e.error ? <span className="text-destructive">Failed: {e.error}</span> : e.processedAt ? ((e.payload as { _outcome?: string })._outcome ?? 'Handled') : 'Waiting'}
                      </Td>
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
