// Queueing and sending (briefing 2.3). Every rule is enforced here, in code, at the moment of sending.
import { randomUUID } from 'node:crypto';
import { SEND_RULES } from '../config/index';
import { errorMessage } from '../http';
import { Agency, Client, EmailAccount, EstimatePdf, getSettings, InboundReply, OutboundEmail, Prospect, type AgencyDoc, type EmailAccountDoc, type OutboundEmailDoc, type ProspectDoc } from '../models/index';
import { timezoneFor } from '../research/markets';
import { dailyLimitFor, isAuthOrLimitError, pauseAccount, transportFor } from './accounts';
import { loadProspect } from './facts';
import { domainOf, isPersonalAddress, isSuppressed } from './suppress';
import { addBusinessDays, isValidTimezone, isWithinSendWindow, nextWindowStart } from './time';
import { complianceFooter, unsubscribeApiUrl, writeFollowUp } from './writer';

const STOPPED: ProspectDoc['status'][] = ['replied', 'interested', 'not_interested', 'unsubscribed', 'bounced', 'converted', 'skipped'];
const randomGapMs = () => (SEND_RULES.minGapMinutes + Math.random() * (SEND_RULES.maxGapMinutes - SEND_RULES.minGapMinutes)) * 60_000;

/** The recipient's time zone: the agency's own, else its country and city, else London. */
export function timezoneOf(agency: Pick<AgencyDoc, 'timezone' | 'country' | 'city'> | null | undefined): string {
  if (agency?.timezone && isValidTimezone(agency.timezone)) return agency.timezone;
  return timezoneFor(agency?.country ?? '', agency?.city ?? '') || 'Europe/London';
}

/**
 * The "never send" rules. Checked when queueing AND again at the moment of sending.
 * Returns the reason when the email must not go out, or null when it may.
 */
export async function blockReason(toAddress: string, prospect: Pick<ProspectDoc, '_id' | 'status' | 'agencyId'>, step: number): Promise<string | null> {
  const to = (toAddress ?? '').toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return 'no email address';
  const domain = domainOf(to);
  if (STOPPED.includes(prospect.status)) return `prospect is ${prospect.status.replace(/_/g, ' ')}`;
  if (isPersonalAddress(to)) return 'a personal address, not a company address';
  if (await isSuppressed(to)) return 'on the do-not-contact list';
  const agency = await Agency.findById(prospect.agencyId).select('domain').lean();
  const domains = [...new Set([domain, agency?.domain].filter(Boolean))];
  if (await Client.exists({ domain: { $in: domains } })) return 'an existing client';
  if (step === 0) {
    const since = new Date(Date.now() - SEND_RULES.recontactDays * 864e5);
    if (await OutboundEmail.exists({ toAddress: to, status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: since } })) return `already contacted in the last ${SEND_RULES.recontactDays} days`;
  }
  const since = new Date(Date.now() - SEND_RULES.sameDomainDays * 864e5);
  if (await OutboundEmail.exists({ toDomain: domain, prospectId: { $ne: prospect._id }, status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: since } })) {
    return `another email went to ${domain} in the last ${SEND_RULES.sameDomainDays} days`;
  }
  return null;
}

/** Cancels everything still waiting for a prospect (called when they reply, bounce or unsubscribe). */
export async function cancelPending(prospectId: unknown, reason: string): Promise<void> {
  await OutboundEmail.updateMany({ prospectId, status: 'scheduled' }, { $set: { status: 'cancelled', error: reason } });
}

/**
 * Job outreach.queue: puts the first email of every approved prospect in the send queue.
 * The time is only "not before": the send job applies the window, the daily limits and the gaps.
 */
export async function queueApproved(now = new Date()): Promise<{ queued: number; blocked: number; note?: string }> {
  const settings = await getSettings();
  const prospects = (await Prospect.find({ status: 'approved' }).sort({ 'draft.approvedAt': 1 }).limit(200).lean()) as ProspectDoc[];
  if (!prospects.length) return { queued: 0, blocked: 0, note: 'No approved drafts are waiting' };
  let queued = 0;
  let blocked = 0;
  for (const prospect of prospects) {
    const reason = !prospect.draft?.body || !prospect.draft.subject ? 'no draft' : await blockReason(prospect.email, prospect, 0);
    if (reason) {
      await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'skipped', skipReason: `Not queued: ${reason}` } });
      blocked++;
      continue;
    }
    if (await OutboundEmail.exists({ prospectId: prospect._id, step: 0, status: { $in: ['scheduled', 'sending', 'sent'] } })) {
      await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'queued' } });
      continue;
    }
    const agency = await Agency.findById(prospect.agencyId).select('timezone country city').lean();
    await OutboundEmail.create({
      prospectId: prospect._id,
      step: 0,
      toAddress: prospect.email,
      toDomain: domainOf(prospect.email),
      subject: prospect.draft!.subject,
      bodyText: prospect.draft!.body.trim() + complianceFooter(String(prospect._id)),
      status: 'scheduled',
      scheduledFor: nextWindowStart(now, timezoneOf(agency), settings.sendWindowStartHour ?? SEND_RULES.windowStartHour, settings.sendWindowEndHour ?? SEND_RULES.windowEndHour),
    });
    await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'queued' } });
    queued++;
  }
  return { queued, blocked };
}

/**
 * Job outreach.send (every minute): sends what is due, one email per free account per run.
 * Kill switch, send window in the recipient's time zone, ramp-up and hard cap, 8–15 minutes between sends per
 * account, round-robin over the accounts, the never-send rules, and auto-pause on a login or limit error.
 */
export async function processSendQueue(now = new Date()): Promise<{ sent: number; cancelled?: number; due?: number; note?: string }> {
  const settings = await getSettings();
  if (settings.pauseAllSending) return { sent: 0, note: 'Sending is paused (pause-all switch)' };
  const startHour = settings.sendWindowStartHour ?? SEND_RULES.windowStartHour;
  const endHour = settings.sendWindowEndHour ?? SEND_RULES.windowEndHour;

  const due = (await OutboundEmail.find({ status: 'scheduled', scheduledFor: { $lte: now } }).sort({ scheduledFor: 1 }).limit(60).lean()) as OutboundEmailDoc[];
  if (!due.length) return { sent: 0, due: 0 };

  const accounts = (await EmailAccount.find({ status: 'active' }).lean()) as EmailAccountDoc[];
  const since24h = new Date(now.getTime() - 864e5);
  const available: EmailAccountDoc[] = [];
  for (const a of accounts) {
    if (a.nextSendAt && a.nextSendAt > now) continue; // 8–15 minutes between sends
    const sent24h = await OutboundEmail.countDocuments({ emailAccountId: a._id, status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: since24h } });
    if (sent24h >= dailyLimitFor(a.startedAt, now)) continue; // ramp-up and hard cap, over a rolling 24 hours
    available.push(a);
  }
  // Round-robin: the account that has waited longest goes first.
  available.sort((a, b) => (a.lastSentAt?.getTime() ?? 0) - (b.lastSentAt?.getTime() ?? 0));
  if (!available.length) return { sent: 0, due: due.length, note: accounts.length ? 'No account is free to send right now' : 'No active email account' };

  let sent = 0;
  let cancelled = 0;
  for (const email of due) {
    if (!available.length) break;
    const prospect = (await Prospect.findById(email.prospectId).lean()) as ProspectDoc | null;
    if (!prospect) {
      await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'cancelled', error: 'the prospect no longer exists' } });
      cancelled++;
      continue;
    }
    const agency = await Agency.findById(prospect.agencyId).select('timezone country city').lean();
    if (!isWithinSendWindow(now, timezoneOf(agency), startHour, endHour)) continue; // Mon–Fri, 9–17 where the recipient is

    const step = email.step ?? 0;
    const reason = await blockReason(email.toAddress, prospect, step);
    if (reason) {
      await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'cancelled', error: `blocked: ${reason}` } });
      if (step === 0) await Prospect.updateOne({ _id: prospect._id, status: 'queued' }, { $set: { status: 'skipped', skipReason: `Not sent: ${reason}` } });
      cancelled++;
      continue;
    }

    // A follow-up must come from the account that owns the thread. First emails rotate.
    let idx = 0;
    if (step > 0) {
      const owner = String(email.emailAccountId ?? prospect.emailAccountId ?? '');
      idx = available.findIndex((a) => String(a._id) === owner);
      if (idx === -1) continue; // its account is busy, paused or at its limit: wait
    }
    const account = available[idx];

    // Claimed in one step, so an email can never be sent twice.
    const claimed = await OutboundEmail.findOneAndUpdate({ _id: email._id, status: 'scheduled' }, { $set: { status: 'sending', emailAccountId: account._id } });
    if (!claimed) continue;

    const previous = step > 0 ? ((await OutboundEmail.find({ prospectId: prospect._id, status: 'sent' }).sort({ sentAt: 1 }).lean()) as OutboundEmailDoc[]) : [];
    const refs = previous.map((p) => p.messageId).filter((m): m is string => !!m);
    const messageId = `<${randomUUID()}@${account.address.split('@')[1]}>`;
    const transport = transportFor(account);
    try {
      const info = await transport.sendMail({
        from: { name: account.displayName || 'Ahmed | VELOX', address: account.address },
        to: email.toAddress,
        subject: email.subject,
        text: email.bodyText, // plain text only: no HTML, no tracking pixel, no shortened links
        messageId,
        ...(refs.length ? { inReplyTo: refs[refs.length - 1], references: refs } : {}),
        headers: { 'List-Unsubscribe': `<${unsubscribeApiUrl(String(prospect._id))}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      const sentAt = new Date();
      const finalId = info.messageId || messageId;
      await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'sent', sentAt, messageId: finalId, threadKey: refs[0] ?? finalId, error: null } });
      await EmailAccount.updateOne({ _id: account._id }, { $inc: { sentToday: 1 }, $set: { lastSentAt: sentAt, nextSendAt: new Date(sentAt.getTime() + randomGapMs()) } });
      await Prospect.updateOne({ _id: prospect._id }, { $set: { status: step > 0 ? 'followed_up' : 'contacted', lastContactAt: sentAt, emailAccountId: account._id, followUpCount: step } });
      sent++;
    } catch (err) {
      if (isAuthOrLimitError(err)) {
        // A login or limit error pauses the account until Ahmed resumes it. The email goes back in the queue.
        await pauseAccount(account._id, `SMTP error: ${errorMessage(err)}`, 'error');
        await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'scheduled', ...(step === 0 ? { emailAccountId: null } : {}) } });
      } else {
        await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'failed', error: errorMessage(err) } });
      }
    } finally {
      transport.close();
      available.splice(idx, 1); // one email per account per run
    }
  }
  return { sent, cancelled, due: due.length };
}

/** Job outreach.followups (hourly): follow-up 1 after 4 business days of silence, follow-up 2 after 6 more. */
export async function scheduleFollowUps(now = new Date(), opts: { useAi?: boolean } = {}): Promise<{ scheduled: number; checked: number }> {
  const prospects = (await Prospect.find({
    status: { $in: ['contacted', 'followed_up'] },
    followUpCount: { $lt: SEND_RULES.maxFollowUps },
    $or: [{ followUpNotBefore: null }, { followUpNotBefore: { $lte: now } }],
  })
    .limit(300)
    .lean()) as ProspectDoc[];

  let scheduled = 0;
  for (const prospect of prospects) {
    if (await OutboundEmail.exists({ prospectId: prospect._id, status: { $in: ['scheduled', 'sending'] } })) continue;
    // Any reply from a person ends the sequence (an out-of-office note only delays it).
    if (await InboundReply.exists({ prospectId: prospect._id, classification: { $nin: ['out_of_office', 'bounce'] } })) continue;
    const sentEmails = (await OutboundEmail.find({ prospectId: prospect._id, status: 'sent' }).sort({ sentAt: 1 }).lean()) as OutboundEmailDoc[];
    const first = sentEmails[0];
    const last = sentEmails[sentEmails.length - 1];
    if (!first || !last?.sentAt) continue;
    const step = ((last.step ?? 0) + 1) as 1 | 2;
    if (step > SEND_RULES.maxFollowUps) continue;

    const record = await loadProspect(prospect._id).catch(() => null);
    if (!record?.facts) continue;
    const dueAt = addBusinessDays(last.sentAt, SEND_RULES.followUpBusinessDays[step - 1], timezoneOf(record.agency));
    if (dueAt > now) continue;
    if (await blockReason(last.toAddress, prospect, step)) continue;

    const draft = await writeFollowUp(record.facts, step, first.bodyText, opts);
    await OutboundEmail.create({
      prospectId: prospect._id,
      emailAccountId: last.emailAccountId,
      step,
      toAddress: last.toAddress,
      toDomain: last.toDomain,
      subject: first.subject, // the same subject keeps the thread together; no fake "Re:"
      bodyText: draft.body + complianceFooter(String(prospect._id)),
      threadKey: first.threadKey ?? first.messageId,
      status: 'scheduled',
      scheduledFor: now,
    });
    scheduled++;
  }
  return { scheduled, checked: prospects.length };
}

/**
 * Inbox reply box: sends Ahmed's own reply through the same account, in the same thread.
 * With `attachEstimate` the reviewed one-page PDF is attached.
 */
export async function sendManualReply(replyId: string, bodyText: string, opts: { attachEstimate?: boolean } = {}) {
  const reply = await InboundReply.findById(replyId);
  if (!reply) throw new Error('Reply not found');
  if (!reply.fromAddress) throw new Error('This message has no sender address to reply to');
  const account = (await EmailAccount.findById(reply.emailAccountId).lean()) as EmailAccountDoc | null;
  if (!account) throw new Error('The email account for this thread no longer exists');
  let attachments: Array<{ filename: string; content: Buffer; contentType: string }> | undefined;
  if (opts.attachEstimate) {
    const pdf = reply.prospectId ? await EstimatePdf.findOne({ prospectId: reply.prospectId }).lean() : null;
    if (!pdf) throw new Error('The one-page estimate has not been made yet. Make it on the agency page, read it, then send.');
    attachments = [{ filename: pdf.fileName, content: Buffer.from((pdf.pdfData as any).buffer ?? pdf.pdfData), contentType: 'application/pdf' }];
  }
  const refs = [...(reply.references ?? []), reply.messageId].filter((m): m is string => !!m);
  const subject = /^re:/i.test(reply.subject ?? '') ? reply.subject! : `Re: ${reply.subject ?? ''}`.trim();
  const transport = transportFor(account);
  try {
    const info = await transport.sendMail({
      from: { name: account.displayName || 'Ahmed | VELOX', address: account.address },
      to: reply.fromAddress,
      subject,
      text: bodyText,
      attachments,
      ...(reply.messageId ? { inReplyTo: reply.messageId, references: refs } : {}),
    });
    reply.responses.push({ bodyText, sentAt: new Date(), messageId: info.messageId, withEstimate: !!attachments });
    reply.handled = true;
    await reply.save();
    if (attachments && reply.prospectId) await Prospect.updateOne({ _id: reply.prospectId }, { $set: { estimateSentAt: new Date() } });
    return { ok: true };
  } finally {
    transport.close();
  }
}
