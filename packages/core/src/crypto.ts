import crypto from 'node:crypto';
import { requireEnv } from './env';

function key(): Buffer {
  const hex = requireEnv('ENCRYPTION_KEY');
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 32) throw new Error('ENCRYPTION_KEY must be 32 bytes of hex (64 hex characters)');
  return buf;
}

/** AES-256-GCM. Output: base64(iv).base64(tag).base64(ciphertext) */
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

export function decryptSecret(payload: string): string {
  const [iv, tag, enc] = payload.split('.').map((p) => Buffer.from(p, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

function hmac(data: string): string {
  return crypto.createHmac('sha256', requireEnv('SESSION_SECRET')).update(data).digest('base64url').slice(0, 22);
}

/** Stateless signed token for one-click unsubscribe links: "<prospectId>.<sig>" */
export function makeUnsubscribeToken(prospectId: string): string {
  return `${prospectId}.${hmac(`unsub:${prospectId}`)}`;
}

export function readUnsubscribeToken(token: string): string | null {
  const [id, sig] = token.split('.');
  if (!id || !sig || !/^[a-f0-9]{24}$/.test(id)) return null;
  const expected = hmac(`unsub:${id}`);
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Stateless signed token for a personal report link: "<scanId>.<sig>". Only links we issue can be opened. */
export function makeReportToken(scanId: string): string {
  return `${scanId}.${hmac(`report:${scanId}`)}`;
}

export function readReportToken(token: string): string | null {
  const [id, sig] = token.split('.');
  if (!id || !sig || !/^[a-f0-9]{24}$/.test(id)) return null;
  const expected = hmac(`report:${id}`);
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}
