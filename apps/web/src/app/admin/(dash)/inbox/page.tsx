import { connectDb } from '@velox/core/db';
import { Agency, EmailAccount, InboundReply, OutboundEmail, Prospect, REPLY_CLASSES } from '@velox/core/models';
import Link from 'next/link';
import { badgeClass, fmtDate, label } from '@/components/admin/format';
import { Empty, PageHeader, Pager } from '@/components/admin/parts';
import { ActionButton, ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Inbox' };
const PER_PAGE = 30;
const isId = (s?: string) => !!s && /^[a-f0-9]{24}$/.test(s);

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await adminOrRedirect();
  await connectDb();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const cls = (REPLY_CLASSES as readonly string[]).includes(sp.classification ?? '') ? sp.classification! : '';
  const handled = sp.handled === 'yes' || sp.handled === 'no' ? sp.handled : '';

  const filter: Record<string, unknown> = cls ? { classification: cls } : { classification: { $ne: 'bounce' } };
  if (handled) filter.handled = handled === 'yes';

  const rows = await InboundReply.find(filter).sort({ receivedAt: -1 }).skip((page - 1) * PER_PAGE).limit(PER_PAGE + 1).lean();
  const hasMore = rows.length > PER_PAGE;
  let replies = rows.slice(0, PER_PAGE);
  if (isId(sp.reply) && !replies.some((r) => String(r._id) === sp.reply)) {
    const linked = await InboundReply.findById(sp.reply).lean();
    if (linked) replies = [linked, ...replies];
  }

  const prospectIds = replies.map((r) => r.prospectId).filter(Boolean);
  const [prospects, accounts, outbound] = await Promise.all([
    Prospect.find({ _id: { $in: prospectIds } }).lean(),
    EmailAccount.find({}).select('address').lean(),
    OutboundEmail.find({ prospectId: { $in: prospectIds }, status: { $in: ['sent', 'bounced'] } }).sort({ sentAt: 1 }).lean(),
  ]);
  const agencies = await Agency.find({ _id: { $in: prospects.map((p) => p.agencyId) } }).select('name city').lean();
  const prospectById = new Map(prospects.map((p) => [String(p._id), p]));
  const agencyById = new Map(agencies.map((a) => [String(a._id), a]));
  const accountById = new Map(accounts.map((a) => [String(a._id), a.address]));

  const chip = (href: string, text: string, active: boolean) => (
    <Link key={href + text} href={href} className={active ? 'badge-gold' : 'badge hover:border-gold hover:text-gold'}>
      {text}
    </Link>
  );
  const q = (c: string, h: string) => {
    const p = new URLSearchParams();
    if (c) p.set('classification', c);
    if (h) p.set('handled', h);
    const s = p.toString();
    return s ? `/admin/inbox?${s}` : '/admin/inbox';
  };

  return (
    <>
      <PageHeader title="Inbox" sub="Replies across all sending accounts. You write every reply yourself: the system never answers for you." />
      <div className="mb-3 flex flex-wrap gap-2">
        {chip(q('', handled), 'All replies', !cls)}
        {REPLY_CLASSES.map((c) => chip(q(c, handled), label(c), cls === c))}
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        {chip(q(cls, ''), 'Any state', !handled)}
        {chip(q(cls, 'no'), 'Needs action', handled === 'no')}
        {chip(q(cls, 'yes'), 'Handled', handled === 'yes')}
      </div>

      {replies.length === 0 && <Empty>No replies match these filters.</Empty>}
      <div className="space-y-3">
        {replies.map((r) => {
          const id = String(r._id);
          const prospect = r.prospectId ? prospectById.get(String(r.prospectId)) : undefined;
          const agency = prospect ? agencyById.get(String(prospect.agencyId)) : undefined;
          const thread = outbound.filter((o) => String(o.prospectId) === String(r.prospectId));
          const hot = !r.handled && (r.classification === 'interested' || r.classification === 'question');
          return (
            <details key={id} open={sp.reply === id} className={`card ${sp.reply === id || hot ? 'border-gold' : ''}`} id={`reply-${id}`}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className={badgeClass(r.classification)}>{label(r.classification)}</span>
                {!r.handled && <span className="badge-gold">needs action</span>}
                <span className="font-bold">{agency?.name ?? r.fromAddress}</span>
                <span className="text-bone-muted">{r.aiSummary}</span>
                <span className="ml-auto whitespace-nowrap text-xs text-bone-dim">{fmtDate(r.receivedAt)}</span>
              </summary>
              <div className="mt-4 space-y-4">
                <p className="text-xs text-bone-dim">
                  From {r.fromAddress} to {accountById.get(String(r.emailAccountId)) ?? 'unknown account'}
                  {agency?.city ? ` · ${agency.city}` : ''}
                  {prospect && (
                    <>
                      {' · '}
                      <Link href={`/admin/prospects/${prospect.agencyId}`} className="text-gold hover:underline">
                        Agency page ({label(prospect.status)})
                      </Link>
                    </>
                  )}
                </p>
                <div>
                  <p className="label">{r.subject || '(no subject)'}</p>
                  <pre className="whitespace-pre-wrap border-l-2 border-gold bg-ink-900 p-4 font-sans text-sm">{r.bodyText}</pre>
                </div>
                {thread.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-bone-muted">Our emails in this thread ({thread.length})</summary>
                    <div className="mt-2 space-y-2">
                      {thread.map((o) => (
                        <div key={String(o._id)} className="border border-ink-600 bg-ink-900 p-3">
                          <p className="text-xs text-bone-dim">
                            {o.step === 0 ? 'First email' : `Follow-up ${o.step}`} · {fmtDate(o.sentAt)} · {o.subject}
                          </p>
                          <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-bone-muted">{o.bodyText}</pre>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {(r.responses ?? []).map((resp, i) => (
                  <div key={i} className="border border-ink-600 bg-ink-900 p-3">
                    <p className="text-xs text-ok">
                      You replied · {fmtDate(resp.sentAt)}
                      {resp.withEstimate ? ' · with the one-page estimate' : ''}
                    </p>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-sm">{resp.bodyText}</pre>
                  </div>
                ))}
                {r.classification !== 'bounce' && r.fromAddress && (
                  <div>
                    {prospect && (
                      <p className="mb-2 text-xs text-bone-dim">
                        One-page estimate:{' '}
                        {prospect.estimatePdfAt ? (
                          <a href={`/api/admin/outreach/${prospect.agencyId}/estimate`} target="_blank" rel="noreferrer" className="text-gold underline">
                            read it before you attach it
                          </a>
                        ) : (
                          <>
                            not made yet. Make it on the{' '}
                            <Link href={`/admin/prospects/${prospect.agencyId}`} className="text-gold underline">
                              agency page
                            </Link>
                            .
                          </>
                        )}
                      </p>
                    )}
                    <ApiForm
                      url={`/api/admin/inbox/${id}/reply`}
                      fields={[
                        { name: 'text', label: 'Your reply (sent from the same account, in the same thread)', type: 'textarea', required: true },
                        ...(prospect?.estimatePdfAt ? [{ name: 'attachEstimate', label: 'Attach the one-page estimate (PDF)', type: 'checkbox' as const }] : []),
                      ]}
                      submitLabel="Send reply"
                      success="Reply sent"
                      reset
                    />
                  </div>
                )}
                <ActionButton url={`/api/admin/inbox/${id}`} method="PATCH" body={{ handled: !r.handled }} label={r.handled ? 'Mark as needs action' : 'Mark handled'} />
              </div>
            </details>
          );
        })}
      </div>
      <Pager base="/admin/inbox" params={{ classification: cls, handled }} page={page} hasMore={hasMore} />
    </>
  );
}
