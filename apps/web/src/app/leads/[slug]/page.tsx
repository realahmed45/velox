import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPublicLeads } from '@velox/core/leads';
import { PLANS } from '@velox/core/config';
const free = PLANS.free;
import { LeadsTable } from '@/components/LeadsTable';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Card, CardContent } from '@/components/ui/basics';
import { buttonVariants } from '@/components/ui/button';

export const dynamic = 'force-dynamic';

const title = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicLeads(slug, 1);
  if (!data) return { title: 'Not found' };
  const name = `${title(data.niche)} in ${title(data.city)}`;
  return {
    title: `${name}: list of ${data.count}+ businesses with contact details`,
    description: `A list of ${data.niche} in ${title(data.city)} with ratings, websites, phone numbers, emails and WhatsApp. See 10 for free.`,
    alternates: { canonical: `/leads/${slug}` },
  };
}

// Public page made from a stored search, for people who search Google for "dentists in dubai list".
export default async function LeadsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await getPublicLeads(slug, 10);
  if (!data || data.rows.length === 0) notFound();
  const name = `${title(data.niche)} in ${title(data.city)}`;

  return (
    <>
      <SiteHeader />
      <main className="container space-y-6 py-10">
        <div>
          <h1 className="text-3xl font-bold">{name}</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            {data.count} businesses found. Here are the first {data.rows.length}. Phone, email, WhatsApp and website details are part of paid plans and shown blurred.
          </p>
        </div>
        <Card>
          <CardContent className="p-0">
            <LeadsTable columns={data.columns} rows={data.rows} allowCopy={false} upgradeHref={() => '/login'} />
          </CardContent>
        </Card>
        <div className="rounded-lg border border-primary/30 bg-accent p-5">
          <p className="font-semibold">Get the full list of {data.niche} in {title(data.city)}</p>
          <p className="mt-1 text-sm text-muted-foreground">Free account: {free.leadsPerSearch} businesses per search, {free.searchesPerDay} searches a day. Paid plans add contact details and export.</p>
          <Link href="/login" className={buttonVariants({}) + ' mt-4'}>
            Create a free account
          </Link>
        </div>
        <p className="text-xs text-muted-foreground">
          Listing data from Google Maps, last updated {data.fetchedAt.toISOString().slice(0, 10)}. Is your business here and you want it removed?{' '}
          <Link href="/remove-my-business" className="underline">
            Ask us
          </Link>
          .
        </p>
      </main>
      <SiteFooter />
    </>
  );
}
