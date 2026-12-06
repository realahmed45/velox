import type { Metadata } from 'next';
import { VELOX_PRICING } from '@velox/core/config';

// The public page at velox.click, for agencies. The private dashboard lives under /admin.
export const metadata: Metadata = {
  title: 'VELOX: lower software costs for marketing agencies',
  description: 'VELOX replaces the per-seat software a marketing agency pays for with open-source software that we install, host and maintain. You own the data and pay less.',
  robots: { index: true, follow: true },
};

const CONTACT = process.env.CONTACT_EMAIL || 'hello@velox.click';
const WHATSAPP = (process.env.WHATSAPP_NUMBER || '').replace(/[^0-9]/g, '');
const mailto = `mailto:${CONTACT}?subject=${encodeURIComponent('Software cost audit')}`;
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

const REPLACED: Array<[string, string]> = [
  ['Project management', 'ClickUp, Asana, monday.com, Teamwork'],
  ['Time tracking', 'Harvest, Toggl, Clockify'],
  ['Sales CRM', 'HubSpot Sales, Pipedrive'],
  ['Helpdesk and live chat', 'Zendesk, Intercom, Help Scout, Freshdesk'],
  ['Proposals and e-signature', 'PandaDoc, DocuSign'],
  ['Forms and surveys', 'Typeform, Jotform'],
  ['Scheduling', 'Calendly'],
  ['Automation', 'Zapier, Make'],
  ['Password manager', 'NordPass, 1Password'],
  ['Internal wiki', 'Notion, Confluence'],
  ['Bulk email', 'Mailchimp'],
];

const STEPS: Array<[string, string]> = [
  ['A free 20-minute audit', 'We go through what you pay for today and what could be replaced. You get a one-page estimate with the numbers.'],
  ['Setup and migration', 'We install the replacements on a server that belongs to you, move your data across and show your team around.'],
  ['We keep it running', 'Hosting, nightly off-site backups, updates and support are included in one monthly fee. No per-seat charges.'],
];

const FAQ: Array<[string, string]> = [
  ['Who owns the software and the data?', 'You do. The software is open source and runs on a server in your name. If you ever leave us, you keep everything.'],
  ['What do you not replace?', 'Email and office suites (Google Workspace, Microsoft 365), accounting, payroll, SEO tools and design tools stay as they are.'],
  ['Will my team have to change how they work?', 'They get tools that do the same job, with their existing data imported. There is a learning curve, as with any switch, and we help with it.'],
  ['What if it does not save us money?', 'If your monthly total is not lower than before, the first month is free.'],
  ['Is anything built before we pay?', 'No. The audit and the estimate are free. We install only after you decide to go ahead.'],
];

export default function Home() {
  return (
    <>
      <header className="border-b border-ink-600">
        <div className="container-site flex items-center justify-between py-5">
          <span className="text-lg font-extrabold tracking-[0.3em] text-gold">VELOX</span>
          <a href={mailto} className="btn-outline btn-sm">
            Book the free audit
          </a>
        </div>
      </header>

      <main>
        <section className="section">
          <div className="container-site max-w-4xl">
            <p className="eyebrow mb-5">For marketing agencies of 40 to 80 people</p>
            <h1 className="h1">Stop paying per seat for software you could own.</h1>
            <p className="lead mt-6 max-w-2xl">
              VELOX replaces the per-seat tools your agency pays for with open-source software that we install, host and maintain for you. Your team keeps working the same way. You own the data, and the bill goes down.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <a href={mailto} className="btn-gold">
                Book a free 20-minute audit
              </a>
              <a href="#pricing" className="btn-outline">
                See the pricing
              </a>
            </div>
          </div>
        </section>

        <section className="section border-t border-ink-600 bg-ink-800">
          <div className="container-site">
            <p className="eyebrow mb-4">What we replace</p>
            <h2 className="h2 max-w-2xl">The everyday tools that charge for every person you hire.</h2>
            <div className="mt-10 grid gap-px bg-ink-600 sm:grid-cols-2 lg:grid-cols-3">
              {REPLACED.map(([kind, examples]) => (
                <div key={kind} className="bg-ink-800 p-6">
                  <h3 className="text-base">{kind}</h3>
                  <p className="mt-1 text-sm text-bone-muted">Instead of {examples}</p>
                </div>
              ))}
              <div className="bg-ink-800 p-6">
                <h3 className="text-base text-bone-muted">Not replaced</h3>
                <p className="mt-1 text-sm text-bone-dim">Email and office suite, accounting, payroll, SEO and design tools.</p>
              </div>
            </div>
            <p className="mt-6 max-w-2xl text-sm text-bone-dim">Each replacement is established open-source software with an active community, set up for you and kept up to date by us.</p>
          </div>
        </section>

        <section className="section border-t border-ink-600">
          <div className="container-site">
            <p className="eyebrow mb-4">How it works</p>
            <div className="grid gap-6 md:grid-cols-3">
              {STEPS.map(([title, text], i) => (
                <div key={title} className="card">
                  <p className="text-3xl font-extrabold text-gold">{i + 1}</p>
                  <h3 className="mt-3 text-lg">{title}</h3>
                  <p className="mt-2 text-sm text-bone-muted">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="section border-t border-ink-600 bg-ink-800">
          <div className="container-site">
            <p className="eyebrow mb-4">Pricing</p>
            <h2 className="h2 max-w-2xl">Tied to what you save, not to how many people you employ.</h2>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              <div className="card-gold">
                <p className="label">Monthly</p>
                <p className="text-3xl font-extrabold">{VELOX_PRICING.feeShareOfReplacedBill * 100}%</p>
                <p className="mt-2 text-sm text-bone-muted">
                  of the software bill we replace, with a minimum of {usd(VELOX_PRICING.minMonthlyUsd)} a month. Hosting, backups, updates and support are included.
                </p>
              </div>
              <div className="card">
                <p className="label">Setup and migration</p>
                <p className="text-3xl font-extrabold">
                  {usd(VELOX_PRICING.setupMinUsd)}–{VELOX_PRICING.setupMaxUsd.toLocaleString('en-US')}
                </p>
                <p className="mt-2 text-sm text-bone-muted">Once, depending on how many tools and how much data. Half upfront.</p>
              </div>
              <div className="card">
                <p className="label">Guarantee</p>
                <p className="text-3xl font-extrabold">First month free</p>
                <p className="mt-2 text-sm text-bone-muted">if your monthly total is not lower than it was before.</p>
              </div>
            </div>
            <p className="mt-6 max-w-2xl text-sm text-bone-dim">
              Example: an agency paying {usd(4000)} a month for tools we can replace would pay VELOX {usd(4000 * VELOX_PRICING.feeShareOfReplacedBill)} a month instead. Your own figure comes from the audit, using your real invoices.
            </p>
          </div>
        </section>

        <section className="section border-t border-ink-600">
          <div className="container-site max-w-3xl">
            <p className="eyebrow mb-4">Questions</p>
            <div className="divide-y divide-ink-600 border-y border-ink-600">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group py-5">
                  <summary className="cursor-pointer list-none text-lg font-bold marker:hidden group-open:text-gold">{q}</summary>
                  <p className="mt-3 text-bone-muted">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="section border-t border-ink-600 bg-ink-800">
          <div className="container-site max-w-3xl text-center">
            <h2 className="h2">Find out what your agency could save.</h2>
            <p className="lead mt-4">A free 20-minute audit, and a one-page estimate to keep. No obligation.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href={mailto} className="btn-gold">
                Email {CONTACT}
              </a>
              {WHATSAPP && (
                <a href={`https://wa.me/${WHATSAPP}`} target="_blank" rel="noreferrer" className="btn-outline">
                  Message on WhatsApp
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-ink-600">
        <div className="container-site flex flex-wrap items-center justify-between gap-3 py-8 text-xs text-bone-dim">
          <span>VELOX · run by Ahmed{process.env.BUSINESS_POSTAL_ADDRESS ? ` · ${process.env.BUSINESS_POSTAL_ADDRESS}` : ''}</span>
          <a href="/privacy" className="underline hover:text-gold">
            Privacy
          </a>
        </div>
      </footer>
    </>
  );
}
