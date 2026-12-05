import { ENGINE_LABELS } from '@velox/core/config';
import { formatPrice, PLANS } from '@velox/core/config/pricing';
import { connectDb } from '@velox/core/db';
import { adminEmail, env } from '@velox/core/env';
import { Business, Client, Report, Scan, Task } from '@velox/core/models';
import type { BusinessDoc, ClientDoc, ReportDoc, ScanDoc, TaskDoc } from '@velox/core/models/types';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import BillingButton from '@/components/portal/BillingButton';
import OnboardingForm, { type OnboardingInitial } from '@/components/portal/OnboardingForm';
import ScoreChart from '@/components/portal/ScoreChart';
import TaskKit from '@/components/portal/TaskKit';
import { plain } from '@/lib/api';
import { clientOrRedirect } from '@/lib/auth';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

const CATEGORY_LABELS: Record<TaskDoc['category'], string> = {
  foundation: 'Foundation',
  website: 'Website',
  citations: 'Citations and directories',
  reviews: 'Reviews',
  content: 'Content',
};
const CATEGORY_ORDER: TaskDoc['category'][] = ['foundation', 'website', 'citations', 'reviews', 'content'];
const TASK_BADGE: Record<TaskDoc['status'], { cls: string; label: string }> = {
  todo: { cls: 'badge', label: 'To do' },
  in_progress: { cls: 'badge-gold', label: 'In progress' },
  done: { cls: 'badge-ok', label: 'Done' },
  blocked: { cls: 'badge-warn', label: 'Waiting' },
};
const STATUS_BADGE: Record<ClientDoc['status'], { cls: string; label: string }> = {
  onboarding: { cls: 'badge-gold', label: 'Onboarding' },
  active: { cls: 'badge-ok', label: 'Active' },
  paused: { cls: 'badge-warn', label: 'Paused' },
  cancelled: { cls: 'badge-bad', label: 'Cancelled' },
};
const REPORT_LABELS: Record<ReportDoc['kind'], string> = { monthly: 'Monthly report', audit: 'Audit report', free_scan: 'Scan report' };

const fmtDate = (d?: Date | string | null) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const safeUrl = (u?: string | null) => (u && /^https?:\/\//i.test(u) ? u : null);

export default async function PortalPage() {
  const session = await clientOrRedirect();
  await connectDb();
  const client = (await Client.findById(session.clientId).lean()) as ClientDoc | null;
  if (!client) redirect('/portal/login');

  const [business, tasks, reports] = await Promise.all([
    client.businessId ? (Business.findById(client.businessId).lean() as Promise<BusinessDoc | null>) : Promise.resolve(null),
    Task.find({ clientId: client._id }).sort({ order: 1 }).lean() as Promise<TaskDoc[]>,
    Report.find({ clientId: client._id }).sort({ createdAt: -1 }).limit(36).lean() as Promise<ReportDoc[]>,
  ]);
  const scans = business
    ? ((await Scan.find({ businessId: business._id, status: 'done', type: { $in: ['audit', 'weekly', 'manual'] } })
        .sort({ createdAt: 1 })
        .select('score mentions total competitors results.engine results.error results.targetMentioned createdAt type')
        .lean()) as ScanDoc[])
    : [];
  const pendingScan = business ? await Scan.exists({ businessId: business._id, status: { $in: ['queued', 'running'] } }) : null;

  const latest = scans[scans.length - 1] ?? null;
  const first = scans[0] ?? null;
  const change = latest && first && scans.length > 1 ? (latest.score ?? 0) - (first.score ?? 0) : null;

  const engineMap = new Map<string, { mentions: number; total: number }>();
  for (const r of latest?.results ?? []) {
    if (r.error) continue;
    const e = engineMap.get(r.engine) ?? { mentions: 0, total: 0 };
    e.total++;
    if (r.targetMentioned) e.mentions++;
    engineMap.set(r.engine, e);
  }
  const engines = [...engineMap.entries()].map(([engine, v]) => ({ engine, label: (ENGINE_LABELS as Record<string, string>)[engine] ?? engine, ...v }));
  const competitors = (latest?.competitors ?? []).slice(0, 10);

  const plan = PLANS[client.plan];
  const status = STATUS_BADGE[client.status];
  const onboarded = !!client.onboardingCompletedAt;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const video = safeUrl(client.walkthroughVideoUrl);

  const initial: OnboardingInitial = plain({
    businessName: client.onboarding?.businessName || (business && business.name !== 'Pending onboarding' ? business.name : '') || '',
    contactName: client.contactName ?? '',
    niche: business?.niche ?? '',
    locations: (client.locations?.length ? client.locations : business?.city ? [{ city: business.city, address: business.address }] : []).map((l) => ({
      city: l.city ?? '',
      address: l.address ?? '',
    })),
    services: client.services ?? [],
    websiteUrl: client.onboarding?.websiteUrl || business?.website || '',
    cmsType: client.onboarding?.cmsType ?? '',
    googleProfileAccess: !!client.onboarding?.googleProfileAccess,
    customerQuestions: client.onboarding?.customerQuestions ?? [],
    knownCompetitors: client.onboarding?.knownCompetitors ?? [],
    approvalContact: client.onboarding?.approvalContact ?? '',
    notes: client.onboarding?.notes ?? '',
  });
  const maxLocations = client.plan === 'growth' ? 3 : 1;
  const calUrl = safeUrl(env('CAL_BOOKING_URL'));

  return (
    <div className="container-site space-y-8 py-8 sm:py-12">
      {/* Heading */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="eyebrow">Client portal</p>
          <h1 className="mt-2 break-words text-3xl sm:text-4xl">{onboarded && business ? business.name : 'Welcome to VELOX'}</h1>
          {onboarded && business ? (
            <p className="mt-2 text-sm text-bone-muted">
              {[business.niche, business.city].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="badge-gold">{plan.name}</span>
          <span className={status.cls}>{status.label}</span>
        </div>
      </div>

      {client.status === 'paused' ? (
        <div role="alert" className="border border-warn bg-ink-800 p-5">
          <p className="font-bold text-warn">Your account is paused</p>
          <p className="mt-1 text-sm text-bone-muted">
            Your last payment did not go through, so work and weekly tracking are on hold. Update your payment details under Manage billing and everything resumes automatically.
          </p>
        </div>
      ) : null}
      {client.status === 'cancelled' ? (
        <div role="alert" className="border border-bad bg-ink-800 p-5">
          <p className="font-bold text-bad">Your subscription is cancelled</p>
          <p className="mt-1 text-sm text-bone-muted">
            Weekly tracking and new work have stopped{client.cancelledAt ? ` (since ${fmtDate(client.cancelledAt)})` : ''}. Your past reports stay available here. Contact us if you would like to restart.
          </p>
        </div>
      ) : null}

      {/* Onboarding */}
      {!onboarded ? (
        <section className="card-gold p-6 sm:p-8" aria-labelledby="onboarding-title">
          <p className="eyebrow">Step 1 · about 5 minutes</p>
          <h2 id="onboarding-title" className="mt-2 text-2xl sm:text-3xl">Tell us about your business</h2>
          <p className="mb-8 mt-3 max-w-2xl text-sm text-bone-muted">
            We need this before we can start. As soon as you submit, your baseline scan begins: up to 30 buyer questions across 5 AI tools.
          </p>
          <OnboardingForm initial={initial} maxLocations={maxLocations} adminEmail={adminEmail()} />
        </section>
      ) : null}

      {/* Score */}
      {onboarded ? (
        <section className="grid gap-6 lg:grid-cols-3" aria-label="AI visibility score">
          <div className="card flex flex-col justify-between">
            <div>
              <p className="eyebrow">AI visibility score</p>
              {latest ? (
                <>
                  <p className="mt-4 text-7xl font-extrabold leading-none text-gold">
                    {latest.score ?? 0}
                    <span className="text-2xl text-bone-dim"> / 100</span>
                  </p>
                  <p className="mt-4 text-sm text-bone-muted">
                    Mentioned in <strong className="text-bone">{latest.mentions ?? 0}</strong> of <strong className="text-bone">{latest.total ?? 0}</strong> AI answers.
                  </p>
                  {change !== null ? (
                    <p className={`mt-2 text-sm font-bold ${change > 0 ? 'text-ok' : change < 0 ? 'text-bad' : 'text-bone-muted'}`}>
                      {change > 0 ? `Up ${change} points` : change < 0 ? `Down ${Math.abs(change)} points` : 'No change'} since your first scan
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="mt-4 text-sm text-bone-muted">
                  {pendingScan ? 'Your baseline scan is running. This usually takes a few minutes. Refresh this page shortly.' : 'Your first scan has not run yet. It will appear here once it is complete.'}
                </p>
              )}
            </div>
            {latest ? <p className="mt-6 text-xs text-bone-dim">Last scanned {fmtDate(latest.createdAt)}{pendingScan ? ' · new scan in progress' : ''}</p> : null}
          </div>
          <div className="card lg:col-span-2">
            <p className="eyebrow">Score over time</p>
            {scans.length >= 2 ? (
              <div className="mt-4">
                <ScoreChart points={scans.map((s) => ({ date: new Date(s.createdAt).toISOString(), score: s.score ?? 0 }))} />
              </div>
            ) : (
              <p className="mt-4 text-sm text-bone-muted">
                Your trend line appears after the second scan. We re-scan every Monday.
              </p>
            )}
          </div>
        </section>
      ) : null}

      {/* Engines + competitors */}
      {latest ? (
        <section className="grid gap-6 lg:grid-cols-2">
          <div className="card">
            <p className="eyebrow">By AI tool</p>
            <h2 className="mt-2 text-xl">Where you are mentioned</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>AI tool</th>
                    <th className="text-right">Mentioned</th>
                    <th className="w-2/5">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {engines.map((e) => (
                    <tr key={e.engine}>
                      <td className="font-bold">{e.label}</td>
                      <td className="whitespace-nowrap text-right">
                        {e.mentions} of {e.total}
                      </td>
                      <td>
                        <div className="h-2 w-full bg-ink-600" aria-hidden="true">
                          <div className="h-2 bg-gold" style={{ width: `${e.total ? Math.round((100 * e.mentions) / e.total) : 0}%` }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!engines.length ? (
                    <tr>
                      <td colSpan={3} className="text-bone-muted">No per-tool results yet.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <p className="eyebrow">Competitors</p>
            <h2 className="mt-2 text-xl">Who AI recommends instead</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Business</th>
                    <th className="text-right">Mentions</th>
                  </tr>
                </thead>
                <tbody>
                  {competitors.map((c, i) => (
                    <tr key={`${c.name}-${i}`}>
                      <td className="break-words">{c.name}</td>
                      <td className="text-right">{c.mentions}</td>
                    </tr>
                  ))}
                  {!competitors.length ? (
                    <tr>
                      <td colSpan={2} className="text-bone-muted">No competitors were named in the latest scan.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-bone-dim">Out of {latest.total ?? 0} AI answers in your latest scan.</p>
          </div>
        </section>
      ) : null}

      {/* Tasks */}
      <section className="card" aria-labelledby="tasks-title">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow">Our work for you</p>
            <h2 id="tasks-title" className="mt-2 text-xl">Task checklist</h2>
          </div>
          {tasks.length ? (
            <p className="text-sm text-bone-muted">
              <strong className="text-bone">{doneCount}</strong> of {tasks.length} done
            </p>
          ) : null}
        </div>
        {!tasks.length ? <p className="mt-4 text-sm text-bone-muted">Your task list is being prepared.</p> : null}
        <div className="mt-6 space-y-8">
          {CATEGORY_ORDER.filter((cat) => tasks.some((t) => t.category === cat)).map((cat) => (
            <div key={cat}>
              <h3 className="border-b border-ink-500 pb-2 text-xs font-bold uppercase tracking-wider text-bone-muted">{CATEGORY_LABELS[cat]}</h3>
              <ul>
                {tasks
                  .filter((t) => t.category === cat)
                  .map((t) => {
                    const badge = TASK_BADGE[t.status];
                    const proof = t.status === 'done' ? safeUrl(t.proofUrl) : null;
                    return (
                      <li key={String(t._id)} className="flex flex-col gap-2 border-b border-ink-600 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                        <div className="min-w-0 flex-1">
                          <p className={`font-bold ${t.status === 'done' ? 'text-bone-muted' : 'text-bone'}`}>{t.title}</p>
                          {t.description ? <p className="mt-1 text-sm text-bone-muted">{t.description}</p> : null}
                          {t.kit?.length ? <TaskKit taskId={String(t._id)} kit={t.kit.map((k) => ({ label: k.label, where: k.where, content: k.content, kind: k.kind }))} done={t.status === 'done'} /> : null}
                          {proof ? (
                            <a href={proof} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-block text-sm text-gold underline underline-offset-4 hover:text-gold-light">
                              View proof
                            </a>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                          <span className={badge.cls}>{badge.label}</span>
                          <span className="whitespace-nowrap text-xs text-bone-dim">
                            {t.status === 'done' && t.completedAt ? `Completed ${fmtDate(t.completedAt)}` : t.dueDate ? `Due ${fmtDate(t.dueDate)}` : ''}
                          </span>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* Reports + plan */}
      <section className="grid gap-6 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <p className="eyebrow">Reports</p>
          <h2 className="mt-2 text-xl">Your reports</h2>
          {video ? (
            <p className="mt-4 border border-gold p-4 text-sm">
              Your walkthrough video is ready.{' '}
              <a href={video} target="_blank" rel="noopener noreferrer" className="font-bold text-gold underline underline-offset-4 hover:text-gold-light">
                Watch the walkthrough
              </a>
            </p>
          ) : null}
          {reports.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Report</th>
                    <th>Date</th>
                    <th className="text-right">Score</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={String(r._id)}>
                      <td className="font-bold">{r.title || REPORT_LABELS[r.kind] || 'Report'}</td>
                      <td className="whitespace-nowrap text-bone-muted">{fmtDate(r.periodEnd ?? r.createdAt)}</td>
                      <td className="whitespace-nowrap text-right">
                        {typeof r.scoreEnd === 'number' ? (typeof r.scoreStart === 'number' && r.kind === 'monthly' ? `${r.scoreStart} → ${r.scoreEnd}` : r.scoreEnd) : ''}
                      </td>
                      <td className="text-right">
                        <a href={`/api/reports/${String(r._id)}/pdf`} target="_blank" rel="noopener" className="btn-outline btn-sm">
                          Download PDF
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-sm text-bone-muted">
              {client.plan === 'audit' ? 'Your audit report will appear here once your scan has been reviewed.' : 'Your first report arrives one month after your start date.'}
            </p>
          )}
        </div>

        <div className="card flex flex-col">
          <p className="eyebrow">Your plan</p>
          <h2 className="mt-2 text-xl">{plan.name}</h2>
          <p className="mt-1 text-2xl font-extrabold text-gold">{formatPrice(plan)}</p>
          <p className="mt-3 text-sm text-bone-muted">
            Status: <span className={status.cls}>{status.label}</span>
          </p>
          <p className="mt-2 text-xs text-bone-dim">Client since {fmtDate(client.startedAt)}</p>
          <div className="mt-6 space-y-3">
            {client.creemCustomerId ? <BillingButton /> : null}
            {calUrl ? (
              <a href={calUrl} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm">
                Book a call
              </a>
            ) : null}
          </div>
          {plan.interval === 'month' ? <p className="mt-auto pt-6 text-xs text-bone-dim">No long contracts. Cancel anytime from Manage billing.</p> : null}
        </div>
      </section>

      {/* Details (after onboarding) */}
      {onboarded ? (
        <section className="card">
          <details>
            <summary className="cursor-pointer text-sm font-bold uppercase tracking-wider text-bone-muted hover:text-gold">Your details</summary>
            <dl className="mt-6 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="label">Business</dt>
                <dd>{client.onboarding?.businessName || business?.name}</dd>
              </div>
              <div>
                <dt className="label">Website</dt>
                <dd className="break-all">{client.onboarding?.websiteUrl || '—'}{client.onboarding?.cmsType ? ` (${client.onboarding.cmsType})` : ''}</dd>
              </div>
              <div>
                <dt className="label">Locations</dt>
                <dd>{client.locations?.map((l) => [l.city, l.address].filter(Boolean).join(', ')).join(' · ') || '—'}</dd>
              </div>
              <div>
                <dt className="label">Services</dt>
                <dd>{client.services?.join(', ') || '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="label">Questions we track for you</dt>
                <dd>
                  {client.targetQueries?.length ? (
                    <ul className="list-disc space-y-1 pl-5 text-bone-muted">
                      {client.targetQueries.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div>
                <dt className="label">Google Business Profile access</dt>
                <dd>{client.onboarding?.googleProfileAccess ? 'Manager invite sent' : `Not yet. Add ${adminEmail() || 'our team email'} as a Manager.`}</dd>
              </div>
              <div>
                <dt className="label">Approvals contact</dt>
                <dd>{client.onboarding?.approvalContact || '—'}</dd>
              </div>
            </dl>
            <details className="mt-8 border-t border-ink-600 pt-6">
              <summary className="cursor-pointer text-sm text-gold underline underline-offset-4">Update these details</summary>
              <div className="mt-6">
                <OnboardingForm initial={initial} maxLocations={maxLocations} adminEmail={adminEmail()} submitLabel="Save changes" />
              </div>
            </details>
          </details>
        </section>
      ) : null}
    </div>
  );
}
