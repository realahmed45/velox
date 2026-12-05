import { connectDb } from '@velox/core/db';
import { unsubscribeByToken } from '@velox/core/public';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * RFC 8058 one-click unsubscribe target (List-Unsubscribe-Post). Mail providers POST here with no
 * session; we always answer 200 so they never retry-storm, and never reveal whether a token was valid.
 */
export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await ctx.params;
    await connectDb();
    await unsubscribeByToken(decodeURIComponent(token));
  } catch (err) {
    console.error('[api/unsubscribe] failed:', err instanceof Error ? err.message : err);
  }
  return NextResponse.json({ ok: true });
}
