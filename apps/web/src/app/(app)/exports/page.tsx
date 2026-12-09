import Link from 'next/link';
import { prisma } from '@velox/core/db';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Table, Td, Th } from '@/components/ui/basics';
import { requireUser } from '@/lib/user';

export const metadata = { title: 'Exports' };

const FORMAT: Record<string, string> = { csv: 'CSV', whitelabel: 'White-label CSV', sheets: 'Google Sheets', ghl: 'GoHighLevel webhook', webhook: 'Webhook', api: 'API' };

export default async function ExportsPage() {
  const user = await requireUser();
  const exports = await prisma.export.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 200, include: { search: true } });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Export history</CardTitle>
        <CardDescription>Every download and push. Open the search to export it again.</CardDescription>
      </CardHeader>
      <CardContent>
        {exports.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing exported yet. Open a search and use the export buttons.</p>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Search</Th>
                <Th>Format</Th>
                <Th className="text-right">Rows</Th>
                <Th>When</Th>
              </tr>
            </thead>
            <tbody>
              {exports.map((e) => (
                <tr key={e.id}>
                  <Td className="font-medium">
                    <Link href={`/search/${e.searchId}`} className="text-primary hover:underline">
                      {e.search.niche} in {e.search.city}
                    </Link>
                  </Td>
                  <Td>{FORMAT[e.format] ?? e.format}</Td>
                  <Td className="text-right tabular-nums">{e.rowCount}</Td>
                  <Td className="whitespace-nowrap text-muted-foreground">{e.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
