import type { Metadata } from 'next';
import { AI_TOOLS, TRACKING_NOTE } from '@/components/site/content';
import { ScanForm } from '@/components/site/ScanForm';

export const metadata: Metadata = {
  title: 'Free AI visibility scan',
  description: 'Find out in 30 seconds whether ChatGPT, Gemini, Claude, Perplexity and Grok recommend your business, and who they recommend instead.',
  alternates: { canonical: '/scan' },
};

const POINTS = [
  { title: 'Your visibility score', text: 'How often AI tools name your business when asked for a recommendation, from 0 to 100.' },
  { title: 'Who AI recommends instead', text: 'The top competitors that appear in the answers where you should be.' },
  { title: 'A full report by email', text: 'Enter your email on the result page and we send the complete breakdown as a PDF.' },
];

export default function ScanPage() {
  return (
    <section className="section">
      <div className="container-site">
        <p className="eyebrow mb-4">Free AI scan</p>
        <h1 className="h1 max-w-3xl">See what AI says about your business.</h1>
        <p className="lead mt-5 max-w-2xl">We ask AI assistants the questions your customers ask, and show you whether you are in the answer.</p>
        <div className="card mt-10 max-w-2xl">
          <ScanForm layout="stack" showWebsite />
        </div>
        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {POINTS.map((p) => (
            <article key={p.title} className="card">
              <h2 className="text-lg">{p.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-bone-muted">{p.text}</p>
            </article>
          ))}
        </div>
        <p className="mt-8 text-sm text-bone-dim">
          Covers {AI_TOOLS.join(' · ')}. {TRACKING_NOTE} The scan only asks AI tools about publicly listed businesses.
        </p>
      </div>
    </section>
  );
}
