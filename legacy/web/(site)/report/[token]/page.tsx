import { ENGINE_LABELS } from '@velox/core/config';
import { PLANS } from '@velox/core/config/pricing';
import { connectDb } from '@velox/core/db';
import { ensureReportPdf, reportView } from '@velox/core/public';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CheckoutButton } from '@/components/site/CheckoutButton';
import { CAL_URL } from '@/components/site/content';
import { ScoreGauge } from '@/components/site/ScoreGauge';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Your AI visibility report',
  description: 'How often AI assistants recommend your business, and who they recommend instead.',
  robots: { index: false, follow: false },
};

const label = (id: string) => (ENGINE_LABELS as Record<string, string>)[id] ?? id;

/** Personal report page. Opened from a private signed link; the visitor fills in nothing. */
export default async function ReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await connectDb();
  const r = await reportView(decodeURIComponent(token));
  if (!r) notFound();
  // The PDF copy is made in the background the first time the page is opened (or when the link is sent).
  if (!r.hasPdf) await ensureReportPdf(r.scanId).catch(() => {});

  const { name, niche, city } = r.business;
  const starter = PLANS.starter;
  const audit = PLANS.audit;
  const quick = r.queryCount < 10;
  const verdict =
    r.score === 0
      ? `AI tools did not mention ${name} in any answer.`
      : r.score < 25
        ? `AI tools rarely mention ${name}.`
        : r.score < 60
          ? `AI tools mention ${name} some of the time.`
          : `AI tools mention ${name} in most answers.`;

  return (
    <section className="section">
      <div className="container-site space-y-6">
        <header>
          <p className="eyebrow mb-3">AI visibility report</p>
          <h1 className="text-3xl sm:text-4xl">{name}</h1>
          <p className="mt-2 text-bone-muted">
            {niche} in {city} · checked {new Date(r.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <section className="card flex flex-col items-center justify-center text-center">
            <ScoreGauge score={r.score} />
            <p className="mt-5 text-lg font-bold">
              Mentioned in {r.mentions} of {r.total} AI answers
            </p>
            <p className="mt-2 text-sm text-bone-muted">{verdict}</p>
          </section>

          <section className="card">
            <h2 className="text-xl">Businesses AI recommends instead</h2>
            {r.competitors.length ? (
              <ol className="mt-5 space-y-4">
                {r.competitors.map((c, i) => (
                  <li key={c.name}>
                    <div className="mb-1.5 flex justify-between gap-4 text-sm">
                      <span className="font-semibold">
                        <span className="mr-2 text-gold">{i + 1}.</span>
                        {c.name}
                      </span>
                      <span className="shrink-0 text-bone-muted">
                        {c.mentions} {c.mentions === 1 ? 'mention' : 'mentions'}
                      </span>
                    </div>
                    <div className="h-1.5 bg-ink-600" aria-hidden="true">
                      <div className="h-1.5 bg-gold" style={{ width: `${Math.min(100, (c.mentions / Math.max(1, r.competitors[0].mentions)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-bone-muted">The AI answers did not name specific competing businesses for these questions.</p>
            )}
          </section>
        </div>

        <section className="card-gold grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <p className="eyebrow mb-2">Want us to fix this for you?</p>
            <h2 className="text-2xl">
              {starter.name}: ${starter.priceUsd}/month, cancel anytime
            </h2>
            <p className="mt-2 max-w-xl text-sm text-bone-muted">{starter.features.join(' · ')}</p>
          </div>
          <div className="flex flex-col gap-3">
            <CheckoutButton plan="starter" label={`Fix this for me — $${starter.priceUsd}/month`} email={r.email || undefined} scanId={r.scanId} className="btn-gold w-full" />
            {CAL_URL && (
              <a href={CAL_URL} target="_blank" rel="noopener noreferrer" className="btn-outline">
                Talk to us first
              </a>
            )}
          </div>
        </section>

        {r.engines.length > 0 && (
          <section className="card">
            <h2 className="text-xl">By AI tool</h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {r.engines.map((e) => (
                <li key={e.engine} className="border border-ink-600 p-4">
                  <p className="text-sm font-bold">{label(e.engine)}</p>
                  <p className={`mt-1 text-sm ${e.mentions ? 'text-ok' : 'text-bad'}`}>
                    {e.mentions ? `Mentioned you in ${e.mentions} of ${e.total}` : `Not mentioned (0 of ${e.total})`}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {r.results.length > 0 && (
          <section className="card overflow-x-auto">
            <h2 className="mb-4 text-xl">Every answer we collected</h2>
            <table className="table min-w-[640px]">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>AI tool</th>
                  <th>You</th>
                  <th>Recommended</th>
                </tr>
              </thead>
              <tbody>
                {r.results.map((x, i) => (
                  <tr key={i}>
                    <td className="max-w-[240px]">{x.query}</td>
                    <td className="whitespace-nowrap">{label(x.engine)}</td>
                    <td>{x.targetMentioned ? <span className="badge-ok">Mentioned{x.targetRank ? ` #${x.targetRank}` : ''}</span> : <span className="badge-bad">Missing</span>}</td>
                    <td className="text-bone-muted">{x.recommended.join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {r.example && (
          <section className="card">
            <h2 className="text-xl">An example answer</h2>
            <p className="mt-3 text-sm text-bone-muted">
              We asked {label(r.example.engine)}: <span className="text-bone">&ldquo;{r.example.query}&rdquo;</span>
            </p>
            <blockquote className="mt-4 whitespace-pre-wrap border-l-2 border-gold pl-4 text-sm leading-relaxed text-bone-muted">
              {r.example.answer}
              {r.example.answer.length >= 700 ? '…' : ''}
            </blockquote>
          </section>
        )}

        {r.sources.length > 0 && (
          <section className="card">
            <h2 className="text-xl">Websites the AI tools relied on</h2>
            <p className="mt-2 text-sm text-bone-muted">Being listed accurately on these sites is one of the quickest ways to start appearing in answers.</p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {r.sources.map((s) => (
                <li key={s.domain} className="badge">
                  {s.domain} · {s.count}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card">
          <h2 className="text-xl">The first three things to fix</h2>
          <ol className="mt-5 space-y-5">
            {r.fixes.map((f, i) => (
              <li key={f.title} className="border-l-2 border-gold pl-4">
                <p className="font-bold">
                  {i + 1}. {f.title}
                </p>
                <p className="mt-1 text-sm text-bone-muted">
                  <span className="font-semibold text-bone">Why: </span>
                  {f.why}
                </p>
                <p className="mt-1 text-sm text-bone-muted">
                  <span className="font-semibold text-bone">What to do: </span>
                  {f.how}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section className="card grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <h2 className="text-xl">How to read this report</h2>
            <p className="mt-2 max-w-2xl text-sm text-bone-muted">
              {quick ? 'This was a quick check: ' : 'We asked '}
              {r.queryCount} buyer {r.queryCount === 1 ? 'question' : 'questions'} {quick ? 'asked ' : ''}on {r.engines.length} AI {r.engines.length === 1 ? 'tool' : 'tools'}. AI answers change from day to
              day, so treat it as a snapshot.{' '}
              {quick && `The ${audit.name} (${audit.priceUsd}, one-time) asks 30 questions on every AI tool we track and gives you the full fix list. `}
              No one can honestly guarantee a specific AI answer; we measure progress with weekly re-scans.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            {quick && <CheckoutButton plan="audit" label={`Get the full audit — $${audit.priceUsd}`} email={r.email || undefined} scanId={r.scanId} className="btn-outline w-full" />}
            {r.hasPdf && (
              <a href={`/api/report/${encodeURIComponent(token)}/pdf`} className="btn-outline" target="_blank" rel="noopener noreferrer">
                Download as PDF
              </a>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
