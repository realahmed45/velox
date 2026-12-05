import { randomUUID } from 'node:crypto';
import { SEND_RULES } from '../config/index';
import {
  Business,
  Campaign,
  Client,
  EmailAccount,
  getSettings,
  InboundReply,
  OutboundEmail,
  Prospect,
  type CampaignDoc,
  type EmailAccountDoc,
  type OutboundEmailDoc,
  type ProspectDoc,
} from '../models/index';
import { errorMessage } from '../scanner/http';
import { dailyLimitFor, isAuthOrLimitError, pauseAccount, transportFor } from './accounts';
import { isSuppressed } from './leads';
import { addBusinessDays, isWithinSendWindow, nextWindowStart, startOfDayIn, windowEnd, zonedParts } from './time';
import { complianceFooter, unsubscribeUrl, writeFirstEmail, writeFollowUp, type EmailContext } from './writer';

type Progress = (message: string) => void | Promise<void>;

const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|aol|btinternet|proton|protonmail|msn)\./i;
const STOPPED: ProspectDoc['status'][] = ['replied', 'interested', 'not_interested', 'unsubscribed', 'bounced', 'converted', 'skipped'];
const randomGapMs = () => (SEND_RULES.minGapMinutes + Math.random() * (SEND_RULES.maxGapMinutes - SEND_RULES.minGapMinutes)) * 60_000;

function contextFor(prospect: ProspectDoc, business: { name: string }, campaign: CampaignDoc): EmailContext {
  return {
    businessName: business.name,
    niche: campaign.niche,
    city: campaign.city,
    exampleQuery: prospect.exampleQuery || `What is the best ${campaign.niche} in ${campaign.city}?`,
    mentions: prospect.mentions ?? 0,
    total: prospect.total ?? 0,
    topCompetitors: prospect.topCompetitors ?? [],
  };
}

/**
 * The "never send" rules (Section 8.4). Checked when queueing AND again at the moment of sending.
 * Returns a reason string when the email must not go out.
 */
export async function blockReason(
  toAddress: string,
  prospect: Pick<ProspectDoc, '_id' | 'status' | 'businessId'>,
  step: number,
): Promise<string | null> {
  const to = toAddress.toLowerCase();
  const domain = to.split('@')[1] ?? '';
  if (STOPPED.includes(prospect.status)) return `prospect is ${prospect.status}`;
  if (await isSuppressed(to)) return 'suppressed';
  if (await Client.exists({ $or: [{ email: to }, { businessId: prospect.businessId }] })) return 'existing client';
  if (step === 0) {
    const since = new Date(Date.now() - SEND_RULES.recontactDays * 864e5);
    if (await OutboundEmail.exists({ toAddress: to, status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: since } })) {
      return `already contacted in the last ${SEND_RULES.recontactDays} days`;
    }
  }
  if (domain && !FREE_MAIL.test(domain)) {
    const since = new Date(Date.now() - SEND_RULES.sameDomainDays * 864e5);
    const other = await OutboundEmail.exists({
      toDomain: domain,
      prospectId: { $ne: prospect._id },
      status: { $in: ['sent', 'bounced'] },
      sentAt: { $gte: since },
    });
    if (other) return `another email went to ${domain} in the last ${SEND_RULES.sameDomainDays} days`;
  }
  return null;
}

/** Job outreach.queue — write + schedule first emails for qualified prospects (Section 8.1 step 3). */
export async function queueCampaign(campaignId: string, progress?: Progress) {
  const campaign = (await Campaign.findById(campaignId).lean()) as CampaignDoc | null;
  if (!campaign) throw new Error('Campaign not found');
  const settings = await getSettings();
  const accounts = await EmailAccount.find({ status: 'active' }).lean();
  if (!accounts.length) throw new Error('No active email accounts. Add one in Admin → Email accounts first.');

  const startHour = settings.sendWindowStartHour ?? SEND_RULES.windowStartHour;
  const endHour = settings.sendWindowEndHour ?? SEND_RULES.windowEndHour;
  const capacity = accounts.reduce((sum, a) => sum + dailyLimitFor(a.startedAt), 0);
  const perDay = Math.max(1, Math.min(campaign.dailyLimit ?? capacity, capacity));
  const gapMs = Math.max(3 * 60_000, ((endHour - startHour) * 3600_000) / perDay);

  const prospects = await Prospect.find({ campaignId, status: 'qualified' }).sort({ score: 1, createdAt: 1 }).limit(perDay * 5).lean();
  if (!prospects.length) return { queued: 0, skipped: 0, note: 'No qualified prospects to queue' };

  // Start after anything already waiting, so several campaigns share the day's capacity.
  const lastScheduled = await OutboundEmail.findOne({ status: 'scheduled', step: 0 }).sort({ scheduledFor: -1 }).lean();
  let t = nextWindowStart(new Date(Math.max(Date.now() + 60_000, (lastScheduled?.scheduledFor?.getTime() ?? 0) + gapMs)), campaign.timezone, startHour, endHour);
  let dayKey = zonedParts(t, campaign.timezone).dateKey;
  const dayStart = startOfDayIn(campaign.timezone, t);
  let dayCount = await OutboundEmail.countDocuments({
    step: 0,
    status: { $in: ['scheduled', 'sending', 'sent'] },
    scheduledFor: { $gte: dayStart, $lt: new Date(dayStart.getTime() + 864e5) },
  });

  let queued = 0;
  let skipped = 0;
  for (const [i, prospect] of prospects.entries()) {
    await progress?.(`Writing email ${i + 1} of ${prospects.length}`);
    const business = await Business.findById(prospect.businessId).lean();
    const reason = !business ? 'business missing' : !prospect.email ? 'no email' : await blockReason(prospect.email, prospect, 0);
    if (reason || !business) {
      await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'skipped', skipReason: reason ?? 'business missing' } });
      skipped++;
      continue;
    }

    const draft = await writeFirstEmail(contextFor(prospect as ProspectDoc, business, campaign));

    // Roll over to the next business day's window when today's is over or full.
    if (!isWithinSendWindow(t, campaign.timezone, startHour, endHour)) {
      t = nextWindowStart(t, campaign.timezone, startHour, endHour);
    } else if (dayCount >= perDay) {
      t = nextWindowStart(windowEnd(t, campaign.timezone, endHour), campaign.timezone, startHour, endHour);
    }
    const key = zonedParts(t, campaign.timezone).dateKey;
    if (key !== dayKey) {
      dayKey = key;
      dayCount = 0;
    }

    await OutboundEmail.create({
      prospectId: prospect._id,
      step: 0,
      toAddress: prospect.email,
      toDomain: prospect.email.split('@')[1] ?? '',
      subject: draft.subject,
      bodyText: draft.body + complianceFooter(String(prospect._id)),
      status: 'scheduled',
      scheduledFor: t,
    });
    await Prospect.updateOne({ _id: prospect._id }, { $set: { status: 'queued' } });
    queued++;
    dayCount++;
    t = new Date(t.getTime() + gapMs * (0.8 + Math.random() * 0.4));
  }
  await Campaign.updateOne({ _id: campaign._id }, { $set: { lastQueuedAt: new Date() } });
  return { queued, skipped, perDay };
}

async function cancelEmail(email: OutboundEmailDoc, reason: string, skipProspect: boolean): Promise<void> {
  await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'cancelled', error: reason } });
  if (skipProspect) await Prospect.updateOne({ _id: email.prospectId, status: 'queued' }, { $set: { status: 'skipped', skipReason: reason } });
}

/** Cancels everything still waiting for a prospect (called when they reply, bounce or unsubscribe). */
export async function cancelPending(prospectId: unknown, reason: string): Promise<void> {
  await OutboundEmail.updateMany({ prospectId, status: 'scheduled' }, { $set: { status: 'cancelled', error: reason } });
}

/**
 * Job outreach.send (every minute) — sends due emails while enforcing every rule in Section 8.4:
 * kill switch, send window in the campaign timezone, ramp-up + hard cap, 8–15 min spacing per account,
 * round-robin rotation, suppression / client / 90-day / same-domain rules, auto-pause on SMTP auth errors.
 */
export async function processSendQueue(now = new Date()) {
  const settings = await getSettings();
  if (settings.pauseAllSending) return { sent: 0, note: 'Sending is paused (kill switch)' };
  const startHour = settings.sendWindowStartHour ?? SEND_RULES.windowStartHour;
  const endHour = settings.sendWindowEndHour ?? SEND_RULES.windowEndHour;

  const accounts = (await EmailAccount.find({ status: 'active' }).lean()) as EmailAccountDoc[];
  const since24h = new Date(now.getTime() - 864e5);
  const available: EmailAccountDoc[] = [];
  for (const a of accounts) {
    if (a.nextSendAt && a.nextSendAt > now) continue; // 8–15 minute spacing
    const sent24h = await OutboundEmail.countDocuments({ emailAccountId: a._id, status: { $in: ['sent', 'bounced'] }, sentAt: { $gte: since24h } });
    if (sent24h >= dailyLimitFor(a.startedAt, now)) continue; // ramp-up / hard cap (rolling 24h)
    available.push(a);
  }
  // Round-robin: least recently used account first.
  available.sort((a, b) => (a.lastSentAt?.getTime() ?? 0) - (b.lastSentAt?.getTime() ?? 0));
  if (!available.length) return { sent: 0, note: 'No account is free to send right now' };

  const due = (await OutboundEmail.find({ status: 'scheduled', scheduledFor: { $lte: now } }).sort({ scheduledFor: 1 }).limit(60).lean()) as OutboundEmailDoc[];
  let sent = 0;
  let cancelled = 0;

  for (const email of due) {
    if (!available.length) break;
    const prospect = (await Prospect.findById(email.prospectId).lean()) as ProspectDoc | null;
    const campaign = prospect ? ((await Campaign.findById(prospect.campaignId).lean()) as CampaignDoc | null) : null;
    if (!prospect || !campaign) {
      await cancelEmail(email, 'prospect or campaign no longer exists', false);
      cancelled++;
      continue;
    }
    if (!isWithinSendWindow(now, campaign.timezone, startHour, endHour)) continue; // Mon–Fri 9–17, recipient's time

    const reason = await blockReason(email.toAddress, prospect, email.step ?? 0);
    if (reason) {
      await cancelEmail(email, `blocked: ${reason}`, email.step === 0);
      cancelled++;
      continue;
    }

    // Follow-ups must go from the account that owns the thread; first emails rotate.
    let idx = 0;
    if ((email.step ?? 0) > 0) {
      const owner = String(email.emailAccountId ?? prospect.emailAccountId ?? '');
      idx = available.findIndex((a) => String(a._id) === owner);
      if (idx === -1) continue; // owner is busy, paused or at its limit: wait
    }
    const account = available[idx];

    // Atomic claim so an email can never be sent twice.
    const claimed = await OutboundEmail.findOneAndUpdate({ _id: email._id, status: 'scheduled' }, { $set: { status: 'sending', emailAccountId: account._id } });
    if (!claimed) continue;

    let previous: OutboundEmailDoc[] = [];
    if ((email.step ?? 0) > 0) {
      previous = (await OutboundEmail.find({ prospectId: prospect._id, status: 'sent' }).sort({ sentAt: 1 }).lean()) as OutboundEmailDoc[];
    }
    const refs = previous.map((p) => p.messageId).filter((m): m is string => !!m);
    const messageId = `<${randomUUID()}@${account.address.split('@')[1]}>`;
    const transport = transportFor(account);
    try {
      const info = await transport.sendMail({
        from: { name: account.displayName || 'VELOX', address: account.address },
        to: email.toAddress,
        subject: email.subject,
        text: email.bodyText, // plain text only: no HTML, no tracking pixel, no shortened links
        messageId,
        ...(refs.length ? { inReplyTo: refs[refs.length - 1], references: refs } : {}),
        headers: {
          'List-Unsubscribe': `<${unsubscribeUrl(String(prospect._id))}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      const sentAt = new Date();
      const finalId = info.messageId || messageId;
      await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'sent', sentAt, messageId: finalId, threadKey: refs[0] ?? finalId, error: null } });
      await EmailAccount.updateOne({ _id: account._id }, { $inc: { sentToday: 1 }, $set: { lastSentAt: sentAt, nextSendAt: new Date(sentAt.getTime() + randomGapMs()) } });
      await Prospect.updateOne(
        { _id: prospect._id },
        {
          $set: { status: (email.step ?? 0) > 0 ? 'followed_up' : 'contacted', lastContactAt: sentAt, emailAccountId: account._id, followUpCount: email.step ?? 0 },
        },
      );
      sent++;
    } catch (err) {
      if (isAuthOrLimitError(err)) {
        // Any SMTP auth / limit error pauses the account; the email goes back in the queue.
        await pauseAccount(account._id, `SMTP error: ${errorMessage(err)}`, 'error');
        await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'scheduled', ...(email.step === 0 ? { emailAccountId: null } : {}) } });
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

/** Job outreach.followups (hourly) — step 1 after 3 business days of silence, step 2 after 5 more. */
export async function scheduleFollowUps(now = new Date()) {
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
    if (await InboundReply.exists({ prospectId: prospect._id, classification: { $nin: ['out_of_office', 'bounce'] } })) continue;
    const sentEmails = (await OutboundEmail.find({ prospectId: prospect._id, status: 'sent' }).sort({ sentAt: 1 }).lean()) as OutboundEmailDoc[];
    const last = sentEmails[sentEmails.length - 1];
    const first = sentEmails[0];
    if (!last?.sentAt || !first) continue;
    const step = ((last.step ?? 0) + 1) as 1 | 2;
    if (step > SEND_RULES.maxFollowUps) continue;

    const campaign = (await Campaign.findById(prospect.campaignId).lean()) as CampaignDoc | null;
    const business = await Business.findById(prospect.businessId).lean();
    if (!campaign || !business || !campaign.active) continue;
    const dueAt = addBusinessDays(last.sentAt, SEND_RULES.followUpBusinessDays[step - 1], campaign.timezone);
    if (dueAt > now) continue;
    if (await blockReason(last.toAddress, prospect, step)) continue;

    const draft = await writeFollowUp(contextFor(prospect, business, campaign), step, first.bodyText);
    await OutboundEmail.create({
      prospectId: prospect._id,
      emailAccountId: last.emailAccountId,
      step,
      toAddress: last.toAddress,
      toDomain: last.toDomain,
      subject: first.subject, // same subject keeps the thread together; no fake "Re:"
      bodyText: draft.body + complianceFooter(String(prospect._id)),
      threadKey: first.threadKey ?? first.messageId,
      status: 'scheduled',
      scheduledFor: now,
    });
    scheduled++;
  }
  return { scheduled, checked: prospects.length };
}

/** Admin Inbox → reply box: sends a manual reply through the same account, in the same thread. */
export async function sendManualReply(replyId: string, bodyText: string) {
  const reply = await InboundReply.findById(replyId);
  if (!reply) throw new Error('Reply not found');
  if (!reply.fromAddress) throw new Error('This message has no sender address to reply to');
  const account = (await EmailAccount.findById(reply.emailAccountId).lean()) as EmailAccountDoc | null;
  if (!account) throw new Error('The email account for this thread no longer exists');
  const refs = [...(reply.references ?? []), reply.messageId].filter((m): m is string => !!m);
  const subject = /^re:/i.test(reply.subject ?? '') ? reply.subject! : `Re: ${reply.subject ?? ''}`.trim();
  const transport = transportFor(account);
  try {
    const info = await transport.sendMail({
      from: { name: account.displayName || 'VELOX', address: account.address },
      to: reply.fromAddress,
      subject,
      text: bodyText,
      ...(reply.messageId ? { inReplyTo: reply.messageId, references: refs } : {}),
    });
    reply.responses.push({ bodyText, sentAt: new Date(), messageId: info.messageId });
    reply.handled = true;
    await reply.save();
    return { ok: true };
  } finally {
    transport.close();
  }
}

/** Job accounts.resetDaily — resets the display counter. (Limits are enforced on a rolling 24h count.) */
export async function resetDailyCounters() {
  const res = await EmailAccount.updateMany({}, { $set: { sentToday: 0 } });
  return { reset: res.modifiedCount };
}
