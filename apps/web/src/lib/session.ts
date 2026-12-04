// Signed session tokens using Web Crypto, so the same code runs in middleware (edge) and in route handlers.
export interface Session {
  role: 'admin' | 'client';
  email: string;
  clientId?: string;
  exp: number; // unix seconds
}

export const ADMIN_COOKIE = 'velox_admin';
export const PORTAL_COOKIE = 'velox_portal';
export const ADMIN_TTL_SECONDS = 60 * 60 * 24 * 7;
export const PORTAL_TTL_SECONDS = 60 * 60 * 24 * 30;

const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

async function hmac(data: string): Promise<string> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) throw new Error('SESSION_SECRET is missing or too short');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

export async function signSession(session: Omit<Session, 'exp'>, ttlSeconds: number): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ ...session, exp: Math.floor(Date.now() / 1000) + ttlSeconds })));
  return `${payload}.${await hmac(payload)}`;
}

export async function verifySession(token: string | undefined | null, role: Session['role']): Promise<Session | null> {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  try {
    const expected = await hmac(payload);
    if (expected.length !== sig.length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff !== 0) return null;
    const session = JSON.parse(new TextDecoder().decode(Uint8Array.from(fromB64url(payload), (c) => c.charCodeAt(0)))) as Session;
    if (session.role !== role || session.exp < Date.now() / 1000) return null;
    return session;
  } catch {
    return null;
  }
}
