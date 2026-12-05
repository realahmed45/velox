import type { Metadata } from 'next';
import Link from 'next/link';
import { TRACKING_NOTE } from '@/components/site/content';
import { ScanForm } from '@/components/site/ScanForm';

export const metadata: Metadata = {
  title: 'How it works',
  description: 'How VELOX gets local businesses recommended by AI assistants: scan what AI says, fix the signals AI trusts, and track the score every week.',
  alternates: { canonical: '/how-it-works' },
};

const PHASES = [
  {
    n: '01',
    title: 'Scan',
    lead: 'We test what AI says about you.',
    points: [
      'We write the questions a real customer would ask, such as "What is the best dentist in Manchester?", using your service and your city.',
      'We put each question to the AI tools we track, with web search switched on, the same way your customers use them.',
      'We record every business each answer recommends and the sources it cites.',
      'Your visibility score is the share of answers that mention you. If you are named in 3 of 15 answers, your score is 20.',
    ],
  },
  {
    n: '02',
    title: 'Fix',
    lead: 'We fix the signals AI trusts: profiles, reviews, listings, website structure.',
    points: [
      'Business profiles: Google Business Profile, Bing Places and Apple Business Connect, with every field completed and consistent.',
      'Listings: the same name, address and phone number across the directories that matter for your niche and country.',
      'Website structure: schema markup, a plain-language FAQ, a clear about page with real credentials, and an llms.txt file.',
      'Reviews: a simple after-visit message that asks real customers for a review. We never write or buy reviews.',
      'On the Growth plan: content pages that answer buyer questions, and listings on the niche lists and guides AI already cites.',
    ],
  },
  {
    n: '03',
    title: 'Get recommended',
    lead: 'We track your score every week.',
    points: [
      'Every Monday we re-run your question set and update your score.',
      'Your client portal shows the trend, the competitors named most often, and each task with its status.',
      'You get a written report every month: score then and now, what we completed, and what is next.',
      'If your score drops sharply, we are alerted and look into it.',
    ],
  },
];

const RULES = [
  'No fake reviews, and no reviews written on behalf of customers.',
  'No spam posts on forums or social media.',
  'No fake listings or invented credentials.',
  'No promises of a guaranteed position. AI answers change, and anyone who guarantees #1 is guessing.',
];

export default function HowItWorksPage() {
  return (
    <>
      <section className="section">
        <div className="container-site">
          <p className="eyebrow mb-4">How it works</p>
          <h1 className="h1 max-w-3xl">Scan. Fix. Get recommended.</h1>
          <p className="lead mt-5 max-w-2xl">AI assistants recommend the businesses they can find, verify and trust. Our job is to make yours one of them, and to prove it with weekly measurement.</p>
        </div>
      </section>

      {PHASES.map((p, i) => (
        <section key={p.n} className={`section border-t border-ink-600 ${i % 2 === 0 ? 'bg-ink-800' : ''}`}>
          <div className="container-site grid gap-8 lg:grid-cols-[280px_1fr]">
            <div>
              <p className="text-5xl font-extrabold text-gold">{p.n}</p>
              <h2 className="h2 mt-3">{p.title}</h2>
              <p className="mt-3 text-bone-muted">{p.lead}</p>
            </div>
            <ul className="space-y-4">
              {p.points.map((pt) => (
                <li key={pt} className="card flex gap-4 text-sm leading-relaxed">
                  <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 bg-gold" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      <section className="section border-t border-ink-600">
        <div className="container-site grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="h2">What we will not do</h2>
            <p className="mt-4 text-bone-muted">Shortcuts get businesses removed from the platforms AI relies on. We only publish real, accurate information that you have approved.</p>
            <ul className="mt-6 space-y-3 text-sm">
              {RULES.map((r) => (
                <li key={r} className="flex gap-3">
                  <span aria-hidden="true" className="font-bold text-bad">×</span>
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="h2">Which AI tools</h2>
            <p className="mt-4 text-bone-muted">{TRACKING_NOTE}</p>
            <p className="mt-4 text-bone-muted">Copilot and Meta AI do not offer a way to measure answers automatically, so we check them by hand and add the results to your scan.</p>
            <Link href="/pricing" className="btn-outline mt-6">
              See pricing
            </Link>
          </div>
        </div>
      </section>

      <section className="border-t border-gold bg-ink-800">
        <div className="container-site py-16">
          <h2 className="h2 max-w-2xl">Start with step one. It is free.</h2>
          <div className="mt-8">
            <ScanForm layout="row" />
          </div>
        </div>
      </section>
    </>
  );
}
