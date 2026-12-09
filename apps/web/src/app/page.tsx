import Link from 'next/link';
import { PLANS } from '@velox/core/config';
import { publicQueries } from '@velox/core/leads';
import { PlanTable } from '@/components/PlanTable';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Card, CardContent, CardHeader, CardTitle, Input, Label } from '@/components/ui/basics';
import { Button, buttonVariants } from '@/components/ui/button';
import { trySearch } from './try-actions';

export const dynamic = 'force-dynamic';

const FLAGS: Array<[string, string]> = [
  ['No website', 'Businesses that need one built.'],
  ['Runs Meta ads', 'They already spend on marketing (Meta Pixel found on the site).'],
  ['Slow site', 'A rough speed score for every website.'],
  ['No WhatsApp button', 'An easy first improvement to offer.'],
  ['Low rating', 'Reputation work waiting to be sold.'],
  ['Tech stack', 'WordPress, Shopify, Wix and more, so you know what you would work on.'],
];

const FAQ: Array<[string, string]> = [
  ['Where does the data come from?', 'Business listings come from Google Maps. Emails, WhatsApp numbers, social links and website details are read from each business\'s own public website. We only collect public business information, never personal profiles.'],
  ['Are there credits?', 'No. Every plan is a flat price with a number of searches a day and leads a month. Nothing is charged per lead.'],
  ['What do I get for free?', `${PLANS.free.searchesPerDay} searches a day with up to ${PLANS.free.leadsPerSearch} businesses each: name, category, rating, reviews, address, website and the sales flags (no website, runs ads, slow site, no SSL, no online booking, no WhatsApp button). Phone, email, WhatsApp number and social links are shown blurred so you can see what paid plans add.`],
  ['Can I cancel easily?', 'Yes. One click on the billing page, no email needed. You keep the plan until the end of the period you paid for.'],
  ['Can I use the leads for cold email?', 'VELOX does not send email. What you do with an export must follow the law where you and your prospects are, and our terms forbid spam.'],
  ['A business is listed and wants out. What now?', 'There is a "Remove my business" page. We hide the business within 48 hours.'],
];

export default async function Home({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const { problem } = await searchParams;
  const examples = (await publicQueries(200).catch(() => [])).slice(0, 12);

  return (
    <>
      <SiteHeader />
      <main>
        <section id="try" className="container max-w-3xl py-16 text-center sm:py-20">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Find local business leads in seconds</h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground">
            Type a niche and a city. Get a table of local businesses with contact details and the flags that matter for sales.
          </p>
          <form action={trySearch} className="mx-auto mt-8 grid max-w-2xl gap-3 rounded-lg border bg-card p-4 text-left shadow-sm sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="niche">Niche</Label>
              <Input id="niche" name="niche" placeholder="dentists" required minLength={2} maxLength={80} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="city">City</Label>
              <Input id="city" name="city" placeholder="Dubai" required minLength={2} maxLength={80} />
            </div>
            <Button type="submit">Show me leads</Button>
          </form>
          {problem && (
            <p role="alert" className="mx-auto mt-4 max-w-2xl rounded-md bg-amber-50 p-3 text-sm text-amber-900">
              {problem}{' '}
              <Link href="/login" className="font-medium underline">
                Create a free account
              </Link>
            </p>
          )}
          <p className="mt-3 text-sm text-muted-foreground">No login needed for a preview. Flat monthly price, no per-lead credits.</p>
        </section>

        <section className="border-t bg-secondary/40 py-16">
          <div className="container">
            <h2 className="text-2xl font-bold">More than a list of names</h2>
            <p className="mt-2 max-w-2xl text-muted-foreground">Each business comes with the signs that tell you what to pitch.</p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FLAGS.map(([title, text]) => (
                <Card key={title}>
                  <CardHeader>
                    <CardTitle>{title}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">{text}</CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="container py-16">
          <h2 className="text-2xl font-bold">Pricing</h2>
          <p className="mt-2 text-muted-foreground">Start free. Upgrade when you need contact details, exports or more volume.</p>
          <div className="mt-8">
            <PlanTable
              action={(p) => (
                <Link href="/login" className={buttonVariants({ variant: p.id === 'free' ? 'outline' : 'default' }) + ' w-full'}>
                  {p.id === 'free' ? 'Start free' : `Get ${p.name}`}
                </Link>
              )}
            />
          </div>
        </section>

        {examples.length > 0 && (
          <section className="border-t py-16">
            <div className="container">
              <h2 className="text-2xl font-bold">Example lead lists</h2>
              <div className="mt-6 flex flex-wrap gap-2">
                {examples.map((q) => (
                  <Link key={q.slug} href={`/leads/${q.slug}`} className="rounded-full border px-3 py-1.5 text-sm capitalize hover:border-primary hover:text-primary">
                    {q.niche} in {q.city}
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        <section className="border-t bg-secondary/40 py-16">
          <div className="container max-w-3xl">
            <h2 className="text-2xl font-bold">Questions</h2>
            <div className="mt-6 divide-y rounded-lg border bg-card">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group p-5">
                  <summary className="cursor-pointer list-none font-medium group-open:text-primary">{q}</summary>
                  <p className="mt-2 text-sm text-muted-foreground">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
