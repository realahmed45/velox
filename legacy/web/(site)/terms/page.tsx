import { FOUNDING_OFFER, PLANS } from '@velox/core/config/pricing';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CONTACT_EMAIL } from '@/components/site/content';

export const metadata: Metadata = {
  title: 'Terms of service',
  description: 'The terms that apply when you use the VELOX website, free scan, audit and monthly plans.',
  alternates: { canonical: '/terms' },
};

const UPDATED = '4 December 2026';

export default function TermsPage() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <section className="section">
      <div className="container-site prose-velox">
        <h1>Terms of service</h1>
        <p>Last updated: {UPDATED}</p>
        <p>These terms apply when you use velox.click, run a free scan, or buy a service from VELOX (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By using the site or buying a plan you agree to them.</p>

        <h2>1. What we provide</h2>
        <ul>
          <li><strong>{PLANS.free.name}:</strong> an automated check of how often selected AI tools mention a business for a small set of questions.</li>
          <li><strong>{PLANS.audit.name} (${PLANS.audit.priceUsd}, one-time):</strong> {PLANS.audit.features.join('; ')}.</li>
          <li><strong>{PLANS.starter.name} (${PLANS.starter.priceUsd} per month):</strong> {PLANS.starter.features.join('; ')}.</li>
          <li><strong>{PLANS.growth.name} (${PLANS.growth.priceUsd} per month):</strong> {PLANS.growth.features.join('; ')}.</li>
        </ul>
        <p>The current description of each plan is on our <Link href="/pricing">pricing page</Link>.</p>

        <h2>2. No guaranteed results</h2>
        <p>
          AI assistants are operated by third parties. Their answers vary between users and change over time, and we do not control them. We do not guarantee that any AI tool will mention or recommend your business, or any particular position or score. What we commit to is doing the work described in your plan carefully, reporting it transparently, and measuring the outcome regularly.
        </p>
        <p>Scan results are a snapshot based on a sample of questions at a point in time. They are provided for information and are not a statement of fact about any business.</p>

        <h2>3. Payment and billing</h2>
        <ul>
          <li>Payments are processed by Creem, which acts as our payment provider and merchant of record. Creem&apos;s own terms apply to the payment itself, and the charge on your statement may show Creem&apos;s name.</li>
          <li>Monthly plans renew automatically each month until cancelled. Prices are in US dollars and may exclude taxes that Creem is required to collect.</li>
          {FOUNDING_OFFER.enabled && (
            <li>
              Founding offer: the first {FOUNDING_OFFER.slots} clients pay ${FOUNDING_OFFER.firstMonthUsd} for their first month of {PLANS[FOUNDING_OFFER.plan].name}. The plan then renews at the standard price.
            </li>
          )}
          <li>If a payment fails, we may pause work until it is resolved.</li>
        </ul>

        <h2>4. Cancelling and refunds</h2>
        <ul>
          <li>There are no long contracts. You can cancel a monthly plan at any time from the &ldquo;Manage billing&rdquo; link in your client portal, or by emailing {mail}.</li>
          <li>When you cancel, your plan stays active until the end of the period you have already paid for. We do not charge you again.</li>
          <li>The audit is a one-time service. If we have not yet started your audit, we will refund it on request. Once it has been delivered it is non-refundable.</li>
          <li>If you believe we have not delivered what your plan describes, email us within 14 days of the charge and we will put it right or refund that charge.</li>
        </ul>

        <h2>5. What we need from you</h2>
        <ul>
          <li>Accurate information about your business. We only publish real, accurate details that you have confirmed.</li>
          <li>Timely access where the work requires it, for example manager access to your Google Business Profile or the ability to edit your website.</li>
          <li>Approval of content before it is published in your name.</li>
        </ul>
        <p>You remain responsible for your own business listings, website and regulatory obligations (for example, professional advertising rules in your industry).</p>

        <h2>6. How we work</h2>
        <p>We do not create fake reviews, write reviews on behalf of customers, create fake listings, or post spam. We will decline any request to do so.</p>

        <h2>7. Acceptable use of the free scan</h2>
        <p>The free scan is for checking genuine, publicly listed businesses. Do not use it to automate bulk queries, to probe or disrupt our systems, or for any unlawful purpose. We limit the number of scans per person and may block abusive use.</p>

        <h2>8. Intellectual property</h2>
        <p>Reports and content we produce for you as part of a paid plan are yours to use for your business once paid for. Our website, software, methods and templates remain ours.</p>

        <h2>9. Liability</h2>
        <p>
          To the extent the law allows, our total liability for any claim relating to our services is limited to the amount you paid us in the three months before the claim arose, and we are not liable for indirect or consequential losses such as lost profits. Nothing in these terms limits liability that cannot legally be limited.
        </p>

        <h2>10. Privacy</h2>
        <p>Our <Link href="/privacy">privacy policy</Link> explains how we handle personal data, including how to opt out of emails from us.</p>

        <h2>11. Changes to these terms</h2>
        <p>We may update these terms. The date above shows the latest version. If a change materially affects an active subscription, we will tell you by email before it takes effect.</p>

        <h2>12. Contact</h2>
        <p>Questions about these terms: {mail}.</p>
      </div>
    </section>
  );
}
