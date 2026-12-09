import { NextResponse } from 'next/server';
import { prisma } from '@velox/core/db';
import { getLeads, toCsv } from '@velox/core/leads';
import { enforcePlan, planOf } from '@velox/core/usage';
import { searchFor } from '@/lib/access';
import { currentUser } from '@/lib/user';

// Excel needs this mark at the start to read the file as UTF-8.
const BOM = String.fromCharCode(0xfeff);

export const dynamic = 'force-dynamic';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'leads';

// CSV download of a search. format=csv (Starter and up) or format=whitelabel (Agency: no VELOX mention).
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
  const { columns, rows } = await getLeads(searchId, plan.id);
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
