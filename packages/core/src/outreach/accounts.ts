import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { SEND_RULES } from '../config/index';
import { decryptSecret } from '../crypto';
import { isMock } from '../env';
import { EmailAccount, OutboundEmail, type EmailAccountDoc } from '../models/index';

type AccountLike = Pick<EmailAccountDoc, 'address' | 'appPasswordEncrypted'>;

/** Ramp-up: week 1 → 5/day, week 2 → 10/day, week 3+ → 18/day. Never above the hard max of 20. */
export function dailyLimitFor(startedAt: Date | null | undefined, now = new Date()): number {
  const weeks = Math.floor((now.getTime() - new Date(startedAt ?? now).getTime()) / (7 * 864e5));
  const ramp = SEND_RULES.rampPerDay[Math.min(Math.max(weeks, 0), SEND_RULES.rampPerDay.length - 1)];
  return Math.min(ramp, SEND_RULES.hardMaxPerDay);
}

export function rampStage(startedAt: Date | null | undefined, now = new Date()): string {
  const weeks = Math.floor((now.getTime() - new Date(startedAt ?? now).getTime()) / (7 * 864e5));
  return weeks >= 2 ? 'Week 3+ (full)' : `Week ${Math.max(weeks, 0) + 1}`;
}

const cleanPassword = (p: string) => p.replace(/\s+/g, '');

export function smtpTransport(address: string, appPassword: string) {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: address, pass: cleanPassword(appPassword) },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 45_000,
  });
}

export function imapClient(address: string, appPassword: string): ImapFlow {
  return new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: address, pass: cleanPassword(appPassword) },
    logger: false,
    socketTimeout: 60_000,
  });
}

/**
 * Transport used for real sending. With SCAN_MOCK=1 nothing leaves the machine: the findings in mock emails are
 * fake, so they must never reach a real inbox.
 */
export const transportFor = (a: AccountLike) =>
  isMock() ? nodemailer.createTransport({ jsonTransport: true }) : smtpTransport(a.address, decryptSecret(a.appPasswordEncrypted));
export const imapFor = (a: AccountLike) => imapClient(a.address, decryptSecret(a.appPasswordEncrypted));

/** "Test connection" on save: verifies both SMTP and IMAP logins. Never logs the password. */
export async function testConnection(address: string, appPassword: string): Promise<{ smtp: boolean; imap: boolean; error?: string }> {
  const out: { smtp: boolean; imap: boolean; error?: string } = { smtp: false, imap: false };
  const transport = smtpTransport(address, appPassword);
  try {
    await transport.verify();
    out.smtp = true;
  } catch (err) {
    out.error = `SMTP: ${err instanceof Error ? err.message : String(err)}`;
  } finally {
    transport.close();
  }
  const imap = imapClient(address, appPassword);
  imap.on('error', () => {});
  try {
    await imap.connect();
    out.imap = true;
    await imap.logout();
  } catch (err) {
    const msg = `IMAP: ${err instanceof Error ? err.message : String(err)}`;
    out.error = out.error ? `${out.error} | ${msg}` : msg;
  }
  return out;
}

export async function pauseAccount(accountId: unknown, reason: string, status: 'paused' | 'error' = 'paused'): Promise<void> {
  await EmailAccount.updateOne({ _id: accountId }, { $set: { status, pausedReason: reason } });
}

/** Health auto-pause (Section 8.4): 3+ bounces in 24h, or bounce rate over 5% in 7 days. */
export async function checkAccountHealth(accountId: unknown): Promise<void> {
  const now = Date.now();
  const d1 = new Date(now - 864e5);
  const d7 = new Date(now - 7 * 864e5);
  const [bounces24h, bounces7d, sent7d] = await Promise.all([
    OutboundEmail.countDocuments({ emailAccountId: accountId, status: 'bounced', updatedAt: { $gte: d1 } }),
    OutboundEmail.countDocuments({ emailAccountId: accountId, status: 'bounced', sentAt: { $gte: d7 } }),
    OutboundEmail.countDocuments({ emailAccountId: accountId, status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: d7 } }),
  ]);
  await EmailAccount.updateOne({ _id: accountId }, { $set: { bounceCount7d: bounces7d } });
  if (bounces24h >= SEND_RULES.bounces24hPause) {
    await pauseAccount(accountId, `${bounces24h} bounces in the last 24 hours`);
  } else if (sent7d >= SEND_RULES.bounceRateMinSample && bounces7d / sent7d > SEND_RULES.bounceRate7dPause) {
    await pauseAccount(accountId, `Bounce rate ${((100 * bounces7d) / sent7d).toFixed(1)}% over the last 7 days`);
  }
}

/** SMTP errors that mean "stop using this account now": bad login or Gmail sending limits. */
export function isAuthOrLimitError(err: unknown): boolean {
  const e = err as { responseCode?: number; code?: string; message?: string; response?: string };
  const text = `${e?.message ?? ''} ${e?.response ?? ''}`;
  if (e?.code === 'EAUTH') return true;
  if ([454, 534, 535].includes(e?.responseCode ?? 0)) return true;
  return /5\.4\.5|daily (user )?sending (quota|limit)|sending limit|rate limit|too many (login|messages)|username and password not accepted|invalid credentials|application-specific password/i.test(text);
}
