import { ENGINE_LABELS } from '@velox/core/config';
import { connectDb } from '@velox/core/db';
import { Business, Campaign, InboundReply, OutboundEmail, Prospect, Scan, Suppression } from '@velox/core/models';
import { reportUrl } from '@velox/core/public';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { badgeClass, fmtDate, label, scoreClass } from '@/components/admin/format';
import { PageHeader, Section, Stat, TableWrap } from '@/components/admin/parts';
import { ActionButton, ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Prospect' };

export default async function ProspectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await adminOrRedirect();
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/.test(id)) notFound();
  await connectDb();
  const prospect = await Prospect.findById(id).lean();
  if (!prospect) notFound();
  const [business, campaign, scan, emails, replies] = await Promise.all([
    Business.findById(prospect.businessId).lean(),
    Campaign.findById(prospect.campaignId).lean(),
    prospect.scanId ? Scan.findById(prospect.scanId).lean() : null,
    OutboundEmail.find({ prospectId: prospect._id }).sort({ scheduledFor: 1 }).lean(),
    InboundReply.find({ prospectId: prospect._id }).sort({ receivedAt: 1 }).lean(),
  ]);
  const suppressed = prospect.email ? !!(await Suppression.exists({ email: prospect.email })) : false;
  const api = `/api/admin/prospects/${id}`;
  const engineLabel = (e: string) => (ENGINE_LABELS as Record<string, string>)[e] ?? e;

  return (
    <>
      <PageHeader title={business?.name ?? 'Prospect'} sub={`${campaign?.name ?? 'No campaign'} · ${business?.address || business?.city || ''}`}>
        {scan?.status === 'done' && (
          <a href={reportUrl(String(scan._id))} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm">
            Report page (share link)
          </a>
        )}
        <Link href="/admin/prospects" className="btn-outline btn-sm">
          Back to prospects
        </Link>
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Status" value={<span className={badgeClass(prospect.status)}>{label(prospect.status)}</span>} sub={prospect.skipReason} />
        <Stat
          label="AI visibility score"
          value={<span className={scoreClass(prospect.score)}>{typeof prospect.score === 'number' ? prospect.score : '—'}</span>}
          sub={typeof prospect.total === 'number' ? `${prospect.mentions ?? 0} of ${prospect.total} answers` : 'Not scanned yet'}
        />
        <Stat label="Google rating" value={business?.rating ?? '—'} sub={business?.reviewCount ? `${business.reviewCount} reviews` : undefined} />
        <Stat label="Follow-ups sent" value={prospect.followUpCount ?? 0} sub={`Last contact ${fmtDate(prospect.lastContactAt)}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Contact">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-bone-muted">Website</dt>
              <dd className="truncate">
                {business?.website ? (
                  <a className="text-gold hover:underline" href={business.website} target="_blank" rel="noopener noreferrer">
                    {business.domain || business.website}
                  </a>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-bone-muted">Phone</dt>
              <dd>{business?.phone || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-bone-muted">Sending to</dt>
              <dd>
                {prospect.email || '—'} {suppressed && <span className="badge-bad ml-1">suppressed</span>}
              </dd>
            </div>
          </dl>
          <p className="label mt-4">Emails found on their website</p>
          {(business?.emails ?? []).length === 0 ? (
            <p className="text-sm text-bone-dim">None found.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {business!.emails.map((e) => (
                <li key={e.address} className="flex flex-wrap items-center gap-2">
                  {e.address} <span className="badge">{e.source}</span>
                  <span className={e.verifiedMx ? 'badge-ok' : 'badge-bad'}>{e.verifiedMx ? 'MX ok' : 'no MX'}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 border-t border-ink-600 pt-4">
            <ApiForm
              url={api}
              method="PATCH"
              extra={{ action: 'email' }}
              fields={[
                {
                  name: 'email',
                  label: 'Set email manually',
                  type: 'email',
                  required: true,
                  wide: true,
                  defaultValue: prospect.email,
                  help: 'Only use a business contact address published on their own website. Never guess an address.',
                },
              ]}
              submitLabel="Save email"
            />
          </div>
        </Section>

        <Section title="Actions">
          <div className="flex flex-wrap gap-3">
            <ActionButton
              url={api}
              method="PATCH"
              body={{ action: 'skip' }}
              label="Skip this prospect"
              confirm="Skip this prospect and cancel any scheduled emails?"
            />
            <ActionButton
              url={api}
              method="PATCH"
              body={{ action: 'suppress' }}
              label="Suppress (never email)"
              className="btn-danger btn-sm"
              confirm="Add this business's addresses to the suppression list permanently?"
            />
          </div>
          <p className="mt-3 text-xs text-bone-dim">
            Skip removes them from this sequence. Suppress adds every address for this business to the never-email list.
          </p>
          {(prospect.topCompetitors ?? []).length > 0 && (
            <>
              <p className="label mt-5">AI recommended instead</p>
              <p className="text-sm">{prospect.topCompetitors.join(' · ')}</p>
            </>
          )}
        </Section>
      </div>

      <Section
        title="Scan results"
        right={
          scan ? (
            <Link className="btn-outline btn-sm" href={`/admin/scans/${scan._id}`}>
              Full scan
            </Link>
          ) : undefined
        }
      >
        {!scan ? (
          <p className="text-sm text-bone-dim">Not scanned yet. Run Scan leads for this campaign.</p>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Engine</th>
                  <th>Mentioned</th>
                  <th>Who AI recommended</th>
                </tr>
              </thead>
              <tbody>
                {scan.results.map((r, i) => (
                  <tr key={i}>
                    <td className="min-w-[200px] text-bone-muted">{r.query}</td>
                    <td className="whitespace-nowrap">{engineLabel(r.engine)}</td>
                    <td>
                      {r.error ? (
                        <span className="badge-bad">error</span>
                      ) : r.targetMentioned ? (
                        <span className="badge-ok">yes{r.targetRank ? ` · #${r.targetRank}` : ''}</span>
                      ) : (
                        <span className="badge">no</span>
                      )}
                    </td>
                    <td className="text-xs text-bone-muted">{r.error ?? (r.recommended ?? []).map((x) => x.name).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title="Emails">
        {emails.length === 0 ? (
          <p className="text-sm text-bone-dim">No emails written yet.</p>
        ) : (
          <div className="space-y-3">
            {emails.map((e) => (
              <details key={String(e._id)} className="border border-ink-600 bg-ink-900 p-3">
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                  <span className={badgeClass(e.status)}>{e.status}</span>
                  <span className="font-semibold">{e.step === 0 ? 'First email' : `Follow-up ${e.step}`}</span>
                  <span className="text-bone-muted">{e.subject}</span>
                  <span className="ml-auto text-xs text-bone-dim">
                    {e.sentAt ? `sent ${fmtDate(e.sentAt)}` : `scheduled ${fmtDate(e.scheduledFor)}`}
                  </span>
                </summary>
                {e.error && <p className="mt-2 text-xs text-bad">{e.error}</p>}
                <pre className="mt-3 whitespace-pre-wrap font-sans text-sm text-bone-muted">{e.bodyText}</pre>
              </details>
            ))}
          </div>
        )}
        {replies.length > 0 && (
          <>
            <p className="label mt-5">Replies</p>
            <ul className="space-y-2 text-sm">
              {replies.map((r) => (
                <li key={String(r._id)} className="flex flex-wrap items-center gap-2">
                  <span className={badgeClass(r.classification)}>{label(r.classification)}</span>
                  <Link href={`/admin/inbox?reply=${r._id}`} className="text-gold hover:underline">
                    {r.aiSummary || r.subject || 'Open reply'}
                  </Link>
                  <span className="text-xs text-bone-dim">{fmtDate(r.receivedAt)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
    </>
  );
}
