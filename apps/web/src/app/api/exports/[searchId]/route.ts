import { NextResponse } from 'next/server';
import { prisma } from '@velox/core/db';
import { getLeads, toCsv } from '@velox/core/leads';
import { enforcePlan, exportRowsLeft, planOf } from '@velox/core/usage';
import { searchFor } from '@/lib/access';
import { currentUser } from '@/lib/user';

// Excel needs this mark at the start to read the file as UTF-8.
const BOM = String.fromCharCode(0xfeff);

export const dynamic = 'force-dynamic';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'leads';

// CSV download of a search. format=csv (every plan; Free is capped at a number of rows a month) or format=whitelabel (Agency: no VELOX mention).
export async function GET(req: Request, { params }: { params: Promise<{ searchId: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'sign in first' }, { status: 401 });
  const { searchId } = await params;
  const search = await searchFor(user, searchId);
  if (!search) return NextResponse.json({ error: 'not found' }, { status: 404 });

  const format = new URL(req.url).searchParams.get('format') === 'whitelabel' ? 'whitelabel' : 'csv';
  const allowed = await enforcePlan(user.id, `export:${format}`);
  if (!allowed.ok) return NextResponse.json({ error: allowed.message, upgradeTo: allowed.upgradeTo }, { status: 403 });

  const plan = await planOf(user.id);
  const found = await getLeads(searchId, plan.id);
  const columns = found.columns;
  // A capped plan gets as many rows as it has left this month; with none left it is sent to the upgrade page.
  const left = await exportRowsLeft(user.id, plan);
  if (left === 0) return NextResponse.redirect(new URL('/billing?limit=export', req.url), 303);
  const rows = left === null ? found.rows : found.rows.slice(0, left);
  let fileBrand = 'velox';
  if (format === 'whitelabel' && user.workspaceId) {
    const workspace = await prisma.workspace.findUnique({ where: { id: user.workspaceId } });
    fileBrand = slug((workspace?.branding as { name?: string } | null)?.name || workspace?.name || 'leads');
  } else if (format === 'whitelabel') fileBrand = 'leads';

  const csv = toCsv(columns, rows, { source: format === 'csv' ? 'velox.click' : null });
  await prisma.export.create({ data: { userId: user.id, searchId, format, rowCount: rows.length } });
  return new NextResponse(BOM + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileBrand}-${slug(search.niche)}-${slug(search.city)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
