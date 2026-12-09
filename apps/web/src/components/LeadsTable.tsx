import Link from 'next/link';
import { getPlan } from '@velox/core/config';
import type { LeadColumn, LeadRow } from '@velox/core/leads';
import { Table, Td, Th } from '@/components/ui/basics';
import { cn } from '@/lib/utils';

/**
 * The results table. Locked columns are shown blurred with a note naming the plan that unlocks them.
 * The blurred text is a placeholder made on the server, never the real value.
 */
export function LeadsTable({
  columns,
  rows,
  sortHref,
  upgradeHref = (plan: string) => `/billing?plan=${plan}`,
  allowCopy = true,
}: {
  columns: LeadColumn[];
  rows: LeadRow[];
  /** Builds the link that sorts by a column. Omit to show plain headers. */
  sortHref?: (column: LeadColumn) => string | null;
  upgradeHref?: (planId: string) => string;
  allowCopy?: boolean;
}) {
  return (
    <Table className={cn(!allowCopy && 'select-none')}>
      <thead>
        <tr>
          {columns.map((c) => {
            const unlock = c.unlockPlan ? getPlan(c.unlockPlan).name : null;
            const href = !c.locked && sortHref ? sortHref(c) : null;
            return (
              <Th key={c.key} className="whitespace-nowrap">
                {href ? (
                  <Link href={href} className="hover:text-foreground">
                    {c.label}
                  </Link>
                ) : (
                  c.label
                )}
                {c.locked && unlock && (
                  <Link href={upgradeHref(c.unlockPlan!)} className="ml-1.5 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-foreground">
                    {unlock}
                  </Link>
                )}
              </Th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-secondary/40">
            {columns.map((c) => {
              const value = r.cells[c.key];
              if (c.locked) {
                const unlock = c.unlockPlan ? getPlan(c.unlockPlan).name : 'a higher plan';
                return (
                  <Td key={c.key} className="whitespace-nowrap" title={`Unlock with ${unlock}`}>
                    <span aria-hidden className="select-none blur-[5px]">
                      {value}
                    </span>
                    <span className="sr-only">Locked. Unlock with {unlock}.</span>
                  </Td>
                );
              }
              const link = r.links[c.key];
              const waiting = !value && r.checking && !['name', 'category', 'rating', 'reviewCount', 'city', 'hasWebsite', 'phone', 'website', 'address'].includes(c.key);
              return (
                <Td key={c.key} className={cn('max-w-[260px] truncate', c.key === 'name' && 'font-medium')} title={value}>
                  {waiting ? (
                    <span className="text-xs text-muted-foreground">Checking…</span>
                  ) : link ? (
                    <a href={link} target="_blank" rel="noreferrer nofollow" className="text-primary hover:underline">
                      {value}
                    </a>
                  ) : (
                    value || <span className="text-muted-foreground">—</span>
                  )}
                </Td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
