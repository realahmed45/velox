// Replies (briefing 2.4): IMAP polling, matching to our threads, bounces, classification. No AI auto-replies.
import { simpleParser, type ParsedMail } from 'mailparser';
import { SEND_RULES } from '../config/index';
import { button, esc, notifyAdmin } from '../email/resend';
import { appUrl, isMock } from '../env';
import { errorMessage } from '../http';
import { Agency, EmailAccount, InboundReply, OutboundEmail, Prospect, type EmailAccountDoc, type OutboundEmailDoc } from '../models/index';
import { enqueue } from '../queue';
import { checkAccountHealth, imapFor, pauseAccount } from './accounts';
import { cancelPending } from './sender';
import { suppress } from './suppress';
import { classifyReply } from './writer';

const MAX_PER_POLL = 50;

function isBounce(mail: ParsedMail): boolean {
  const from = mail.from?.value?.[0]?.address?.toLowerCase() ?? '';
  const contentType = String(mail.headers.get('content-type') ? JSON.stringify(mail.headers.get('content-type')) : '');
  return (
    /mailer-daemon|postmaster/.test(from) ||
    /multipart\/report|delivery-status/i.test(contentType) ||
    /^(delivery status notification|undeliverable|undelivered mail|mail delivery (failed|subsystem)|returned mail|failure notice)/i.test(mail.subject ?? '')
  );
}

/** Temporary-delay notices (4.x.x, "will retry") are not bounces. */
function isSoftBounce(text: string, subject: string): boolean {
  if (/\bStatus:\s*5\.\d+\.\d+/i.test(text) || /\b55\d[\s-]/.test(text)) return false;
  return /\bStatus:\s*4\.\d+\.\d+/i.test(text) || /delay|will (be )?retr(y|ied)|temporar/i.test(subject);
}

function bounceText(mail: ParsedMail): string {
  const parts = [mail.text ?? ''];
  for (const att of mail.attachments ?? []) {
    if (/delivery-status|rfc822|text\//i.test(att.contentType ?? '') && att.content?.length < 200_000) parts.push(att.content.toString('utf8'));
  }
  return parts.join('\n');
}

/** Removes quoted history, so the classifier sees only what the person wrote. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*On .{5,200}wrote:\s*$/i.test(line)) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(line)) break;
    if (/^\s*(From|Sent|De|Von):\s.+/i.test(line) && out.length > 0 && out[out.length - 1].trim() === '') break;
    if (/^_{10,}\s*$/.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const idList = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\s+/) : []).filter(Boolean);

async function handleBounce(account: EmailAccountDoc, mail: ParsedMail): Promise<boolean> {
  const text = bounceText(mail);
  if (isSoftBounce(text, mail.subject ?? '')) return false;
  const ids = [...idList(mail.references), ...idList(mail.inReplyTo)];
  let original = ids.length ? ((await OutboundEmail.findOne({ emailAccountId: account._id, messageId: { $in: ids } }).lean()) as OutboundEmailDoc | null) : null;
  if (!original) {
    const candidates = new Set<string>();
    const failed = String(mail.headers.get('x-failed-recipients') ?? '');
    failed.split(/[,\s]+/).forEach((e) => e.includes('@') && candidates.add(e.toLowerCase()));
    for (const m of text.matchAll(/(?:Final|Original)-Recipient:\s*rfc822;\s*<?([^\s<>]+@[^\s<>]+)>?/gi)) candidates.add(m[1].toLowerCase());
    for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi)) candidates.add(m[0].toLowerCase());
    candidates.delete(account.address);
    if (candidates.size) {
      original = (await OutboundEmail.findOne({ emailAccountId: account._id, toAddress: { $in: [...candidates] }, status: { $in: ['sent', 'bounced'] } }).sort({ sentAt: -1 }).lean()) as OutboundEmailDoc | null;
    }
  }
  if (!original) return false;

  await OutboundEmail.updateOne({ _id: original._id }, { $set: { status: 'bounced', error: 'Bounced' } });
  await suppress(original.toAddress, 'bounce');
  await Prospect.updateOne({ _id: original.prospectId }, { $set: { status: 'bounced' } });
  await cancelPending(original.prospectId, 'bounced');
  await InboundReply.updateOne(
    { emailAccountId: account._id, messageId: mail.messageId ?? `bounce-${original._id}` },
    {
      $setOnInsert: {
        prospectId: original.prospectId,
        emailAccountId: account._id,
        fromAddress: mail.from?.value?.[0]?.address ?? 'mailer-daemon',
        subject: mail.subject ?? 'Bounce',
        bodyText: (mail.text ?? '').slice(0, 4000),
        receivedAt: mail.date ?? new Date(),
        classification: 'bounce',
        aiSummary: `Delivery to ${original.toAddress} failed.`,
        handled: true,
      },
    },
    { upsert: true },
  );
  await checkAccountHealth(account._id);
  return true;
}

async function handleReply(account: EmailAccountDoc, mail: ParsedMail, opts: { useAi?: boolean }): Promise<boolean> {
  const from = mail.from?.value?.[0]?.address?.toLowerCase() ?? '';
  if (!from || from === account.address) return false;
  if (mail.messageId && (await InboundReply.exists({ emailAccountId: account._id, messageId: mail.messageId }))) return false;

  // Match by thread headers first, then by the sender's address.
  const ids = [...idList(mail.inReplyTo), ...idList(mail.references)];
  let original = ids.length ? ((await OutboundEmail.findOne({ messageId: { $in: ids } }).sort({ sentAt: -1 }).lean()) as OutboundEmailDoc | null) : null;
  if (!original) original = (await OutboundEmail.findOne({ toAddress: from, status: { $in: ['sent', 'bounced'] } }).sort({ sentAt: -1 }).lean()) as OutboundEmailDoc | null;
  if (!original) return false; // not part of an outreach thread: leave it alone

  const prospect = await Prospect.findById(original.prospectId);
  if (!prospect) return false;
  const body = stripQuoted(mail.text ?? '') || (mail.text ?? '').trim();
  const autoReply = /auto-?(replied|generated)/i.test(String(mail.headers.get('auto-submitted') ?? '')) || /^(automatic reply|auto(matic)?[- ]?reply|out of office)/i.test(mail.subject ?? '');
  const { classification, summary } = autoReply ? { classification: 'out_of_office' as const, summary: 'Automatic reply.' } : await classifyReply(body, opts);

  const reply = await InboundReply.create({
    prospectId: prospect._id,
    emailAccountId: account._id,
    fromAddress: from,
    subject: mail.subject ?? '',
    bodyText: body.slice(0, 20_000),
    receivedAt: mail.date ?? new Date(),
    inReplyTo: idList(mail.inReplyTo)[0],
    messageId: mail.messageId,
    references: idList(mail.references),
    classification,
    aiSummary: summary,
    handled: classification === 'out_of_office',
  });

  if (classification === 'out_of_office') {
    // Push the next follow-up back 7 days; the sequence continues afterwards.
    const notBefore = new Date(Date.now() + SEND_RULES.outOfOfficeDelayDays * 864e5);
    prospect.followUpNotBefore = notBefore;
    await OutboundEmail.updateMany({ prospectId: prospect._id, status: 'scheduled' }, { $set: { scheduledFor: notBefore } });
    await prospect.save();
    return true;
  }

  // Any reply from a person stops the automatic sequence.
  await cancelPending(prospect._id, `prospect replied (${classification})`);
  if (classification === 'unsubscribe' || classification === 'not_interested') {
    // "No" is permanent, and covers the whole agency.
    await suppress(from, 'unsubscribe', { wholeDomain: true });
    if (prospect.email && prospect.email !== from) await suppress(prospect.email, 'unsubscribe', { wholeDomain: true });
    prospect.status = classification === 'unsubscribe' ? 'unsubscribed' : 'not_interested';
  } else if (classification === 'interested') {
    prospect.status = 'interested';
  } else if (prospect.status !== 'interested' && prospect.status !== 'converted') {
    prospect.status = 'replied';
  }
  await prospect.save();

  if (classification === 'interested' || classification === 'question') {
    // Have the one-page estimate ready for Ahmed to read. It is never sent by the system.
    if (classification === 'interested') await enqueue('estimate.pdf', { prospectId: String(prospect._id) }, { unique: true, maxAttempts: 2 }).catch(() => {});
    const agency = await Agency.findById(prospect.agencyId).select('name').lean();
    await notifyAdmin(
      `${classification === 'interested' ? 'Interested reply' : 'Question'} from ${agency?.name ?? from}`,
      `<p><strong>${esc(agency?.name ?? '')}</strong> (${esc(from)}) replied to ${esc(account.address)}:</p>
       <blockquote style="border-left:3px solid #c5a358;margin:16px 0;padding:4px 16px;color:#333;white-space:pre-wrap">${esc(body.slice(0, 3000))}</blockquote>
       <p style="color:#666">Summary: ${esc(summary)}</p>${button('Open in Inbox', `${appUrl()}/admin/inbox?reply=${reply._id}`)}`,
    );
  }
  return true;
}

/** One raw message from an inbox: a bounce, a reply in one of our threads, or something to ignore. */
export async function processIncomingMail(account: EmailAccountDoc, source: Buffer | string, opts: { useAi?: boolean } = {}): Promise<'bounce' | 'reply' | 'ignored'> {
  const mail = await simpleParser(source);
  if (isBounce(mail)) return (await handleBounce(account, mail)) ? 'bounce' : 'ignored';
  return (await handleReply(account, mail, opts)) ? 'reply' : 'ignored';
}

/** Reads new INBOX messages for one account. */
export async function pollAccount(account: EmailAccountDoc): Promise<{ replies: number; bounces: number }> {
  const client = imapFor(account);
  client.on('error', () => {});
  let replies = 0;
  let bounces = 0;
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    const mails: Array<{ uid: number; source: Buffer }> = [];
    let highest = account.lastInboxUid ?? 0;
    try {
      const uidNext = (client.mailbox && typeof client.mailbox === 'object' ? client.mailbox.uidNext : 0) ?? 0;
      const found = account.lastInboxUid ? await client.search({ uid: `${account.lastInboxUid + 1}:*` }, { uid: true }) : await client.search({ since: new Date(Date.now() - 3 * 864e5) }, { uid: true });
      const uids = (Array.isArray(found) ? found : []).filter((u) => u > (account.lastInboxUid ?? 0)).sort((a, b) => a - b).slice(0, MAX_PER_POLL);
      if (uids.length) {
        for await (const msg of client.fetch(uids, { uid: true, source: true }, { uid: true })) {
          if (msg.source) mails.push({ uid: msg.uid, source: msg.source });
        }
        highest = Math.max(highest, ...uids);
      } else if (!account.lastInboxUid && uidNext > 1) {
        highest = uidNext - 1; // first run on a quiet inbox: start from "now"
      }
    } finally {
      lock.release();
    }

    for (const { source } of mails) {
      try {
        const kind = await processIncomingMail(account, source);
        if (kind === 'bounce') bounces++;
        else if (kind === 'reply') replies++;
      } catch (err) {
        console.error(`[inbox] ${account.address}: could not process a message:`, errorMessage(err));
      }
    }

    const since7 = new Date(Date.now() - 7 * 864e5);
    const replyCount7d = await InboundReply.countDocuments({ emailAccountId: account._id, classification: { $ne: 'bounce' }, receivedAt: { $gte: since7 } });
    await EmailAccount.updateOne({ _id: account._id }, { $set: { lastInboxUid: highest, lastInboxCheckAt: new Date(), lastInboxError: null, replyCount7d } });
  } finally {
    await client.logout().catch(() => {});
  }
  return { replies, bounces };
}

/** Job inbox.poll (every 5 minutes): all accounts, paused ones too (replies still arrive there). */
export async function pollAllInboxes() {
  if (isMock()) return { accounts: 0, replies: 0, bounces: 0, note: 'Test mode (SCAN_MOCK=1): inboxes are not read' };
  const accounts = (await EmailAccount.find({}).lean()) as EmailAccountDoc[];
  let replies = 0;
  let bounces = 0;
  const errors: string[] = [];
  for (const account of accounts) {
    try {
      const r = await pollAccount(account);
      replies += r.replies;
      bounces += r.bounces;
    } catch (err) {
      const message = errorMessage(err);
      errors.push(`${account.address}: ${message}`);
      await EmailAccount.updateOne({ _id: account._id }, { $set: { lastInboxError: message, lastInboxCheckAt: new Date() } });
      if (/auth|credential|invalid|AUTHENTICATIONFAILED/i.test(message) && account.status === 'active') await pauseAccount(account._id, `IMAP login failed: ${message}`, 'error');
    }
  }
  return { accounts: accounts.length, replies, bounces, errors };
}
