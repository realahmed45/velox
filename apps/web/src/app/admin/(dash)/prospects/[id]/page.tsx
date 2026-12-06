import { SEAT_RULES, TARGET, VELOX_PRICING } from '@velox/core/config';
import { connectDb } from '@velox/core/db';
import { Agency, Contact, CostEstimate, InboundReply, Job, OutboundEmail, Prospect, Tool, ToolDetection } from '@velox/core/models';
import { blockReason } from '@velox/core/outreach/sender';
import { complianceFooter } from '@velox/core/outreach/writer';
import { buildEstimate } from '@velox/core/research/estimate';
import { marketByCode } from '@velox/core/research/markets';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { badgeClass, fmtDate, label, money } from '@/components/admin/format';
import { Empty, PageHeader, Section, Stat, TableWrap } from '@/components/admin/parts';
import { DraftEditor } from '@/components/admin/DraftEditor';
import { ActionButton, ApiForm, AutoRefresh } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Agency' };

const EVIDENCE_LABEL: Record<string, string> = { dns_txt: 'DNS', spf: 'DNS (email)', mx: 'DNS (email)', dkim: 'DNS (email)', subdomain: 'Subdomain', script: 'Website', iframe: 'Website', link: 'Website link', careers: 'Careers page', assumed: 'Assumed' };

export default async function AgencyPage({ params }: { params: Promise<{ id: string }> }) {
  await adminOrRedirect();
  await connectDb();
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/.test(id)) notFound();
  const agency = await Agency.findById(id).lean();
  if (!agency) notFound();
  const [detections, estimate, contacts, job] = await Promise.all([
    ToolDetection.find({ agencyId: agency._id }).lean(),
    CostEstimate.findOne({ agencyId: agency._id }).lean(),
    Contact.find({ agencyId: agency._id }).sort({ generic: 1 }).lean(),
    Job.findOne({ type: 'research.agency', 'payload.agencyId': id, status: { $in: ['pending', 'running'] } }).lean(),
  ]);
  const prospect = await Prospect.findOne({ agencyId: agency._id }).lean();
  const [emails, replies, writing, pdfJob] = prospect
    ? await Promise.all([
        OutboundEmail.find({ prospectId: prospect._id }).sort({ createdAt: 1 }).lean(),
        InboundReply.find({ prospectId: prospect._id }).sort({ receivedAt: 1 }).lean(),
        Job.findOne({ type: 'writer.draft', 'payload.prospectId': String(prospect._id), status: { $in: ['pending', 'running'] } }).lean(),
        Job.findOne({ type: 'estimate.pdf', 'payload.prospectId': String(prospect._id), status: { $in: ['pending', 'running'] } }).lean(),
      ])
    : [[], [], null, null];
  const outreachApi = `/api/admin/outreach/${id}`;
  const beforeSend = !!prospect && ['qualified', 'draft', 'approved'].includes(prospect.status);
  const blocked = prospect && beforeSend ? await blockReason(prospect.email, prospect, 0) : null;
  let footer = '';
  try {
    footer = prospect ? complianceFooter(String(prospect._id)) : '';
  } catch (err) {
    footer = (err as Error).message;
  }
  const busy = !!job || agency.status === 'researching' || !!writing || !!pdfJob;
  // Size unknown: show what the bill would be at both ends of the target range, so it is clear whether finding
  // the headcount is worth a minute. This is not saved and is never used to qualify the agency.
  const whatIf =
    !estimate && agency.researchedAt
      ? await Tool.find({}).lean().then((tools) => [TARGET.idealMinStaff, TARGET.idealMaxStaff].map((staff) => ({ staff, e: buildEstimate(staff, detections.filter((d) => d.priced !== false), tools) })))
      : null;
  const api = `/api/admin/agencies/${id}`;
  const country = marketByCode(agency.country)?.name ?? agency.country;
  const order = { confirmed: 0, likely: 1, assumed: 2 } as Record<string, number>;
  detections.sort((a, b) => order[a.confidence] - order[b.confidence] || a.toolName.localeCompare(b.toolName));

  return (
    <>
      <AutoRefresh active={busy} />
      <PageHeader title={agency.name} sub={[agency.domain, [agency.city, country].filter(Boolean).join(', '), `source: ${agency.source}`].filter(Boolean).join(' · ')}>
        <div className="flex flex-wrap items-start gap-2">
          <Link href="/admin/prospects" className="btn-outline btn-sm">
            Back
          </Link>
          {agency.website && (
            <a href={agency.website} target="_blank" rel="noreferrer" className="btn-outline btn-sm">
              Open website
            </a>
          )}
          <ActionButton url={api} label={busy ? 'Researching…' : 'Research again'} />
        </div>
      </PageHeader>

      {busy && <div className="mb-6 border border-gold/40 p-4 text-sm text-gold">Research in progress: {job?.progress || 'waiting for the worker'}. This page updates by itself.</div>}
      {agency.status === 'failed' && <div className="mb-6 border border-bad p-4 text-sm text-bad">Research failed: {agency.researchError}</div>}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="border border-ink-600 bg-ink-800 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-bone-muted">Decision</p>
          <p className="mt-2">
            <span className={badgeClass(agency.status)}>{label(agency.status)}</span>
          </p>
          {agency.manualDecision && <p className="mt-1 text-xs text-bone-dim">set by hand</p>}
        </div>
        <Stat label="Staff (estimate)" value={agency.headcountEstimate ?? '—'} sub={agency.headcountConfidence ? `${agency.headcountConfidence} confidence` : 'not found'} />
        <Stat label="Software bill / month" value={estimate ? `${money(estimate.monthlyLowUsd)}–${money(estimate.monthlyHighUsd)}` : '—'} sub={estimate ? `middle estimate ${money(estimate.monthlyBaseUsd)}` : undefined} />
        <Stat label="Replaceable / month" value={estimate ? money(estimate.replaceableBaseUsd) : '—'} tone={estimate && estimate.replaceableBaseUsd >= TARGET.minReplaceableMonthlyUsd ? 'ok' : undefined} sub={`needs ${money(TARGET.minReplaceableMonthlyUsd)} to qualify`} />
        <Stat label="Their saving / month" value={estimate?.savingMonthlyUsd ? money(estimate.savingMonthlyUsd) : '—'} tone="gold" sub={estimate?.savingYearlyUsd ? `${money(estimate.savingYearlyUsd)} a year` : undefined} />
      </div>

      {agency.skipReason && (
        <div className="mb-6 border border-ink-500 p-4 text-sm">
          <span className="font-bold text-bone">{agency.status === 'qualified' ? 'Note: ' : agency.status === 'researched' ? 'Needs you: ' : 'Why it was skipped: '}</span>
          <span className="text-bone-muted">{agency.skipReason}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Team size and fit">
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-bone-muted">How we got the headcount</dt>
              <dd>{agency.headcountSource || 'Not found on the website.'}</dd>
            </div>
            {agency.sizeBand && (
              <div>
                <dt className="text-bone-muted">Size band entered by hand</dt>
                <dd>{agency.sizeBand}</dd>
              </div>
            )}
            <div>
              <dt className="text-bone-muted">Owned by a group?</dt>
              <dd>{agency.holdingGroup || 'No sign of it on the website.'}</dd>
            </div>
            <div>
              <dt className="text-bone-muted">In-house tools or IT team?</dt>
              <dd>{agency.internalToolsSignal ? `Possibly: “${agency.internalToolsSignal}”` : 'No sign of it.'}</dd>
            </div>
            <div>
              <dt className="text-bone-muted">Sells web or app development?</dt>
              <dd>{agency.sellsDevelopment ? 'Yes. They may say “we will do it ourselves”.' : 'No sign of it.'}</dd>
            </div>
          </dl>
          {(agency.flags ?? []).length > 0 && (
            <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-bone-muted">
              {agency.flags.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Correct it by hand">
          <ApiForm
            url={api}
            method="PATCH"
            submitLabel="Save and re-estimate"
            fields={[
              { name: 'headcount', label: 'Headcount', type: 'number', step: '1', nullable: true, defaultValue: agency.headcountEstimate, help: 'Your figure replaces the website reading. Leave empty to clear it.' },
              { name: 'sizeBand', label: 'Size band (e.g. 50 - 249)', defaultValue: agency.sizeBand, help: 'From Clutch or similar. Used only when no headcount is known.' },
            ]}
          />
          <div className="mt-5 flex flex-wrap gap-2 border-t border-ink-600 pt-4">
            <ActionButton url={api} method="PATCH" body={{ decision: 'qualified' }} label="Qualify anyway" />
            <ActionButton url={api} method="PATCH" body={{ decision: 'skipped' }} label="Skip" />
            {agency.manualDecision && <ActionButton url={api} method="PATCH" body={{ decision: 'auto' }} label="Back to automatic" />}
          </div>
          <p className="mt-2 text-xs text-bone-dim">Clients and addresses on the do-not-contact list can never be qualified.</p>
        </Section>
      </div>

      <Section title={`Software found (${detections.length})`}>
        {detections.length === 0 ? (
          <Empty>{agency.researchedAt ? 'No tool left a public trace. Many tools are used only inside the company and cannot be seen from outside.' : 'Not researched yet.'}</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>What it is</th>
                  <th>How sure</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {detections.map((d) => (
                  <tr key={d.toolKey}>
                    <td className="font-semibold">
                      {d.toolName}
                      {d.priced === false && <p className="text-xs font-normal text-bone-dim">no price in the price file</p>}
                    </td>
                    <td>{d.category}</td>
                    <td>
                      <span className={badgeClass(d.confidence)}>{d.confidence}</span>
                    </td>
                    <td className="text-xs text-bone-muted">
                      {d.evidence.map((e, i) => (
                        <p key={i} className="mb-1">
                          <span className="text-bone">{EVIDENCE_LABEL[e.type] ?? e.type}:</span> {e.detail}
                          {e.url && (
                            <>
                              {' '}
                              <a href={e.url} target="_blank" rel="noreferrer" className="text-gold underline">
                                page
                              </a>
                            </>
                          )}
                        </p>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <p className="mt-3 text-xs text-bone-dim">Confirmed = a signal only that product leaves. Likely = a weaker or shared signal (a link, a careers-page mention, or a record several products of one vendor share).</p>
      </Section>

      <Section title="Estimated software bill">
        {!estimate ? (
          <div className="text-sm">
            <p className="text-bone-muted">No estimate yet: it needs a headcount. Enter one above (or a size band) and the estimate is built at once.</p>
            {whatIf && (
              <>
                <p className="mt-4 font-bold text-bone">What it would be, if the agency is inside our target size:</p>
                <ul className="mt-2 space-y-1 text-bone-muted">
                  {whatIf.map((w) => (
                    <li key={w.staff}>
                      With {w.staff} staff: replaceable bill about <span className="text-bone">{money(w.e.replaceableBaseUsd)}</span> a month ({money(w.e.replaceableLowUsd)} with evidence, the rest assumed), saving about{' '}
                      {money(w.e.savingMonthlyUsd)} a month. {w.e.replaceableBaseUsd >= TARGET.minReplaceableMonthlyUsd ? 'Would qualify.' : 'Would not qualify.'}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-bone-dim">A what-if only. It is not saved and never decides anything.</p>
              </>
            )}
          </div>
        ) : (
          <>
            <TableWrap>
              <table className="table">
                <thead>
                  <tr>
                    <th>Tool</th>
                    <th>Basis</th>
                    <th>How it is worked out</th>
                    <th>Low</th>
                    <th>Middle</th>
                    <th>High</th>
                    <th>We replace it with</th>
                  </tr>
                </thead>
                <tbody>
                  {estimate.lines.map((l) => (
                    <tr key={l.toolKey} className={l.counted ? '' : 'text-bone-dim'}>
                      <td className="font-semibold">{l.toolName}</td>
                      <td>
                        <span className={l.source === 'assumed' ? 'badge' : badgeClass(l.confidence)}>{l.source === 'assumed' ? 'assumed' : l.confidence}</span>
                      </td>
                      <td className="max-w-sm text-xs text-bone-muted">{l.note}</td>
                      <td className="whitespace-nowrap">{l.source === 'assumed' ? '—' : money(l.monthlyLowUsd)}</td>
                      <td className="whitespace-nowrap">{money(l.monthlyUsd)}</td>
                      <td className="whitespace-nowrap">{money(l.monthlyHighUsd)}</td>
                      <td className="text-xs">{l.offer === 'phase1' ? l.replacement : l.offer === 'never' ? <span className="text-bone-dim">never replaced</span> : <span className="text-bone-dim">later, optional</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-bold">
                    <td colSpan={3}>Whole bill per month</td>
                    <td>{money(estimate.monthlyLowUsd)}</td>
                    <td>{money(estimate.monthlyBaseUsd)}</td>
                    <td>{money(estimate.monthlyHighUsd)}</td>
                    <td></td>
                  </tr>
                  <tr className="font-bold text-gold">
                    <td colSpan={3}>Part we can replace now</td>
                    <td>{money(estimate.replaceableLowUsd)}</td>
                    <td>{money(estimate.replaceableBaseUsd)}</td>
                    <td>{money(estimate.replaceableHighUsd)}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </TableWrap>
            <div className="mt-4 grid gap-3 text-sm md:grid-cols-3">
              <p>
                <span className="text-bone-muted">VELOX fee: </span>
                {money(estimate.veloxFeeUsd)} / month ({VELOX_PRICING.feeShareOfReplacedBill * 100}% of the middle replaceable figure, minimum {money(VELOX_PRICING.minMonthlyUsd)})
              </p>
              <p>
                <span className="text-bone-muted">Their saving: </span>
                {money(estimate.savingMonthlyUsd)} / month, {money(estimate.savingYearlyUsd)} / year
              </p>
              <p>
                <span className="text-bone-muted">Headcount used: </span>
                {estimate.headcount}
              </p>
            </div>
            <p className="mt-3 text-xs text-bone-dim">
              Low counts only tools with evidence, at the fewest seats and cheapest listed price. Middle and high add the assumed tools. Seat shares are working assumptions (for example CRM = {SEAT_RULES.crm.base * 100}% of staff).
              Always quote this as an estimate and a range, and re-check a price on the vendor&rsquo;s page before quoting it to a client.
            </p>
          </>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={`Contact addresses (${contacts.length})`}>
          {contacts.length === 0 ? (
            <Empty>No company address is published on the pages we read. Addresses are never guessed.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {contacts.map((c) => (
                <li key={c.email} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {c.email}
                    {(c.firstName || c.role) && <span className="text-bone-muted"> ({[`${c.firstName} ${c.lastName}`.trim(), c.role].filter(Boolean).join(', ')})</span>}
                  </span>
                  <span className="flex gap-2">
                    <span className="badge">{c.generic ? 'company inbox' : 'named'}</span>
                    <span className={c.verifiedMx ? 'badge-ok' : 'badge-bad'}>{c.verifiedMx ? 'mail server found' : 'no mail server'}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {(agency.keyPeople ?? []).length > 0 && (
            <>
              <p className="label mt-5">People named on the team page</p>
              <ul className="space-y-1 text-sm text-bone-muted">
                {agency.keyPeople.map((p) => (
                  <li key={p.name}>
                    <span className="text-bone">{p.name}</span>
                    {p.role ? `, ${p.role}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>

        <Section title="What was looked at">
          {!agency.research ? (
            <Empty>Not researched yet.</Empty>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-bone-muted">
                Researched {fmtDate(agency.researchedAt)} in {agency.research.seconds} seconds, {agency.research.engine === 'playwright' ? 'with a real browser' : 'by reading the HTML only'}
                {agency.research.usedAi ? ', team page read with Gemini' : ''}.
              </p>
              <div>
                <p className="label">Pages</p>
                <ul className="space-y-1 text-xs text-bone-muted">
                  {agency.research.pages.map((p) => (
                    <li key={p.url}>
                      <span className="text-bone">{p.kind}:</span> {p.url} {p.status >= 400 || p.status === 0 ? <span className="text-bad">(status {p.status})</span> : ''}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="label">DNS</p>
                <p className="text-xs text-bone-muted">
                  {agency.research.dns.txt} TXT records. Mail: {agency.research.dns.mx.join(', ') || 'no MX record'}.
                  {agency.research.dns.subdomains.length > 0 && ` Subdomains: ${agency.research.dns.subdomains.map((s) => `${s.name} → ${s.target}`).join('; ')}.`}
                  {agency.research.dns.errors.length > 0 && ` Lookups that failed: ${agency.research.dns.errors.join('; ')}.`}
                </p>
              </div>
              <details>
                <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-bone-muted">Other companies the website loads from ({agency.research.thirdPartyHosts.length})</summary>
                <p className="mt-2 break-words text-xs text-bone-dim">{agency.research.thirdPartyHosts.join(', ') || 'none'}</p>
              </details>
            </div>
          )}
        </Section>
      </div>

      <Section title="Email" right={prospect ? <span className={badgeClass(prospect.status)}>{label(prospect.status)}</span> : undefined}>
        {!prospect ? (
          <Empty>An email is written only for a qualified agency. This one is {label(agency.status)}.</Empty>
        ) : (
          <div className="space-y-6">
            {prospect.status === 'skipped' && prospect.skipReason && <p className="text-sm text-bone-muted">{prospect.skipReason}</p>}
            <div>
              <p className="label">Send to</p>
              {beforeSend ? (
                <ApiForm
                  url={outreachApi}
                  method="PATCH"
                  extra={{ action: 'email' }}
                  submitLabel="Save address"
                  fields={[
                    {
                      name: 'email',
                      label: 'Company address published on their own website',
                      type: 'select',
                      defaultValue: prospect.email,
                      options: [{ value: '', label: 'none' }, ...contacts.map((c) => ({ value: c.email, label: `${c.email}${c.generic ? ' (company inbox)' : c.firstName ? ` (${c.firstName})` : ''}` }))],
                      help: contacts.length ? 'Addresses are never guessed. Only what the agency itself publishes is offered.' : 'No address was found on their website, so this agency cannot be emailed.',
                    },
                  ]}
                />
              ) : (
                <p className="text-sm">{prospect.email || 'no address'}</p>
              )}
            </div>

            {writing && <p className="border border-gold/40 p-3 text-sm text-gold">Writing the draft now. This page updates by itself.</p>}
            {prospect.draftError && !writing && <p className="border border-bad p-3 text-sm text-bad">The last draft failed: {prospect.draftError}</p>}
            {prospect.draft?.body ? (
              <div>
                <p className="mb-3 text-xs text-bone-dim">
                  {prospect.draft.source === 'template' ? 'Written from the fixed template (no Gemini key).' : prospect.draft.source === 'gemini' ? 'Written by Gemini from the research on this page.' : ''}
                  {prospect.draft.edited ? ' Edited by you.' : ''} {prospect.draft.approvedAt ? `Approved ${fmtDate(prospect.draft.approvedAt)}.` : ''}
                </p>
                <DraftEditor
                  key={`${String(prospect.draft.writtenAt ?? '')}-${prospect.status}`}
                  url={outreachApi}
                  subject={prospect.draft.subject}
                  body={prospect.draft.body}
                  footer={footer}
                  status={prospect.status}
                  problems={prospect.draft.problems ?? []}
                  canApprove={!blocked}
                  blockNote={blocked ? `Cannot be approved yet: ${blocked}.` : ''}
                />
              </div>
            ) : (
              beforeSend && !writing && (
                <div>
                  <p className="mb-3 text-sm text-bone-muted">{estimate ? 'No draft yet.' : 'A draft needs a cost estimate first (enter a headcount above).'}</p>
                  {estimate && <ActionButton url={outreachApi} method="PATCH" body={{ action: 'redraft' }} label="Write the draft" className="btn-gold btn-sm" />}
                </div>
              )
            )}

            {(emails.length > 0 || replies.length > 0) && (
              <div>
                <p className="label">History</p>
                <div className="space-y-2">
                  {emails.map((o) => (
                    <details key={String(o._id)} className="border border-ink-600 bg-ink-900 p-3">
                      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                        <span className={badgeClass(o.status)}>{label(o.status)}</span>
                        <span>{o.step === 0 ? 'First email' : `Follow-up ${o.step}`}</span>
                        <span className="text-bone-muted">{o.subject}</span>
                        <span className="ml-auto text-xs text-bone-dim">{o.sentAt ? `sent ${fmtDate(o.sentAt)}` : o.status === 'scheduled' ? `not before ${fmtDate(o.scheduledFor)}` : (o.error ?? '')}</span>
                      </summary>
                      <pre className="mt-3 whitespace-pre-wrap font-sans text-sm text-bone-muted">{o.bodyText}</pre>
                    </details>
                  ))}
                  {replies.map((r) => (
                    <div key={String(r._id)} className="flex flex-wrap items-center gap-2 border border-ink-600 bg-ink-900 p-3 text-sm">
                      <span className={badgeClass(r.classification)}>{label(r.classification)}</span>
                      <span className="text-bone-muted">{r.aiSummary}</span>
                      <Link href={`/admin/inbox?reply=${r._id}`} className="ml-auto text-xs text-gold underline">
                        open in Inbox ({fmtDate(r.receivedAt)})
                      </Link>
                    </div>
                  ))}
                </div>
                {emails.some((o) => o.status === 'scheduled') && (
                  <div className="mt-3">
                    <ActionButton url={outreachApi} method="PATCH" body={{ action: 'cancel' }} label="Cancel what is waiting to send" confirm="Cancel the emails that have not gone yet?" />
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-ink-600 pt-4">
              <p className="label">One-page estimate (PDF)</p>
              <p className="mb-3 text-sm text-bone-muted">
                Sent only when they ask for it, and only by you: read it first, then attach it from the reply box in the Inbox.
                {prospect.estimatePdfAt ? ` Made ${fmtDate(prospect.estimatePdfAt)}.` : ''} {prospect.estimateSentAt ? ` Sent ${fmtDate(prospect.estimateSentAt)}.` : ''}
              </p>
              <div className="flex flex-wrap gap-2">
                {estimate && <ActionButton url={outreachApi} method="PATCH" body={{ action: 'estimate' }} label={pdfJob ? 'Making it…' : prospect.estimatePdfAt ? 'Make it again' : 'Make the PDF'} />}
                {prospect.estimatePdfAt && (
                  <a href={`${outreachApi}/estimate`} target="_blank" rel="noreferrer" className="btn-outline btn-sm">
                    Open the PDF
                  </a>
                )}
              </div>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}
