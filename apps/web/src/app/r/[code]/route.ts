import { NextResponse } from 'next/server';

// Referral link: remembers who invited the visitor for 30 days, then shows the home page.
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const res = NextResponse.redirect(new URL('/', process.env.APP_URL || req.url));
  if (/^[a-z0-9]{4,20}$/.test(code)) {
    res.cookies.set('vx_ref', code, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 30 * 86400, path: '/' });
  }
  return res;
}
