import { NO_CONTRACT_TEXT } from '@velox/core/config/pricing';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CONTACT_EMAIL, PRICING_FAQS } from '@/components/site/content';
import { Faq } from '@/components/site/Faq';
import { PricingCards } from '@/components/site/PricingCards';

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'Simple pricing for AI visibility: a free scan, a one-time audit, and monthly plans with no long contracts.',
  alternates: { canonical: '/pricing' },
};

export default function PricingPage() {
  return (
    <>
      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">Pricing</p>
          <h1 className="h1 max-w-3xl">Simple pricing. No surprises.</h1>
          <p className="lead mb-12 mt-5 max-w-2xl">Start with the free scan. Pay only when you want us to do the work. {NO_CONTRACT_TEXT}</p>
          <PricingCards />
        </div>
      </section>
      <section className="section border-t border-ink-600 bg-ink-800">
        <div className="container-site">
          <h2 className="h2 mb-8">Pricing questions</h2>
          <Faq items={PRICING_FAQS} />
          <p className="mt-10 text-bone-muted">
            Something else? Email <a href={`mailto:${CONTACT_EMAIL}`} className="text-gold underline underline-offset-4">{CONTACT_EMAIL}</a> or{' '}
            <Link href="/scan" className="text-gold underline underline-offset-4">run the free scan</Link> first.
          </p>
        </div>
      </section>
    </>
  );
}
