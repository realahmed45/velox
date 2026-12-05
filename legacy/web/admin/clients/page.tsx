import { PLANS } from '@velox/core/config/pricing';
import { connectDb } from '@velox/core/db';
import { Business, Client, Task } from '@velox/core/models';
import Link from 'next/link';
import { badgeClass, fmtDate, scoreClass } from '@/components/admin/format';
import { Empty, PageHeader, Section, TableWrap } from '@/components/admin/parts';
import { ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients' };

export default async function ClientsPage() {
  await adminOrRedirect();
  await connectDb();
  const clients = await Client.find({}).sort({ createdAt: -1 }).limit(300).lean();
  const [businesses, openTasks] = await Promise.all([
    Business.find({ _id: { $in: clients.map((c) => c.businessId).filter(Boolean) } })
      .select('name city latestScore')
      .lean(),
    Task.aggregate<{ _id: unknown; open: number; overdue: number }>([
      { $match: { status: { $ne: 'done' } } },
      { $group: { _id: '$clientId', open: { $sum: 1 }, overdue: { $sum: { $cond: [{ $lt: ['$dueDate', new Date()] }, 1, 0] } } } },
    ]),
  ]);
  const bizById = new Map(businesses.map((b) => [String(b._id), b]));
  const tasksById = new Map(openTasks.map((t) => [String(t._id), t]));

  return (
    <>
      <PageHeader title="Clients" sub={`${clients.filter((c) => c.status === 'active' || c.status === 'onboarding').length} active or onboarding`} />
      {clients.length === 0 ? (
        <Empty>No clients yet. They appear here automatically after a Creem payment.</Empty>
      ) : (
        <TableWrap>
          <table className="table mb-6">
            <thead>
              <tr>
                <th>Client</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Score</th>
                <th>Open tasks</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => {
                const b = c.businessId ? bizById.get(String(c.businessId)) : undefined;
                const t = tasksById.get(String(c._id));
                return (
                  <tr key={String(c._id)}>
                    <td>
                      <Link href={`/admin/clients/${c._id}`} className="font-semibold text-gold hover:underline">
                        {b?.name || c.onboarding?.businessName || c.contactName || c.email}
                      </Link>
                      <span className="block text-xs text-bone-dim">
                        {c.email}
                        {b?.city ? ` · ${b.city}` : ''}
                      </span>
                    </td>
                    <td>{PLANS[c.plan]?.name ?? c.plan}</td>
                    <td>
                      <span className={badgeClass(c.status)}>{c.status}</span>
                    </td>
                    <td className={`font-bold ${scoreClass(b?.latestScore)}`}>{typeof b?.latestScore === 'number' ? b.latestScore : '—'}</td>
                    <td>
                      {t?.open ?? 0}
                      {t?.overdue ? <span className="ml-2 text-xs text-bad">{t.overdue} overdue</span> : null}
                    </td>
                    <td className="whitespace-nowrap text-xs text-bone-dim">{fmtDate(c.startedAt, false)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      <Section title="Add client manually">
        <p className="mb-4 text-sm text-bone-muted">
          Creates the client exactly as a payment would: portal login, task checklist and welcome email with the onboarding link. Use it for clients who pay outside Creem.
        </p>
        <ApiForm
          url="/api/admin/clients"
          fields={[
            { name: 'email', label: 'Client email', type: 'email', required: true },
            { name: 'name', label: 'Contact name' },
            {
              name: 'plan',
              label: 'Plan',
              type: 'select',
              defaultValue: 'starter',
              options: [
                { value: 'audit', label: `${PLANS.audit.name} ($${PLANS.audit.priceUsd})` },
                { value: 'starter', label: `${PLANS.starter.name} ($${PLANS.starter.priceUsd}/mo)` },
                { value: 'growth', label: `${PLANS.growth.name} ($${PLANS.growth.priceUsd}/mo)` },
              ],
            },
          ]}
          submitLabel="Create client"
          redirectPrefix="/admin/clients/"
          redirectKey="id"
        />
      </Section>
    </>
  );
}
