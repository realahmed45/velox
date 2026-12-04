import Link from 'next/link';
import type { ReactNode } from 'react';

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl sm:text-3xl">{title}</h1>
        {sub && <p className="mt-1 text-sm text-bone-muted">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: 'ok' | 'bad' | 'gold' }) {
  const color = tone === 'ok' ? 'text-ok' : tone === 'bad' ? 'text-bad' : tone === 'gold' ? 'text-gold' : 'text-bone';
  return (
    <div className="border border-ink-600 bg-ink-800 p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-bone-muted">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold ${color}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-bone-dim">{sub}</p>}
    </div>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card mb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-gold">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="-mx-2 overflow-x-auto px-2">{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-bone-dim">{children}</p>;
}

/** Prev / next links that keep the current filters. */
export function Pager({ base, params, page, hasMore }: { base: string; params: Record<string, string | undefined>; page: number; hasMore: boolean }) {
  const href = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    if (p > 1) q.set('page', String(p));
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  if (page <= 1 && !hasMore) return null;
  return (
    <div className="mt-4 flex items-center gap-3 text-sm">
      {page > 1 ? (
        <Link className="btn-outline btn-sm" href={href(page - 1)}>
          Previous
        </Link>
      ) : null}
      <span className="text-bone-dim">Page {page}</span>
      {hasMore ? (
        <Link className="btn-outline btn-sm" href={href(page + 1)}>
          Next
        </Link>
      ) : null}
    </div>
  );
}
