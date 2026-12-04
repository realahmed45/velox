import { PLANS } from '@velox/core/config/pricing';
import { connectDb } from '@velox/core/db';
import { Business, Client, Report, Scan, Task } from '@velox/core/models';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { badgeClass, fmtDate, scoreClass, usd } from '@/components/admin/format';
import { PageHeader, Section, Stat, TableWrap } from '@/components/admin/parts';
import { ScoreChart } from '@/components/admin/ScoreChart';
import { TaskCard, type TaskView } from '@/components/admin/TaskCard';
import { ActionButton, ApiForm, AutoRefresh, InlineSelect } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Client' };

const COLUMNS = [
  { key: 'todo', title: 'To do' },
  { key: 'in_progress', title: 'In progress' },
  { key: 'done', title: 'Done' },
  { key: 'blocked', title: 'Blocked' },
];
const CLIENT_STATUSES = ['onboarding', 'active', 'paused', 'cancelled'].map((s) => ({ value: s, label: s }));

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await adminOrRedirect();
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/.test(id)) notFound();
  await connectDb();
  const client = await Client.findById(id).lean();
  if (!client) notFound();
  const business = client.businessId ? await Business.findById(client.businessId).lean() : null;
  const [tasks, scans, reports] = await Promise.all([
    Task.find({ clientId: client._id }).sort({ order: 1 }).lean(),
    business
      ? Scan.find({ businessId: business._id })
          .select('type status score mentions total costUsd createdAt')
          .sort({ createdAt: -1 })
          .limit(40)
          .lean()
      : [],
    Report.find({ clientId: client._id }).sort({ createdAt: -1 }).limit(40).lean(),
  ]);

  const taskViews: TaskView[] = tasks.map((t) => ({
    id: String(t._id),
    title: t.title,
    description: t.description ?? '',
    howTo: t.howTo ?? '',
    category: t.category,
    status: t.status,
    recurring: !!t.recurring,
    dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : null,
    completedAt: t.completedAt ? new Date(t.completedAt).toISOString() : null,
    proofUrl: t.proofUrl ?? '',
    notes: t.notes ?? '',
    kit: (t.kit ?? []).map((k) => ({ label: k.label, where: k.where, content: k.content })),
    clientDone: !!t.clientDoneAt,
  }));
  const done = scans.filter((s) => s.status === 'done' && s.type !== 'outreach');
  const points = [...done].reverse().map((s) => ({ date: new Date(s.createdAt).toISOString(), score: s.score ?? 0 }));
  const scanning = scans.some((s) => s.status === 'queued' || s.status === 'running');
  const api = `/api/admin/clients/${id}`;
  const ob = client.onboarding;
  const plan = PLANS[client.plan];
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex justify-between gap-4 border-b border-ink-600 py-2 text-sm last:border-b-0">
      <dt className="shrink-0 text-bone-muted">{k}</dt>
      <dd className="text-right">{v || '—'}</dd>
    </div>
  );

  return (
    <>
      <AutoRefresh active={scanning} ms={4000} />
      <PageHeader title={business?.name || ob?.businessName || client.contactName || client.email} sub={`${client.email} · ${plan?.name ?? client.plan}`}>
        <Link href="/admin/clients" className="btn-outline btn-sm">
          Back to clients
        </Link>
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Status"
          value={<InlineSelect url={api} name="status" value={client.status} options={CLIENT_STATUSES} />}
          sub={client.onboardingCompletedAt ? `Onboarded ${fmtDate(client.onboardingCompletedAt, false)}` : 'Onboarding form not submitted'}
        />
        <Stat
          label="Current score"
          value={<span className={scoreClass(business?.latestScore)}>{typeof business?.latestScore === 'number' ? business.latestScore : '—'}</span>}
          sub={done[0] ? `${done[0].mentions}/${done[0].total} answers · ${fmtDate(done[0].createdAt, false)}` : 'No scan yet'}
        />
        <Stat label="Tasks done" value={`${tasks.filter((t) => t.status === 'done').length}/${tasks.length}`} />
        <Stat label="Started" value={fmtDate(client.startedAt, false)} sub={client.cancelledAt ? `Cancelled ${fmtDate(client.cancelledAt, false)}` : undefined} />
      </div>

      <Section title="Tasks board">
        {tasks.length === 0 ? (
          <p className="text-sm text-bone-dim">No tasks for this client.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((col) => {
              const items = taskViews.filter((t) => t.status === col.key);
              return (
                <div key={col.key}>
                  <p className="mb-2 flex items-center justify-between border-b border-ink-500 pb-2 text-xs font-bold uppercase tracking-wider text-bone-muted">
                    {col.title} <span className="text-bone-dim">{items.length}</span>
                  </p>
                  <div className="space-y-2">
                    {items.map((t) => (
                      <TaskCard key={`${t.id}-${t.status}-${t.proofUrl}-${t.notes.length}`} task={t} />
                    ))}
                    {items.length === 0 && <p className="py-3 text-center text-xs text-bone-dim">Empty</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Score trend"
          right={
            <div className="flex flex-wrap gap-2">
              <ActionButton url={`${api}/actions`} body={{ action: 'scan', scanType: 'weekly' }} label="Run scan now" doneLabel="Scan queued" />
              <ActionButton url={`${api}/actions`} body={{ action: 'scan', scanType: 'audit' }} label="Run audit scan" doneLabel="Scan queued" />
            </div>
          }
        >
          <ScoreChart points={points} />
          {scans.length > 0 && (
            <TableWrap>
              <table className="table mt-4">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {scans.slice(0, 12).map((s) => (
                    <tr key={String(s._id)}>
                      <td className="whitespace-nowrap">
                        <Link href={`/admin/scans/${s._id}`} className="text-gold hover:underline">
                          {fmtDate(s.createdAt)}
                        </Link>
                      </td>
                      <td>{s.type}</td>
                      <td>
                        <span className={badgeClass(s.status)}>{s.status}</span>
                      </td>
                      <td className={`font-bold ${scoreClass(s.status === 'done' ? s.score : null)}`}>
                        {s.status === 'done' ? `${s.score} (${s.mentions}/${s.total})` : '—'}
                      </td>
                      <td className="text-bone-dim">{usd(s.costUsd, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Section>

        <Section
          title="Reports"
          right={
            <div className="flex flex-wrap gap-2">
              <ActionButton url={`${api}/actions`} body={{ action: 'kit' }} label="Write the client’s kit again" doneLabel="Kit queued" confirm="This rewrites every ready-made item and emails the client. Continue?" />
              <ActionButton url={`${api}/actions`} body={{ action: 'monthly' }} label="Generate monthly report now" doneLabel="Report queued" />
              <ActionButton url={`${api}/actions`} body={{ action: 'audit' }} label="Generate audit report" doneLabel="Report queued" />
            </div>
          }
        >
          <p className="mb-3 text-xs text-bone-dim">Reports are built by the worker and emailed to the client. Refresh in a minute to see a new one.</p>
          {reports.length === 0 ? (
            <p className="text-sm text-bone-dim">No reports yet.</p>
          ) : (
            <TableWrap>
              <table className="table">
                <thead>
                  <tr>
                    <th>Report</th>
                    <th>Period</th>
                    <th>Score</th>
                    <th>Sent</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={String(r._id)}>
                      <td>
                        <a href={`/api/reports/${r._id}/pdf`} target="_blank" rel="noopener noreferrer" className="font-semibold text-gold hover:underline">
                          {r.title || `${r.kind} report`}
                        </a>
                        <span className="block text-xs text-bone-dim">{r.kind}</span>
                      </td>
                      <td className="whitespace-nowrap text-xs text-bone-muted">
                        {r.periodStart ? `${fmtDate(r.periodStart, false)} to ${fmtDate(r.periodEnd, false)}` : fmtDate(r.createdAt, false)}
                      </td>
                      <td>{typeof r.scoreEnd === 'number' ? `${r.scoreStart ?? '—'} → ${r.scoreEnd}` : '—'}</td>
                      <td className="whitespace-nowrap text-xs">{r.sentAt ? <span className="text-ok">{fmtDate(r.sentAt)}</span> : <span className="text-bone-dim">not emailed</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </Section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Onboarding answers">
          {!client.onboardingCompletedAt && <p className="mb-3 text-sm text-warn">The client has not submitted the onboarding form yet.</p>}
          <dl>
            {row('Business name', ob?.businessName || business?.name)}
            {row('Niche', business?.niche)}
            {row(
              'Website',
              ob?.websiteUrl ? (
                <a href={ob.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-gold hover:underline">
                  {ob.websiteUrl}
                </a>
              ) : null,
            )}
            {row('CMS', ob?.cmsType)}
            {row('Google Business Profile access', ob?.googleProfileAccess ? 'Manager access granted' : 'Not yet')}
            {row('Locations', (client.locations ?? []).map((l) => [l.city, l.address].filter(Boolean).join(', ')).join(' | '))}
            {row('Services', (client.services ?? []).join(', '))}
            {row('Approval contact', ob?.approvalContact)}
            {row('Known competitors', (ob?.knownCompetitors ?? []).join(', '))}
          </dl>
          {(ob?.customerQuestions ?? []).length > 0 && (
            <>
              <p className="label mt-4">Questions customers ask</p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-bone-muted">
                {ob!.customerQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ol>
            </>
          )}
          {ob?.notes && (
            <>
              <p className="label mt-4">Client notes</p>
              <p className="whitespace-pre-wrap text-sm text-bone-muted">{ob.notes}</p>
            </>
          )}
        </Section>

        <Section title="Internal notes">
          <ApiForm
            url={api}
            method="PATCH"
            fields={[
              { name: 'contactName', label: 'Contact name', defaultValue: client.contactName, wide: true },
              {
                name: 'walkthroughVideoUrl',
                label: 'Walkthrough video link (shown in the client portal)',
                type: 'url',
                defaultValue: client.walkthroughVideoUrl,
                wide: true,
                placeholder: 'https://www.loom.com/share/…',
              },
              { name: 'adminNotes', label: 'Admin notes (never shown to the client)', type: 'textarea', defaultValue: client.adminNotes },
            ]}
          />
          <dl className="mt-5 border-t border-ink-600 pt-3">
            {row('Creem customer', client.creemCustomerId)}
            {row('Creem subscription', client.creemSubscriptionId)}
          </dl>
        </Section>
      </div>
    </>
  );
}
