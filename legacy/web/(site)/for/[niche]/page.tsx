import { NICHE_PAGES } from '@velox/core/config';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { HOME_FAQS, TRACKING_NOTE } from '@/components/site/content';
import { Faq } from '@/components/site/Faq';
import { ScanForm } from '@/components/site/ScanForm';

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(NICHE_PAGES).map((niche) => ({ niche }));
}

// Niche-specific points. Kept factual: what AI tools look at, not invented results.
const SIGNALS: Record<string, Array<{ title: string; text: string }>> = {
  dentists: [
    { title: 'Treatments in plain text', text: 'Implants, whitening, emergency appointments and prices written on the page, not hidden in images or PDFs.' },
    { title: 'Named, registered clinicians', text: 'Each dentist listed with qualifications and registration details that an assistant can verify.' },
    { title: 'Reviews that mention treatments', text: 'Real patient reviews across Google and healthcare directories, requested after genuine visits.' },
  ],
  clinics: [
    { title: 'Clear services and conditions', text: 'Every treatment and condition you handle described in plain language, with who it is for.' },
    { title: 'Practitioner credentials', text: 'Named practitioners, qualifications and professional memberships on an about page AI can read.' },
    { title: 'Consistent listings', text: 'The same name, address, phone and hours on Google, Bing, Apple and healthcare directories.' },
  ],
  lawyers: [
    { title: 'Practice areas as answers', text: 'Pages that answer the questions clients ask, such as costs, timelines and what to bring to a first meeting.' },
    { title: 'Verifiable credentials', text: 'Named lawyers with admissions, regulator numbers and memberships stated clearly.' },
    { title: 'Presence on legal directories', text: 'Accurate profiles on the legal directories and local lists that assistants cite.' },
  ],
  'real-estate': [
    { title: 'Areas you actually cover', text: 'Neighbourhood pages with real local knowledge, so AI connects you to the right locations.' },
    { title: 'Agent profiles', text: 'Named agents with licences, experience and specialisms that an assistant can verify.' },
    { title: 'Reviews and listings in sync', text: 'Consistent details across Google, property portals and local directories.' },
  ],
};

type Params = Promise<{ niche: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { niche } = await params;
  const n = NICHE_PAGES[niche];
  if (!n) return {};
  return {
    title: `AI visibility for ${n.plural}`,
    description: `When someone asks ChatGPT or Gemini for the best ${n.niche} nearby, are you in the answer? Free AI visibility scan for ${n.plural}.`,
    alternates: { canonical: `/for/${niche}` },
  };
}

export default async function NichePage({ params }: { params: Params }) {
  const { niche } = await params;
  const n = NICHE_PAGES[niche];
  if (!n) notFound();
  const signals = SIGNALS[niche] ?? [];

  return (
    <>
      <section className="border-b border-ink-600">
        <div className="container-site py-16 sm:py-24">
          <p className="eyebrow mb-5">AI visibility for {n.plural}</p>
          <h1 className="h1 max-w-4xl">When someone asks AI for the best {n.niche} nearby, are you in the answer?</h1>
          <p className="lead mt-6 max-w-2xl">Customers now ask ChatGPT, Gemini and Perplexity who to choose. VELOX makes sure the answer is you.</p>
          <div className="card mt-10">
            <ScanForm layout="row" defaultNiche={n.niche} />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">What customers ask</p>
          <h2 className="h2 max-w-2xl">These questions now go to AI first.</h2>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {n.examples.map((q) => (
              <li key={q} className="card text-lg font-semibold">&ldquo;{q}&rdquo;</li>
            ))}
          </ul>
          <p className="mt-6 max-w-2xl text-sm text-bone-muted">An assistant answers each one with a short list of names. Our free scan asks questions like these for your city and shows you who is on that list.</p>
        </div>
      </section>

      {signals.length > 0 && (
        <section className="section border-y border-ink-600 bg-ink-800">
          <div className="container-site">
            <p className="eyebrow mb-4">What we fix for {n.plural}</p>
            <h2 className="h2 max-w-2xl">The signals AI looks for before it recommends a {n.niche}.</h2>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {signals.map((s) => (
                <article key={s.title} className="card">
                  <span aria-hidden="true" className="block h-0.5 w-8 bg-gold" />
                  <h3 className="mt-4 text-lg">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-bone-muted">{s.text}</p>
                </article>
              ))}
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/how-it-works" className="btn-outline">How it works</Link>
              <Link href="/pricing" className="btn-outline">Pricing</Link>
            </div>
            <p className="mt-6 text-sm text-bone-dim">{TRACKING_NOTE}</p>
          </div>
        </section>
      )}

      <section className="section">
        <div className="container-site">
          <h2 className="h2 mb-8">Questions {n.plural} ask us</h2>
          <Faq items={HOME_FAQS} />
        </div>
      </section>

      <section className="border-t border-gold bg-ink-800">
        <div className="container-site py-16">
          <h2 className="h2 max-w-2xl">See what AI says about your business.</h2>
          <div className="mt-8">
            <ScanForm layout="row" defaultNiche={n.niche} />
          </div>
        </div>
      </section>
    </>
  );
}
