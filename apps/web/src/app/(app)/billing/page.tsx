import { refCodeOf } from '@velox/core/account';
import { billingConfigured, productIdFor } from '@velox/core/billing';
import { annualUsd, ANNUAL_MONTHS_FREE, getPlan, isPlanId, PLANS } from '@velox/core/config';
import { prisma } from '@velox/core/db';
import { getUsage } from '@velox/core/usage';
import { AutoRefresh } from '@/components/AutoRefresh';
import { PlanTable } from '@/components/PlanTable';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Meter } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/user';
import { usd } from '@/lib/utils';
import { cancelPlan, openPortal, startCheckout } from './actions';

export const metadata = { title: 'Billing' };
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? '';

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ plan?: string; status?: string; limit?: string; notice?: string; problem?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [{ plan, usage }, refCode, referrals] = await Promise.all([
    getUsage(user.id),
    refCodeOf(user.id),
    prisma.referral.groupBy({ by: ['status'], where: { referrerId: user.id }, _count: true }),
  ]);
  const suggested = isPlanId(sp.plan) && getPlan(sp.plan).rank > plan.rank ? getPlan(sp.plan) : null;
  const member = user.role === 'member';
  const open = billingConfigured();
  // After paying, Creem's webhook changes the plan a few seconds later; keep reloading until it shows.
  const waitingForWebhook = sp.status === 'success' && plan.id === 'free';
  const count = (s: string) => referrals.find((r) => r.status === s)?._count ?? 0;
  const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
  const ltd = PLANS.ltd;

  return (
    <div className="space-y-6">
      {waitingForWebhook && <AutoRefresh seconds={2} />}
      {sp.status === 'success' && (
        <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          {waitingForWebhook ? 'Payment received. Your plan is being switched on…' : `Thank you. You are now on the ${plan.name} plan.`}
        </p>
      )}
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

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">You are on the {plan.name} plan</CardTitle>
            <CardDescription>
              {member && 'Your plan comes from your workspace. Its owner manages billing.'}
              {!member && user.planStatus === 'past_due' && 'Your last payment failed. Update your card to keep the plan.'}
              {!member && user.planStatus === 'cancelled' && plan.id !== 'free' && `Cancelled. You keep ${plan.name} until ${day(user.planEndsAt)}, then the account is Free. Your data stays.`}
              {!member && user.planStatus === 'lifetime' && 'Lifetime deal: paid once, no renewals.'}
              {!member && plan.id === 'free' && 'No card on file. Upgrade any time; cancel in one click.'}
              {!member && user.planStatus === 'active' && `Billed ${user.billingInterval === 'year' ? 'yearly' : 'monthly'}. Cancel any time in one click, no email needed.`}
            </CardDescription>
          </CardHeader>
          {!member && (user.creemCustomerId || user.planStatus === 'active') && (
            <CardContent className="flex flex-wrap gap-3">
              {user.creemCustomerId && (
                <form action={openPortal}>
                  <Button type="submit" variant="outline">
                    Card and invoices
                  </Button>
                </form>
              )}
              {(user.planStatus === 'active' || user.planStatus === 'past_due') && user.creemSubscriptionId && (
                <form action={cancelPlan}>
                  <Button type="submit" variant="outline" className="text-destructive">
                    Cancel subscription
                  </Button>
                </form>
              )}
            </CardContent>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Meter label="Searches today" used={usage.searchesToday} limit={plan.searchesPerDay} note="Resets at midnight UTC." />
            <Meter label="Leads this month" used={usage.leadsThisMonth} limit={plan.leadsPerMonth} note={`Resets on ${day(usage.periodEnd)}.`} />
          </CardContent>
        </Card>
      </div>

      {sp.limit === 'export' && plan.exportRowsPerMonth !== null && (
        <p className="rounded-md bg-accent p-3 text-sm">
          You have exported {plan.exportRowsPerMonth} rows this month, the limit on the {plan.name} plan. Starter exports without a limit and adds phone, email and WhatsApp.
        </p>
      )}
      {suggested && (
        <p className="rounded-md bg-accent p-3 text-sm">
          {suggested.name} lifts the limit you just reached: {usd(suggested.monthlyUsd)} a month.
        </p>
      )}
      {!open && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">Card checkout is not open yet.</p>}

      {!member && (
        <PlanTable
          current={plan.id}
          action={(p) =>
            p.rank > plan.rank && user.planStatus !== 'lifetime' ? (
              <div className="space-y-2">
                {(['month', 'year'] as const).map((interval) => (
                  <form key={interval} action={startCheckout}>
                    <input type="hidden" name="planId" value={p.id} />
                    <input type="hidden" name="interval" value={interval} />
                    <Button type="submit" className="w-full" variant={interval === 'month' ? 'default' : 'outline'} disabled={!open || !productIdFor(p.id, interval)}>
                      {interval === 'month' ? `Upgrade: ${usd(p.monthlyUsd)} a month` : `Yearly: ${usd(annualUsd(p))} (${ANNUAL_MONTHS_FREE} months free)`}
                    </Button>
                  </form>
                ))}
              </div>
            ) : null
          }
        />
      )}

      {!member && plan.id === 'free' && productIdFor('ltd', null) && (
        <Card>
          <CardHeader>
            <CardTitle>Lifetime deal: {usd(ltd.oneTimeUsd!)} once</CardTitle>
            <CardDescription>
              The Starter limits for life: {ltd.searchesPerDay} searches a day, {ltd.leadsPerMonth} leads a month, contact columns, CSV and Google Sheets export, 1 seat. Pro and
              Agency features are not included.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={startCheckout}>
              <input type="hidden" name="planId" value="ltd" />
              <Button type="submit" disabled={!open}>
                Buy the lifetime deal
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Invite a friend, get a free month</CardTitle>
          <CardDescription>For every person who signs up with your link and pays for a plan, you get one month free. We apply it to your account by hand within a few days.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <code className="block break-all rounded bg-secondary p-2">{`${appUrl}/r/${refCode}`}</code>
          <p className="text-muted-foreground">
            Signed up: {count('signed_up') + count('paid') + count('rewarded')} · Paid: {count('paid') + count('rewarded')} · Free months given: {count('rewarded')}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
