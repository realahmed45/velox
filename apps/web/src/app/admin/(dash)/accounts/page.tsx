import { SEND_RULES } from '@velox/core/config';
import { connectDb } from '@velox/core/db';
import { EmailAccount, getSettings, OutboundEmail } from '@velox/core/models';
import { dailyLimitFor, rampStage } from '@velox/core/outreach/accounts';
import { fmtDate } from '@/components/admin/format';
import { Empty, PageHeader, Section } from '@/components/admin/parts';
import { ActionButton, ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Email accounts' };

export default async function AccountsPage() {
  await adminOrRedirect();
  await connectDb();
  const since = new Date(Date.now() - 864e5);
  // appPasswordEncrypted is never selected here, so it can never reach the browser.
  const [accounts, sentAgg, settings] = await Promise.all([
    EmailAccount.find({}).select('-appPasswordEncrypted').sort({ createdAt: 1 }).lean(),
    OutboundEmail.aggregate<{ _id: unknown; n: number }>([
      { $match: { status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: since } } },
      { $group: { _id: '$emailAccountId', n: { $sum: 1 } } },
    ]),
    getSettings(),
  ]);
  const sent24 = new Map(sentAgg.map((s) => [String(s._id), s.n]));

  return (
    <>
      <PageHeader
        title="Email accounts"
        sub={`Ramp-up ${SEND_RULES.rampPerDay.join(' → ')} per day, hard maximum ${SEND_RULES.hardMaxPerDay}. Window ${settings.sendWindowStartHour}:00–${settings.sendWindowEndHour}:00 Mon–Fri, recipient time.`}
      />
      {settings.pauseAllSending && <div className="mb-6 border border-bad p-4 text-sm text-bad">Pause all sending is ON. No account will send until you switch it off on the Today page.</div>}

      {accounts.length === 0 && <Empty>No accounts yet. Add your Gmail accounts below.</Empty>}
      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        {accounts.map((a) => {
          const id = String(a._id);
          const limit = dailyLimitFor(a.startedAt);
          const sent = sent24.get(id) ?? 0;
          const healthy = a.status === 'active';
          const api = `/api/admin/accounts/${id}`;
          return (
            <div key={id} className={`card ${healthy ? '' : 'border-bad'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-bold">{a.address}</p>
                  <p className="text-xs text-bone-dim">{a.displayName}</p>
                </div>
                <span className={healthy ? 'badge-ok' : 'badge-bad'}>{a.status}</span>
              </div>
              {a.pausedReason && <p className="mt-2 text-sm text-bad">{a.pausedReason}</p>}

              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div>
                  <dt className="text-xs uppercase tracking-wider text-bone-dim">Sent, last 24h</dt>
                  <dd className="font-bold">
                    {sent} / {limit}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-bone-dim">Ramp stage</dt>
                  <dd>{rampStage(a.startedAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-bone-dim">Bounces, 7 days</dt>
                  <dd className={a.bounceCount7d ? 'font-bold text-bad' : ''}>{a.bounceCount7d ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-bone-dim">Replies, 7 days</dt>
                  <dd className={a.replyCount7d ? 'font-bold text-ok' : ''}>{a.replyCount7d ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-bone-dim">Last sent</dt>
                  <dd>{fmtDate(a.lastSentAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wider text-bone-dim">Inbox checked</dt>
                  <dd>{fmtDate(a.lastInboxCheckAt)}</dd>
                </div>
              </dl>
              {a.lastInboxError && <p className="mt-2 text-xs text-bad">Inbox error: {a.lastInboxError}</p>}

              <div className="mt-4 flex flex-wrap gap-2 border-t border-ink-600 pt-4">
                {healthy ? (
                  <ActionButton url={api} method="PATCH" body={{ action: 'pause' }} label="Pause" />
                ) : (
                  <ActionButton url={api} method="PATCH" body={{ action: 'resume' }} label="Resume" className="btn-gold btn-sm" confirm="Resume sending from this account? Make sure the cause of the pause is fixed." />
                )}
                <ActionButton url={api} method="PATCH" body={{ action: 'test' }} label="Test connection" doneLabel="Connection ok" />
                <ActionButton url={api} method="DELETE" label="Delete" className="btn-danger btn-sm" confirm={`Delete ${a.address}?`} />
              </div>
              <details className="mt-4">
                <summary className="cursor-pointer text-xs font-bold uppercase tracking-wider text-bone-muted">Edit</summary>
                <div className="mt-3 space-y-4">
                  <ApiForm url={api} method="PATCH" extra={{ action: 'rename' }} fields={[{ name: 'displayName', label: 'Display name', defaultValue: a.displayName, required: true, wide: true }]} submitLabel="Save name" />
                  <ApiForm
                    url={api}
                    method="PATCH"
                    extra={{ action: 'password' }}
                    fields={[{ name: 'appPassword', label: 'Replace app password', type: 'password', required: true, wide: true, help: 'Tested against Gmail before it is saved.' }]}
                    submitLabel="Test and save password"
                    reset
                  />
                </div>
              </details>
            </div>
          );
        })}
      </div>

      <Section title="Add account">
        <p className="mb-4 text-sm text-bone-muted">
          Use a Gmail App Password (Google Account → Security → 2-Step Verification → App passwords), not the normal password. IMAP must be enabled in Gmail settings. The connection is tested before saving and the password is stored encrypted.
        </p>
        <ApiForm
          url="/api/admin/accounts"
          fields={[
            { name: 'address', label: 'Gmail address', type: 'email', required: true },
            { name: 'displayName', label: 'Display name', defaultValue: 'Ahmed | VELOX', required: true },
            { name: 'appPassword', label: 'App password (16 characters)', type: 'password', required: true, wide: true },
          ]}
          submitLabel="Test connection and save"
          success="Account added"
          reset
        />
      </Section>
    </>
  );
}
