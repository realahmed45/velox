import { NextResponse } from 'next/server';
import { randomToken, sign } from '@velox/core/crypto';
import { googleConnectUrl, sheetsConfigured } from '@velox/core/integrations';
import { enforcePlan } from '@velox/core/usage';
import { currentUser } from '@/lib/user';

export const dynamic = 'force-dynamic';

// Step 1 of "Connect Google Sheets": send the user to Google's consent page.
export async function GET(req: Request) {
  const user = await currentUser();
  const to = (path: string) => NextResponse.redirect(new URL(path, process.env.APP_URL || req.url));
  if (!user) return to('/login');
  if (!sheetsConfigured()) return to('/integrations?problem=' + encodeURIComponent('Google Sheets is not switched on for this site yet.'));
  if (!(await enforcePlan(user.id, 'export:sheets')).ok) return to('/integrations');

  // "state" ties Google's answer to this user and this browser.
  const nonce = randomToken(12);
  const state = `${user.id}.${nonce}.${sign(`${user.id}.${nonce}`)}`;
  const res = NextResponse.redirect(googleConnectUrl(state));
  res.cookies.set('vx_gstate', nonce, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 600, path: '/api/integrations/google' });
  return res;
}
