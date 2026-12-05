import type { Metadata } from 'next';
import Link from 'next/link';
import { CONTACT_EMAIL } from '@/components/site/content';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'What data VELOX collects, why, how long we keep it, and how to opt out or have it removed.',
  alternates: { canonical: '/privacy' },
};

const UPDATED = '4 December 2026';

export default function PrivacyPage() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <section className="section">
      <div className="container-site prose-velox">
        <h1>Privacy policy</h1>
        <p>Last updated: {UPDATED}</p>
        <p>
          VELOX (&ldquo;we&rdquo;, &ldquo;us&rdquo;) helps local businesses get recommended by AI assistants. This policy explains what information we collect, why we collect it and what your choices are. If anything is unclear, email {mail}.
        </p>

        <h2>1. Who is responsible for your data</h2>
        <p>VELOX operates velox.click and is the controller of the personal data described here. Contact: {mail}.</p>

        <h2>2. What we collect and why</h2>
        <h3>When you run a free scan</h3>
        <ul>
          <li>The business name, city, service type and (optionally) website you enter. We use these to ask AI tools about that business and show you the result.</li>
          <li>Your IP address, used only to limit abuse of the free scan (a small number of scans per day).</li>
          <li>If you ask for the full report: your name and email address. We use them to send the report and to follow up about it. You can ask us to stop at any time.</li>
        </ul>
        <h3>When you become a client</h3>
        <ul>
          <li>Your name, email address, business details and the answers you give in the onboarding form.</li>
          <li>Access you choose to grant us (for example, manager access to your Google Business Profile) so that we can do the work.</li>
          <li>Scan results, task records and reports for your business.</li>
          <li>Payments are processed by Creem, our payment provider and merchant of record. We receive confirmation of your purchase and subscription status. We never see or store your card details.</li>
        </ul>
        <h3>When we contact a business (outreach)</h3>
        <ul>
          <li>We sometimes email businesses to share what AI assistants say about them. We only use business contact details that the business has published on its own website, together with public listing information such as name, address and website.</li>
          <li>We store that business contact address, the emails we sent, any reply, and whether the business has opted out.</li>
          <li>Our legal basis is legitimate interest in business-to-business communication about a relevant service. We keep these emails relevant, identify ourselves honestly, and include a working unsubscribe link in every message.</li>
        </ul>
        <h3>Website basics</h3>
        <ul>
          <li>We use essential cookies only: one to keep you logged in to the client portal, and a security check (Cloudflare Turnstile) on the free scan form to block automated abuse. We do not use advertising cookies.</li>
          <li>Our hosting provider keeps standard server logs for security and troubleshooting.</li>
        </ul>

        <h2>3. Opting out of our emails</h2>
        <p>
          Every outreach email has a one-click unsubscribe link. You can also reply &ldquo;no&rdquo; or email {mail}. Opt-outs are honoured immediately and permanently: we keep your address on a suppression list solely so that we never email it again.
        </p>

        <h2>4. Who we share data with</h2>
        <p>We do not sell personal data. We share it only with the service providers we need to run VELOX:</p>
        <ul>
          <li>AI providers (OpenAI, Google, Anthropic, Perplexity and xAI): we send them questions about publicly listed businesses, such as &ldquo;What is the best dentist in Manchester?&rdquo;. We do not send them your name or email address.</li>
          <li>Hosting and database providers (Render and MongoDB Atlas).</li>
          <li>Email providers (Resend for reports and login links; Google Workspace/Gmail for correspondence).</li>
          <li>Creem for payments, Cloudflare for bot protection, Google Places for public business listing information, and Cal.com if you book a call.</li>
        </ul>
        <p>Some of these providers are located outside your country. Where required, transfers are covered by the provider&apos;s standard contractual safeguards.</p>

        <h2>5. How long we keep data</h2>
        <ul>
          <li>Free scan results and report requests: up to 24 months.</li>
          <li>Client records: for the length of the engagement and up to 6 years afterwards where needed for accounting and legal purposes.</li>
          <li>Outreach contact records: up to 24 months after the last contact. Suppression (opt-out) entries are kept indefinitely so the opt-out stays effective.</li>
        </ul>

        <h2>6. Security</h2>
        <p>Data is encrypted in transit. Sensitive credentials are encrypted at rest, access to our systems is restricted, and client portal logins use one-time links instead of passwords.</p>

        <h2>7. Your rights</h2>
        <p>
          Depending on where you live (including the UK, the EU and California), you may have the right to access, correct, delete or restrict the use of your personal data, to object to processing based on legitimate interest, and to receive a copy of your data. To use any of these rights, email {mail}. We respond within 30 days. You also have the right to complain to your local data protection authority.
        </p>

        <h2>8. Changes</h2>
        <p>If we change this policy we will update the date above. For significant changes we will tell clients by email.</p>

        <p>
          See also our <Link href="/terms">terms of service</Link>.
        </p>
      </div>
    </section>
  );
}
