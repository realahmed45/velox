import { connectDb } from '@velox/core/db';
import { consumeMagicLink } from '@velox/core/delivery/clients';
import { appUrl } from '@velox/core/env';
import { hitRateLimit } from '@velox/core/models';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { clientIp } from '@/lib/api';
import { PORTAL_COOKIE, PORTAL_TTL_SECONDS, signSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

const schema = z.object({ token: z.string().min(20).max(200), email: z.string().trim().toLowerCase().email().max(200) });

export async function GET(req: NextRequest) {
  const to = (path: string) => NextResponse.redirect(new URL(path, appUrl()), 303);
  const parsed = schema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return to('/portal/login?error=expired');
  try {
    await connectDb();
    if (!(await hitRateLimit(`portal-verify:${clientIp(req)}`, 20, 900))) return to('/portal/login?error=expired');
    const user = await consumeMagicLink(parsed.data.email, parsed.data.token);
    if (!user?.clientId) return to('/portal/login?error=expired');
    const res = to('/portal');
    res.cookies.set(PORTAL_COOKIE, await signSession({ role: 'client', email: user.email, clientId: user.clientId }, PORTAL_TTL_SECONDS), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: PORTAL_TTL_SECONDS,
    });
    return res;
  } catch (err) {
    console.error('[portal verify] failed:', err instanceof Error ? err.message : err);
    return to('/portal/login?error=expired');
  }
}
