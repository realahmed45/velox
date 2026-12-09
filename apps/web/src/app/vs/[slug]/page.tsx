import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PLANS } from '@velox/core/config';
import { Prose } from '@/components/SiteChrome';
import { buttonVariants } from '@/components/ui/button';
import { usd } from '@/lib/utils';

// Comparison pages. Statements about the other products are kept general on purpose: their prices and
// features change, so each page tells the reader to check the other product's own site.
const PAGES: Record<string, { name: string; what: string; pricing: string; fits: string }> = {
  outscraper: {
    name: 'Outscraper',
    what: 'a data extraction service with many scrapers, including one for Google Maps',
    pricing: 'priced by usage: you pay for the records you extract',
    fits: 'large one-off extractions and developers who want many kinds of data sources',
  },
  apify: {
    name: 'Apify',
    what: 'a platform for running web scrapers ("actors") built by its community, including Google Maps scrapers',
    pricing: 'priced by platform usage, and some actors add their own per-result fee',
    fits: 'developers who want to build or customise their own scraping pipelines',
  },
};

export function generateStaticParams() {
  return Object.keys(PAGES).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = PAGES[(await params).slug];
  if (!page) return { title: 'Not found' };
  return {
    title: `VELOX vs ${page.name}: a flat-price alternative to per-lead pricing`,
    description: `How VELOX compares with ${page.name} for finding local business leads: flat monthly price, no credits, sales flags included.`,
  };
}

export default async function VsPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = PAGES[(await params).slug];
  if (!page) notFound();
  const { starter, pro, free } = PLANS;
  return (
    <Prose title={`VELOX vs ${page.name}`}>
      <p>
        {page.name} is {page.what}. It is {page.pricing}. VELOX does one job: you type a niche and a city and get a table of local businesses with contact details and sales flags,
        for a flat monthly price.
      </p>
      <h2>The short version</h2>
      <ul>
        <li>
          <strong>Price you can predict.</strong> VELOX is {usd(starter.monthlyUsd)}, {usd(pro.monthlyUsd)} or {usd(PLANS.agency.monthlyUsd)} a month. There are no per-lead credits, so the bill is the
          same every month.
        </li>
        <li>
          <strong>No setup.</strong> There is nothing to configure and no code to write. Search, filter, export.
        </li>
        <li>
          <strong>Sales flags included.</strong> No website, Meta Pixel found, slow site, no WhatsApp button, low rating, tech stack.
        </li>
        <li>
          <strong>Where {page.name} fits better.</strong> {page.name} suits {page.fits}. VELOX has monthly lead limits ({starter.leadsPerMonth.toLocaleString('en-US')} on Starter,{' '}
          {pro.leadsPerMonth.toLocaleString('en-US')} on Pro) and only covers local businesses.
        </li>
      </ul>
      <h2>Try it before you decide</h2>
      <p>
        The free plan gives {free.searchesPerDay} searches a day with {free.leadsPerSearch} businesses each, without a card. Prices and features of {page.name} change, so check their site for
        the current details.
      </p>
      <p>
        <Link href="/login" className={buttonVariants({}) + ' no-underline'} style={{ color: 'white' }}>
          Start free
        </Link>
      </p>
    </Prose>
  );
}
