import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { safeEqual, sign } from '@velox/core/crypto';
import { saveGoogleConnection } from '@velox/core/integrations';
import { currentUser } from '@/lib/user';

export const dynamic = 'force-dynamic';

// Step 2 of "Connect Google Sheets": Google sends the user back here with a code.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const to = (kind: 'notice' | 'problem', text: string) =>
    NextResponse.redirect(new URL(`/integrations?${kind}=${encodeURIComponent(text)}`, process.env.APP_URL || req.url));
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL('/login', process.env.APP_URL || req.url));

  const [userId, nonce, signature] = (url.searchParams.get('state') ?? '').split('.');
  const cookieNonce = (await cookies()).get('vx_gstate')?.value;
  const valid = userId === user.id && nonce && cookieNonce === nonce && signature && safeEqual(signature, sign(`${userId}.${nonce}`));
  if (!valid) return to('problem', 'The Google connection could not be verified. Please try again.');
  const code = url.searchParams.get('code');
  if (!code) return to('problem', 'Google did not grant access.');

  try {
    await saveGoogleConnection(user.id, code);
  } catch (err) {
    return to('problem', err instanceof Error ? err.message : 'Connecting Google failed.');
  }
  return to('notice', 'Google Sheets connected.');
}
