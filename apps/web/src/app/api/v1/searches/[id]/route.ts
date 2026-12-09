import { NextResponse } from 'next/server';
import { prisma } from '@velox/core/db';
import { leadsAsObjects } from '@velox/core/integrations';
import { getLeads } from '@velox/core/leads';
import { planOf } from '@velox/core/usage';
import { apiUser } from '@/lib/api';

export const dynamic = 'force-dynamic';

// GET /api/v1/searches/:id → the search and, once it is done, its leads.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await apiUser(req);
  if (!user) return error;
  const { id } = await params;
  const search = await prisma.search.findFirst({ where: { id, userId: user.id } });
  if (!search) return NextResponse.json({ error: 'Search not found.' }, { status: 404 });

  const base = { id: search.id, niche: search.niche, city: search.city, status: search.status, resultCount: search.resultCount };
  if (search.status !== 'done') return NextResponse.json({ ...base, leads: [] });
  const plan = await planOf(user.id);
  const { columns, rows, checking } = await getLeads(id, plan.id);
  return NextResponse.json({ ...base, websiteChecksRunning: checking, leads: leadsAsObjects(columns, rows) });
}
