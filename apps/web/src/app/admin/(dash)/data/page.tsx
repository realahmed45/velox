import { connectDb } from '@velox/core/db';
import { getSettings, Replacement, Tool } from '@velox/core/models';
import { CsvUpload } from '@/components/admin/CsvUpload';
import { fmtDate } from '@/components/admin/format';
import { Empty, PageHeader, Section, TableWrap } from '@/components/admin/parts';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Price data' };

export default async function DataPage() {
  await adminOrRedirect();
  await connectDb();
  const [settings, tools, replacements] = await Promise.all([getSettings(), Tool.find({}).sort({ category: 1, name: 1 }).lean(), Replacement.find({}).sort({ name: 1 }).lean()]);
  const price = (r: { low: number; base: number; high: number } | null | undefined) => (r ? (r.low === r.high ? `${r.base}` : `${r.base} (${r.low}–${r.high})`) : '—');

  return (
    <>
      <PageHeader
        title="Price data"
        sub={`The source of truth for prices and replacements. Last imported: ${settings.dataImportedAt ? `${fmtDate(settings.dataImportedAt)} (${settings.dataImportSummary})` : 'never'}`}
      />

      <Section title="Import">
        <p className="mb-4 max-w-3xl text-sm text-bone-muted">
          Upload a file here, or put both files in the repo&rsquo;s <strong>data</strong> folder and press Import price data on the Today page. Importing replaces the previous list. Re-check a price on the
          vendor&rsquo;s pricing page before quoting it to a real client.
        </p>
        <div className="grid gap-6 md:grid-cols-2">
          <CsvUpload file="tools" label="agencies_tools.csv" />
          <CsvUpload file="replacements" label="opensource_replacements.csv" />
        </div>
      </Section>

      <Section title={`SaaS tools agencies pay for (${tools.length})`}>
        {tools.length === 0 ? (
          <Empty>Not loaded yet.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>Category</th>
                  <th>Per seat / month</th>
                  <th>Flat / month</th>
                  <th>We replace it with</th>
                  <th>DNS signals</th>
                  <th>Website signals</th>
                  <th>Price checked</th>
                </tr>
              </thead>
              <tbody>
                {tools.map((t) => (
                  <tr key={t.key}>
                    <td className="font-semibold">{t.name}</td>
                    <td>{t.category || '—'}</td>
                    <td className={t.pricing === 'seat' ? '' : 'text-bone-dim'}>{price(t.seatPrice)}</td>
                    <td className={t.pricing === 'flat' ? '' : 'text-bone-dim'}>{price(t.flatPrice)}</td>
                    <td>{t.offer === 'phase1' ? t.replacement : <span className="text-bone-dim">{t.offer === 'never' ? 'never replaced' : 'later, optional'}</span>}</td>
                    <td className="text-xs text-bone-muted">{t.detectionDnsTxt.join(', ') || '—'}</td>
                    <td className="text-xs text-bone-muted">{t.detectionScriptHosts.join(', ') || '—'}</td>
                    <td className="whitespace-nowrap">{t.priceCheckedAt || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title={`Open-source replacements (${replacements.length})`}>
        {replacements.length === 0 ? (
          <Empty>Not loaded yet.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Replaces</th>
                  <th>Licence</th>
                  <th>Can we host it for clients?</th>
                </tr>
              </thead>
              <tbody>
                {replacements.map((r) => (
                  <tr key={r.key}>
                    <td className="font-semibold">{r.name}</td>
                    <td>{r.replaces || '—'}</td>
                    <td>{r.licence || '—'}</td>
                    <td>
                      <span className={r.allowedForClients ? 'badge-ok' : 'badge-bad'}>{r.allowedForClients ? 'yes' : 'no'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>
    </>
  );
}
