import { getPlan, isPlanId } from '@velox/core/config';
import { getUsage } from '@velox/core/usage';
import { PlanTable } from '@/components/PlanTable';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Meter } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { requireUser } from '@/lib/user';

export const metadata = { title: 'Billing' };

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const user = await requireUser();
  const { plan, usage } = await getUsage(user.id);
  const { plan: wanted } = await searchParams;
  const suggested = isPlanId(wanted) && getPlan(wanted).rank > plan.rank ? getPlan(wanted) : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">You are on the {plan.name} plan</CardTitle>
            <CardDescription>
              {user.planStatus === 'past_due' && 'Your last payment failed. Update your card to keep the plan.'}
              {user.planStatus === 'cancelled' && user.planEndsAt && `Cancelled. Paid features stay until ${user.planEndsAt.toISOString().slice(0, 10)}.`}
              {user.planStatus === 'lifetime' && 'Lifetime deal: no renewals.'}
              {user.planStatus === 'free' && 'No card on file. Upgrade any time; cancel in one click.'}
              {user.planStatus === 'active' && 'Active subscription.'}
            </CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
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

      {suggested && (
        <p className="rounded-md bg-accent p-3 text-sm">
          {suggested.name} lifts the limit you just reached. Card checkout is being connected and is not open yet.
        </p>
      )}

      <PlanTable
        current={plan.id}
        action={(p) =>
          p.rank > plan.rank ? (
            <Button className="w-full" disabled title="Card checkout is not connected yet">
              Upgrade to {p.name} (soon)
            </Button>
          ) : null
        }
      />
    </div>
  );
}
