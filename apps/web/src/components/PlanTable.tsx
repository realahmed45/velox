import { ANNUAL_MONTHS_FREE, annualUsd, COLUMN_LABELS, PLAN_LADDER, PLANS, type Plan, type PlanId } from '@velox/core/config';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/basics';
import { cn, num, usd } from '@/lib/utils';

const EXPORTS = { csv: 'CSV', sheets: 'Google Sheets', ghl: 'GoHighLevel webhook', webhook: 'Zapier / Make webhook', whitelabel: 'White-label CSV', api: 'API key' };

function lines(plan: Plan, previous?: Plan): string[] {
  const newColumns = plan.columns.filter((c) => !previous?.columns.includes(c)).map((c) => COLUMN_LABELS[c]);
  const newExports = plan.exports.filter((e) => !previous?.exports.includes(e)).map((e) => EXPORTS[e]);
  return [
    plan.searchesLabel ?? `${num(plan.searchesPerDay)} searches a day`,
    `${num(plan.leadsPerMonth)} leads a month`,
    !previous
      ? `Columns: ${newColumns.join(', ')}`
      : newColumns.length
        ? `Everything in ${previous.name}, plus: ${newColumns.join(', ')}`
        : `Everything in ${previous.name}`,
    newExports.length
      ? `Export: ${newExports.join(', ')}${plan.exportRowsPerMonth ? ` (${plan.exportRowsPerMonth} rows a month, unlocked columns)` : ''}`
      : '',
    ...plan.extras,
    ...plan.soon.map((x) => `${x} (coming soon)`),
    plan.seats > 1 ? `${plan.seats} seats` : '1 seat',
  ].filter(Boolean);
}

/** The public plan table. Everything in it comes from packages/core/src/config/plans.ts. */
export function PlanTable({ current, action }: { current?: PlanId; action?: (plan: Plan) => React.ReactNode }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {PLAN_LADDER.map((id, i) => {
        const plan = PLANS[id];
        const previous = i > 0 ? PLANS[PLAN_LADDER[i - 1]] : undefined;
        return (
          <Card key={id} className={cn(current === id && 'border-primary ring-1 ring-primary')}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                {plan.name}
                {current === id && <Badge>Your plan</Badge>}
              </CardTitle>
              <p>
                <span className="text-3xl font-bold">{usd(plan.monthlyUsd)}</span>
                <span className="text-sm text-muted-foreground"> a month</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {plan.monthlyUsd > 0 ? `or ${usd(annualUsd(plan))} a year (${ANNUAL_MONTHS_FREE} months free)` : 'No card needed'}
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-2 text-sm">
                {lines(plan, previous).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {action?.(plan)}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
