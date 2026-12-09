import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@velox/core/db';
import { getLeads } from '@velox/core/leads';
import { PLANS } from '@velox/core/config';
import { AutoRefresh } from '@/components/AutoRefresh';
import { LeadsTable } from '@/components/LeadsTable';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Card, CardContent } from '@/components/ui/basics';
import { buttonVariants } from '@/components/ui/button';

const free = PLANS.free;

export const metadata = { title: 'Preview', robots: { index: false } };

// The result of a try-it search from the public page: 10 businesses, contact details locked.
export default async function TryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const search = await prisma.search.findFirst({ where: { id, userId: null } });
  if (!search) notFound();
  const { columns, rows } = await getLeads(id, 'free');
  const waiting = search.status === 'queued' || search.status === 'running';

  return (
    <>
      <SiteHeader />
      <main className="container space-y-6 py-10">
        {waiting && <AutoRefresh seconds={2} />}
        <div>
          <h1 className="text-2xl font-bold">
            {search.niche} in {search.city}
          </h1>
          <p className="text-sm text-muted-foreground">
            {waiting ? (search.note ?? 'Finding businesses…') : search.status === 'failed' ? 'This search failed. Please try again.' : `A preview of ${rows.length} businesses. Phone, email, WhatsApp and the other blurred columns are in paid plans.`}
          </p>
        </div>
        {rows.length > 0 && (
          <Card>
            <CardContent className="p-0">
              <LeadsTable columns={columns} rows={rows} allowCopy={false} upgradeHref={() => '/login'} />
            </CardContent>
          </Card>
        )}
        <div className="rounded-lg border border-primary/30 bg-accent p-5">
          <p className="font-semibold">Want the full list?</p>
          <p className="mt-1 text-sm text-muted-foreground">A free account gives you {free.leadsPerSearch} businesses per search and {free.searchesPerDay} searches a day. No card needed.</p>
          <Link href="/login" className={buttonVariants({}) + ' mt-4'}>
            Create a free account
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
