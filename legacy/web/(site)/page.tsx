import { PLANS } from '@velox/core/config/pricing';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AI_TOOLS, CONTACT_EMAIL, HOME_FAQS, SITE_URL, TRACKING_NOTE } from '@/components/site/content';
import { Faq } from '@/components/site/Faq';
import { JsonLd } from '@/components/site/JsonLd';
import { PricingCards } from '@/components/site/PricingCards';
import { ScanForm } from '@/components/site/ScanForm';

export const metadata: Metadata = {
  title: { absolute: 'VELOX — Get your business recommended by AI' },
  description:
    'Customers now ask ChatGPT, Gemini and Perplexity who to choose. VELOX makes sure the answer is you. Run a free AI visibility scan in 30 seconds.',
  alternates: { canonical: '/' },
};

const SHIFT = [
  { title: 'People ask AI, not Google', text: 'Your next customer types a question into ChatGPT, Gemini or Perplexity and acts on the answer.' },
  { title: 'AI names 3–5 businesses, not 10 blue links', text: 'There is no page two. An assistant gives a short list of names and moves on.' },
  { title: "If you're not named, you're invisible.", text: 'The customer never sees your website, your reviews or your offer. They call someone else.' },
];

const STEPS = [
  { n: '01', title: 'Scan', text: 'We test what AI says about you. We ask the questions your customers ask and record who gets recommended.' },
  { n: '02', title: 'Fix', text: 'We fix the signals AI trusts: profiles, reviews, listings, website structure.' },
  { n: '03', title: 'Get recommended', text: 'We track your score every week, so you can see the work paying off.' },
];

const SERVICES = [
  { title: 'Google, Bing & Apple business profiles', text: 'Every field completed and consistent, on the profiles AI tools read first.' },
  { title: 'Website schema & FAQ structure', text: 'Structured data and plain-language answers that assistants can quote.' },
  { title: 'Directory & citation building', text: 'Accurate listings on the directories and lists AI already cites for your niche.' },
  { title: 'Review generation', text: 'A simple, honest way to ask real customers for reviews after a visit.' },
  { title: 'AI-optimised content', text: 'Pages that answer the exact questions buyers put to AI assistants.' },
  { title: 'Weekly visibility tracking', text: 'Your score, your competitors and the trend, measured every week.' },
];

const EXAMPLE_ROWS = [
  { name: 'Clinic A', mentions: 9 },
  { name: 'Clinic B', mentions: 6 },
  { name: 'Clinic C', mentions: 4 },
  { name: 'The clinic down the road', mentions: 0 },
];

export default function HomePage() {
  return (
    <>
      <JsonLd
        data={[
          {
            '@context': 'https://schema.org',
            '@type': 'Organization',
            '@id': `${SITE_URL}/#organization`,
            name: 'VELOX',
            url: SITE_URL,
            logo: `${SITE_URL}/logo.png`,
            email: CONTACT_EMAIL,
            description: 'VELOX is an AI visibility agency that helps local businesses get recommended by AI assistants.',
          },
          {
            '@context': 'https://schema.org',
            '@type': 'ProfessionalService',
            '@id': `${SITE_URL}/#service`,
            name: 'VELOX',
            url: SITE_URL,
            image: `${SITE_URL}/logo.png`,
            email: CONTACT_EMAIL,
            description:
              'AI visibility for local businesses: we scan what ChatGPT, Gemini, Claude, Perplexity and Grok say about a business, fix the signals AI trusts, and track the result weekly.',
            serviceType: 'AI visibility optimisation',
            areaServed: 'Worldwide',
            priceRange: `$${PLANS.audit.priceUsd}–$${PLANS.growth.priceUsd}`,
            parentOrganization: { '@id': `${SITE_URL}/#organization` },
            hasOfferCatalog: {
              '@type': 'OfferCatalog',
              name: 'AI visibility plans',
              itemListElement: (['audit', 'starter', 'growth'] as const).map((id) => ({
                '@type': 'Offer',
                name: PLANS[id].name,
                price: PLANS[id].priceUsd,
                priceCurrency: 'USD',
                description: PLANS[id].features.join('. '),
              })),
            },
          },
        ]}
      />

      {/* 1. Hero */}
      <section className="border-b border-ink-600">
        <div className="container-site py-16 sm:py-24">
          <p className="eyebrow mb-5">AI visibility for local businesses</p>
          <h1 className="h1 max-w-4xl">Is AI recommending your competitors instead of you?</h1>
          <p className="lead mt-6 max-w-2xl">Customers now ask ChatGPT, Gemini and Perplexity who to choose. VELOX makes sure the answer is you.</p>
          <div className="card mt-10">
            <ScanForm layout="row" />
          </div>
        </div>
      </section>

      {/* 2. The shift */}
      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">The shift</p>
          <h2 className="h2 max-w-2xl">Search changed. Your marketing didn&apos;t.</h2>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {SHIFT.map((c, i) => (
              <article key={c.title} className="card">
                <p className="text-sm font-bold text-gold">0{i + 1}</p>
                <h3 className="mt-3 text-xl">{c.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-bone-muted">{c.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Live example */}
      <section className="section border-y border-ink-600 bg-ink-800">
        <div className="container-site grid items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="eyebrow mb-4">What a scan looks like</p>
            <h2 className="h2">We asked 5 AI tools for the best dentist in [City].</h2>
            <p className="lead mt-5">Clinic A was named 9 times. The clinic down the road: 0.</p>
            <p className="mt-5 text-sm leading-relaxed text-bone-muted">
              Both clinics do good work. Only one of them exists as far as AI is concerned. The difference is rarely quality; it is the signals an assistant can find and trust.
            </p>
            <Link href="/scan" className="btn-gold mt-8">
              See your own numbers
            </Link>
          </div>
          <figure className="border border-ink-500 bg-ink">
            <div className="flex items-center justify-between border-b border-ink-500 px-5 py-3">
              <span className="text-xs font-bold uppercase tracking-wider text-bone-muted">&ldquo;What is the best dentist in [City]?&rdquo;</span>
              <span className="badge-gold">Example</span>
            </div>
            <ul className="space-y-4 p-5">
              {EXAMPLE_ROWS.map((r) => (
                <li key={r.name}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span className="font-semibold">{r.name}</span>
                    <span className={r.mentions ? 'text-bone-muted' : 'font-bold text-bad'}>
                      named {r.mentions} {r.mentions === 1 ? 'time' : 'times'}
                    </span>
                  </div>
                  <div className="h-2 bg-ink-600" aria-hidden="true">
                    <div className="h-2 bg-gold" style={{ width: `${(r.mentions / 9) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
            <figcaption className="border-t border-ink-500 px-5 py-3 text-xs text-bone-dim">
              Illustrative example with anonymised names. Run a free scan to see the real answers for your business.
            </figcaption>
          </figure>
        </div>
      </section>

      {/* 4. How it works */}
      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">How it works</p>
          <h2 className="h2">Three steps. No jargon.</h2>
          <ol className="mt-10 grid gap-5 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="card">
                <p className="text-4xl font-extrabold text-gold">{s.n}</p>
                <h3 className="mt-4 text-xl">{s.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-bone-muted">{s.text}</p>
              </li>
            ))}
          </ol>
          <Link href="/how-it-works" className="btn-outline mt-8">
            The process in detail
          </Link>
        </div>
      </section>

      {/* 5. AI tools we cover */}
      <section className="border-y border-ink-600 bg-ink-800 py-14">
        <div className="container-site text-center">
          <h2 className="eyebrow mb-6">AI tools we cover</h2>
          <ul className="flex flex-wrap justify-center gap-3">
            {AI_TOOLS.map((t) => (
              <li key={t} className="border border-ink-500 px-5 py-2.5 text-sm font-bold tracking-wide">
                {t}
              </li>
            ))}
          </ul>
          <p className="mx-auto mt-6 max-w-xl text-sm text-bone-muted">{TRACKING_NOTE}</p>
        </div>
      </section>

      {/* 6. What we do */}
      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">What we do</p>
          <h2 className="h2 max-w-2xl">The work that makes AI trust your business.</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {SERVICES.map((s) => (
              <article key={s.title} className="card">
                <span aria-hidden="true" className="block h-0.5 w-8 bg-gold" />
                <h3 className="mt-4 text-lg">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-bone-muted">{s.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Pricing */}
      <section id="pricing" className="section border-y border-ink-600 bg-ink-800">
        <div className="container-site">
          <p className="eyebrow mb-4">Pricing</p>
          <h2 className="h2 mb-10">Start free. Upgrade when you see the gap.</h2>
          <PricingCards />
        </div>
      </section>

      {/* 8. FAQ */}
      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">FAQ</p>
          <h2 className="h2 mb-8">Straight answers.</h2>
          <Faq items={HOME_FAQS} />
        </div>
      </section>

      {/* 9. Final CTA */}
      <section className="border-t border-gold bg-ink-800">
        <div className="container-site py-16 sm:py-20">
          <h2 className="h2 max-w-2xl">See what AI says about your business.</h2>
          <div className="mt-8">
            <ScanForm layout="row" />
          </div>
        </div>
      </section>
    </>
  );
}
