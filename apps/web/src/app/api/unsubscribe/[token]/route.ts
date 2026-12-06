import { connectDb } from '@velox/core/db';
import { hitRateLimit } from '@velox/core/models';
import { unsubscribeByToken } from '@velox/core/outreach/public';
import { NextResponse, type NextRequest } from 'next/server';

// Public. POST = the button on the unsubscribe page, and the one-click unsubscribe of mail programs
// (List-Unsubscribe-Post). GET only shows the page: link scanners open links, and must not unsubscribe anyone.
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const page = new URL(`/unsubscribe/${encodeURIComponent(token)}`, req.url);
  try {
    await connectDb();
    const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    if (!(await hitRateLimit(`unsub:${ip}`, 30, 600))) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    const ok = await unsubscribeByToken(decodeURIComponent(token));
    page.searchParams.set('state', ok ? 'done' : 'invalid');
  } catch (err) {
    console.error('[unsubscribe] failed:', err instanceof Error ? err.message : err);
    page.searchParams.set('state', 'error');
  }
  return NextResponse.redirect(page, 303);
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  return NextResponse.redirect(new URL(`/unsubscribe/${encodeURIComponent(token)}`, req.url), 302);
}
