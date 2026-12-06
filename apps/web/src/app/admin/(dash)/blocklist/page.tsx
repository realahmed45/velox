import { connectDb } from '@velox/core/db';
import { Client, Suppression } from '@velox/core/models';
import { fmtDate, label } from '@/components/admin/format';
import { Empty, PageHeader, Section, TableWrap } from '@/components/admin/parts';
import { ActionButton, ApiForm } from '@/components/admin/ui';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Do not contact' };

export default async function BlocklistPage() {
  await adminOrRedirect();
  await connectDb();
  const [entries, total, clients] = await Promise.all([Suppression.find({}).sort({ createdAt: -1 }).limit(300).lean(), Suppression.countDocuments({}), Client.find({}).sort({ name: 1 }).lean()]);

  return (
    <>
      <PageHeader title="Do not contact" sub="Nobody on these lists is ever emailed. The check runs when an email is queued and again at the moment it is sent." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Add to the list">
          <ApiForm
            url="/api/admin/blocklist"
            reset
            success="Added"
            submitLabel="Add"
            fields={[
              { name: 'kind', label: 'What', type: 'select', defaultValue: 'address', options: [{ value: 'address', label: 'One email address' }, { value: 'domain', label: 'A whole company (domain)' }] },
              { name: 'value', label: 'Address or domain', required: true, placeholder: 'name@agency.com or agency.com' },
            ]}
          />
        </Section>
        <Section title="Add an existing client">
          <ApiForm
            url="/api/admin/blocklist"
            reset
            success="Added"
            submitLabel="Add client"
            extra={{ kind: 'client' }}
            fields={[
              { name: 'name', label: 'Client name', required: true },
              { name: 'value', label: 'Their website or domain', required: true, placeholder: 'agency.com' },
            ]}
          />
        </Section>
      </div>

      <Section title={`Clients (${clients.length})`}>
        {clients.length === 0 ? (
          <Empty>No clients recorded yet.</Empty>
        ) : (
          <ul className="space-y-2 text-sm">
            {clients.map((c) => (
              <li key={String(c._id)} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-semibold">{c.name}</span> <span className="text-bone-muted">{c.domain}</span>
                </span>
                <ActionButton url={`/api/admin/blocklist/${c._id}`} method="DELETE" label="Remove" confirm={`Remove ${c.name} from the clients list? They could be emailed again.`} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={`Do-not-contact list (${total})`}>
        {entries.length === 0 ? (
          <Empty>Empty. Unsubscribes, bounces and people who say no are added here automatically.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Address</th>
                  <th>Whole company</th>
                  <th>Why</th>
                  <th>Added</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={String(e._id)}>
                    <td>{e.email.startsWith('*@') ? '—' : e.email}</td>
                    <td>{e.domain || '—'}</td>
                    <td>{e.reason === 'manual' ? 'added by hand' : label(e.reason)}</td>
                    <td className="whitespace-nowrap">{fmtDate(e.createdAt)}</td>
                    <td>{e.reason === 'manual' && <ActionButton url={`/api/admin/blocklist/${e._id}`} method="DELETE" label="Remove" confirm="Remove this entry?" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <p className="mt-3 text-xs text-bone-dim">Unsubscribes and bounces can never be removed.</p>
      </Section>
    </>
  );
}
