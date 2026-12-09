import { NextResponse } from 'next/server';
import { prisma } from '@velox/core/db';
import { startSearch } from '@velox/core/usage';
import { apiUser } from '@/lib/api';

export const dynamic = 'force-dynamic';

// POST /api/v1/searches {"niche":"dentists","city":"Dubai"} → starts a search (counts against the plan).
export async function POST(req: Request) {
  const { user, error } = await apiUser(req);
  if (!user) return error;
  const body = (await req.json().catch(() => null)) as { niche?: unknown; city?: unknown } | null;
  const niche = typeof body?.niche === 'string' ? body.niche : '';
  const city = typeof body?.city === 'string' ? body.city : '';
  if (niche.trim().length < 2 || city.trim().length < 2 || niche.length > 80 || city.length > 80) {
    return NextResponse.json({ error: 'Send "niche" and "city" (2 to 80 characters each).' }, { status: 400 });
  }
  const result = await startSearch(user.id, { niche, city });
  if (!result.ok) return NextResponse.json({ error: result.message, reason: result.reason }, { status: 429 });
  return NextResponse.json({ id: result.searchId, status: 'queued' }, { status: 202 });
}

// GET /api/v1/searches → the latest 50 searches.
export async function GET(req: Request) {
  const { user, error } = await apiUser(req);
  if (!user) return error;
  const searches = await prisma.search.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: { id: true, niche: true, city: true, status: true, resultCount: true, createdAt: true },
  });
  return NextResponse.json({ searches });
}
