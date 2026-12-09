import Link from 'next/link';
import { getPlan, type PlanId } from '@velox/core/config';
import { buttonVariants } from '@/components/ui/button';
import { num, usd } from '@/lib/utils';

/** Shown whenever a user hits a plan limit: what happened, and the specific plan that lifts it. */
export function UpgradeCard({ message, upgradeTo }: { message: string; upgradeTo: PlanId | null }) {
  const plan = upgradeTo ? getPlan(upgradeTo) : null;
  return (
    <div role="alert" className="rounded-lg border border-primary/30 bg-accent p-4">
      <p className="font-medium">{message}</p>
      {plan ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {plan.name} gives you {plan.searchesLabel?.toLowerCase() ?? `${num(plan.searchesPerDay)} searches a day`} and{' '}
            {num(plan.leadsPerMonth)} leads a month for {usd(plan.monthlyUsd)} a month.
          </p>
          <Link href={`/billing?plan=${plan.id}`} className={buttonVariants({ size: 'sm' })}>
            Upgrade to {plan.name}
          </Link>
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          You are on the top plan. Your daily searches reset at midnight UTC; write to us if you need more.
        </p>
      )}
    </div>
  );
}
