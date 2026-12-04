import 'server-only';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApiError } from './api';
import { ADMIN_COOKIE, ADMIN_TTL_SECONDS, PORTAL_COOKIE, PORTAL_TTL_SECONDS, signSession, verifySession, type Session } from './session';

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
});

/** ADMIN_PASSWORD_HASH may be the raw bcrypt hash or its base64 form (see `npm run hash-password`). */
function adminHash(): string {
  const raw = (process.env.ADMIN_PASSWORD_HASH ?? '').trim();
  if (!raw) return '';
  return raw.startsWith('$2') ? raw : Buffer.from(raw, 'base64').toString('utf8');
}

export async function checkAdminLogin(email: string, password: string): Promise<boolean> {
  const adminEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const hash = adminHash();
  if (!adminEmail || !hash) return false;
  const ok = await bcrypt.compare(password, hash); // always compare, to keep timing even
  return ok && email.trim().toLowerCase() === adminEmail;
}

export async function startAdminSession(email: string) {
  (await cookies()).set(ADMIN_COOKIE, await signSession({ role: 'admin', email }, ADMIN_TTL_SECONDS), cookieOptions(ADMIN_TTL_SECONDS));
}
export async function startPortalSession(email: string, clientId: string) {
  (await cookies()).set(PORTAL_COOKIE, await signSession({ role: 'client', email, clientId }, PORTAL_TTL_SECONDS), cookieOptions(PORTAL_TTL_SECONDS));
}
export async function endSession(kind: 'admin' | 'portal') {
  (await cookies()).delete(kind === 'admin' ? ADMIN_COOKIE : PORTAL_COOKIE);
}

export async function getAdminSession(): Promise<Session | null> {
  return verifySession((await cookies()).get(ADMIN_COOKIE)?.value, 'admin');
}
export async function getPortalSession(): Promise<Session | null> {
  return verifySession((await cookies()).get(PORTAL_COOKIE)?.value, 'client');
}

/** For API routes: throws 401 unless the caller is the admin. */
export async function requireAdmin(): Promise<Session> {
  const s = await getAdminSession();
  if (!s) throw new ApiError(401, 'Not signed in');
  return s;
}
/** For API routes: throws 401 unless the caller is a logged-in client. */
export async function requireClient(): Promise<Session & { clientId: string }> {
  const s = await getPortalSession();
  if (!s?.clientId) throw new ApiError(401, 'Not signed in');
  return s as Session & { clientId: string };
}

/** For server components / pages. */
export async function adminOrRedirect(): Promise<Session> {
  return (await getAdminSession()) ?? redirect('/admin/login');
}
export async function clientOrRedirect(): Promise<Session & { clientId: string }> {
  const s = await getPortalSession();
  if (!s?.clientId) redirect('/portal/login');
  return s as Session & { clientId: string };
}
