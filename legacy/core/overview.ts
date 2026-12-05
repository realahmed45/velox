// What the admin sees about outreach at a glance: where each campaign is, and what to do today.
import { SEND_RULES } from '../config/index';
import { adminTimezone, env, isMock } from '../env';
import { Campaign, Client, EmailAccount, getSettings, InboundReply, Job, OutboundEmail, Prospect, Task, type CampaignDoc } from '../models/index';
import { getSpendToday } from '../scanner/spend';
import { dailyLimitFor } from './accounts';
import { addBusinessDays, zonedParts } from './time';

export type CampaignStage = 'not_started' | 'scanning' | 'sending' | 'following_up' | 'finished' | 'off';

export interface CampaignProgress {
  id: string;
  name: string;
  active: boolean;
  stage: CampaignStage;
  stageLabel: string;
  /** Who moves it forward: the worker (Autopilot) or you. */
  handledBy: 'autopilot' | 'manual' | 'nobody';
  /** One plain sentence: what happens next and who does it. */
  next: string;
  found: number;
  qualified: number; // ever qualified = everyone we decided to email
  waiting: number; // qualified or queued, first email not sent yet
  emailed: number;
  awaitingFollowUp: number;
  replies: number;
  interested: number;
  /** "Day 4 of about 11" once the first email has gone out. */
  day: number | null;
  expectedDays: number | null;
  expectedEnd: Date | null;
}

export interface Recommendation {
  level: 'do' | 'warn' | 'info';
  title: string;
  detail: string;
  href?: string;
  action?: string;
}

/** A campaign's working life after its first email: both follow-up gaps plus a little slack for replies. */
const FOLLOW_UP_SPAN = SEND_RULES.followUpBusinessDays.reduce((a, b) => a + b, 0);
/** Used until there is history: how many emailable prospects one city + niche search usually yields. */
const DEFAULT_QUALIFIED_PER_CAMPAIGN = 12;

const STAGE_LABEL: Record<CampaignStage, string> = {
  not_started: 'Not started',
  scanning: 'Leads found, waiting for scan',
  sending: 'Sending first emails',
  following_up: 'Following up',
  finished: 'Finished',
  off: 'Switched off',
};

function businessDaysBetween(from: Date, to: Date): number {
  let n = 0;
  for (let d = new Date(from); d < to; d = new Date(d.getTime() + 864e5)) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}

export async function campaignProgress(): Promise<{ campaigns: CampaignProgress[]; capacityPerDay: number; autopilot: boolean }> {
  const [settings, campaigns, counts, accounts] = await Promise.all([
    getSettings(),
    Campaign.find({}).sort({ active: -1, createdAt: -1 }).lean() as Promise<CampaignDoc[]>,
    Prospect.aggregate<{ _id: { c: unknown; s: string }; n: number; fu: number }>([
      { $group: { _id: { c: '$campaignId', s: '$status' }, n: { $sum: 1 }, fu: { $sum: { $cond: [{ $lt: ['$followUpCount', SEND_RULES.maxFollowUps] }, 1, 0] } } } },
    ]),
    EmailAccount.find({ status: 'active' }).select('startedAt').lean(),
  ]);
  const capacityPerDay = accounts.reduce((sum, a) => sum + dailyLimitFor(a.startedAt), 0);
  const autopilot = !!settings.autopilot;

  const out: CampaignProgress[] = [];
  for (const c of campaigns) {
    const id = String(c._id);
    const mine = counts.filter((x) => String(x._id.c) === id);
    const n = (...statuses: string[]) => mine.filter((x) => statuses.includes(x._id.s)).reduce((s, x) => s + x.n, 0);
    const found = mine.reduce((s, x) => s + x.n, 0);
    const fresh = n('new', 'scanned');
    const waiting = n('qualified', 'queued');
    const emailed = n('contacted', 'followed_up', 'replied', 'interested', 'not_interested', 'unsubscribed', 'bounced', 'converted');
    const awaitingFollowUp = mine.filter((x) => ['contacted', 'followed_up'].includes(x._id.s)).reduce((s, x) => s + x.fu, 0);
    // Everyone still in the sequence whose last email has not had time for a reply yet counts as "in progress".
    const inSequence = n('contacted', 'followed_up');

    const prospectIds = found ? await Prospect.find({ campaignId: c._id }).distinct('_id') : [];
    const [firstSent, lastFirstSent, lastSent] = prospectIds.length
      ? await Promise.all([
          OutboundEmail.findOne({ prospectId: { $in: prospectIds }, status: 'sent' }).sort({ sentAt: 1 }).select('sentAt').lean(),
          OutboundEmail.findOne({ prospectId: { $in: prospectIds }, status: 'sent', step: 0 }).sort({ sentAt: -1 }).select('sentAt').lean(),
          OutboundEmail.findOne({ prospectId: { $in: prospectIds }, status: 'sent' }).sort({ sentAt: -1 }).select('sentAt').lean(),
        ])
      : [null, null, null];

    // After the last email, give replies three business days before calling the campaign finished.
    const quiet = !lastSent?.sentAt || addBusinessDays(lastSent.sentAt, 3, c.timezone) < new Date();
    let stage: CampaignStage;
    if (!c.active) stage = 'off';
    else if (!c.lastFoundAt && !found) stage = 'not_started';
    else if (fresh > 0 && !waiting && !emailed) stage = 'scanning';
    else if (waiting > 0) stage = 'sending';
    else if (awaitingFollowUp > 0 || (inSequence > 0 && !quiet)) stage = 'following_up';
    else if (fresh > 0) stage = 'scanning';
    else stage = 'finished';

    const handledBy = !c.active ? 'nobody' : autopilot ? 'autopilot' : 'manual';
    const who = autopilot ? 'Autopilot will' : 'You need to';
    const perDay = Math.max(1, Math.min(c.dailyLimit ?? capacityPerDay, capacityPerDay || 1));
    let next = '';
    if (stage === 'off') next = 'Nothing happens while the campaign is switched off.';
    else if (stage === 'not_started') next = autopilot ? 'Autopilot will find leads on its next weekday run (every 3 hours).' : 'Press Find leads on the Today page, or switch Autopilot on.';
    else if (stage === 'scanning') next = `${who} scan ${fresh} new ${fresh === 1 ? 'lead' : 'leads'}${autopilot ? ' on its next run' : ' (Scan leads on the Today page)'}.`;
    else if (stage === 'sending')
      next = capacityPerDay
        ? `${waiting} ${waiting === 1 ? 'business is' : 'businesses are'} waiting for a first email, at up to ${perDay} a day: about ${Math.ceil(waiting / perDay)} more sending ${Math.ceil(waiting / perDay) === 1 ? 'day' : 'days'}.${autopilot ? '' : ' Press Start sending on the Today page if they are not queued yet.'}`
        : `${waiting} businesses are waiting, but no Gmail account is active, so nothing can be sent.`;
    else if (stage === 'following_up') next = 'First emails are out. Follow-ups go automatically 3 business days later, then 5 more. Nothing to do except answer replies.';
    else next = found ? 'Everyone has been emailed and followed up. Switch this campaign off and start a new city or niche.' : 'The search found no businesses. Check the niche and city spelling, or switch it off.';

    let day: number | null = null;
    let expectedDays: number | null = null;
    let expectedEnd: Date | null = null;
    if (firstSent?.sentAt) {
      const sendDaysLeft = capacityPerDay ? Math.ceil(waiting / perDay) : 0;
      const lastFirst = waiting > 0 ? addBusinessDays(new Date(), sendDaysLeft, c.timezone) : (lastFirstSent?.sentAt ?? firstSent.sentAt);
      expectedEnd = addBusinessDays(lastFirst, FOLLOW_UP_SPAN + 3, c.timezone);
      day = businessDaysBetween(firstSent.sentAt, new Date()) || 1;
      expectedDays = Math.max(day, businessDaysBetween(firstSent.sentAt, expectedEnd));
    }

    out.push({
      id,
      name: c.name,
      active: c.active,
      stage,
      stageLabel: STAGE_LABEL[stage],
      handledBy,
      next,
      found,
      qualified: waiting + emailed,
      waiting,
      emailed,
      awaitingFollowUp,
      replies: n('replied', 'interested', 'not_interested'),
      interested: n('interested', 'converted'),
      day,
      expectedDays,
      expectedEnd,
    });
  }
  return { campaigns: out, capacityPerDay, autopilot };
}

/** The "Recommended for today" list on the admin Today page, most urgent first. */
export async function todayRecommendations(): Promise<Recommendation[]> {
  const [{ campaigns, capacityPerDay, autopilot }, settings, spend] = await Promise.all([campaignProgress(), getSettings(), getSpendToday()]);
  const now = new Date();
  const since24h = new Date(now.getTime() - 864e5);
  const [needReply, allAccounts, pausedAccounts, failedJobs, overdueTasks, dueSoonTasks, stuckOnboarding, sentToday] = await Promise.all([
    InboundReply.countDocuments({ handled: false, classification: { $in: ['interested', 'question'] } }),
    EmailAccount.countDocuments({}),
    EmailAccount.find({ status: { $ne: 'active' } }).select('address pausedReason').lean(),
    Job.countDocuments({ status: 'failed', updatedAt: { $gte: since24h } }),
    Task.countDocuments({ status: { $in: ['todo', 'in_progress'] }, dueDate: { $lt: now } }),
    Task.countDocuments({ status: { $in: ['todo', 'in_progress'] }, dueDate: { $gte: now, $lt: new Date(now.getTime() + 3 * 864e5) } }),
    Client.countDocuments({ status: 'onboarding', onboardingCompletedAt: null, startedAt: { $lt: new Date(now.getTime() - 2 * 864e5) } }),
    OutboundEmail.countDocuments({ status: 'sent', sentAt: { $gte: since24h } }),
  ]);
  const recs: Recommendation[] = [];
  const active = campaigns.filter((c) => c.active);

  if (isMock()) recs.push({ level: 'warn', title: 'Test mode is on', detail: 'SCAN_MOCK=1 is set: AI answers are fake and no outreach email is really sent. Remove it before doing real business.', href: '/admin/setup', action: 'Setup check' });
  if (settings.pauseAllSending) recs.push({ level: 'warn', title: 'All sending is paused', detail: 'The kill switch is on, so no outreach email leaves any account. Switch it off above when you are ready.' });

  if (needReply) {
    recs.push({ level: 'do', title: `Reply to ${needReply} ${needReply === 1 ? 'prospect' : 'prospects'}`, detail: 'They replied with interest or a question. A reply within a few hours is what wins the client: open each one and press Send their report.', href: '/admin/inbox?handled=no', action: 'Open inbox' });
  }
  if (overdueTasks) {
    recs.push({ level: 'do', title: `${overdueTasks} client ${overdueTasks === 1 ? 'task is' : 'tasks are'} overdue`, detail: 'Paying clients come first. Do the task, add the proof link and mark it done.', href: '/admin/clients', action: 'Open clients' });
  } else if (dueSoonTasks) {
    recs.push({ level: 'do', title: `${dueSoonTasks} client ${dueSoonTasks === 1 ? 'task is' : 'tasks are'} due in the next 3 days`, detail: 'Work through them now so nothing goes overdue.', href: '/admin/clients', action: 'Open clients' });
  }
  if (stuckOnboarding) {
    recs.push({ level: 'do', title: `${stuckOnboarding} paid ${stuckOnboarding === 1 ? 'client has' : 'clients have'} not filled in onboarding`, detail: 'They paid more than two days ago. Message them, or fill in their details yourself on the client page.', href: '/admin/clients', action: 'Open clients' });
  }

  for (const a of pausedAccounts) {
    recs.push({ level: 'warn', title: `${a.address} is paused`, detail: `${a.pausedReason || 'It was paused.'} It sends nothing until you resume it.`, href: '/admin/accounts', action: 'Email accounts' });
  }
  if (!allAccounts) {
    recs.push({ level: 'do', title: 'Add your Gmail sending accounts', detail: 'No account has been added, so outreach cannot send anything.', href: '/admin/accounts', action: 'Email accounts' });
  }
  if (!env('GOOGLE_PLACES_API_KEY') || !env('BUSINESS_POSTAL_ADDRESS') || !env('GEMINI_API_KEY')) {
    recs.push({ level: 'warn', title: 'Setup is not complete', detail: 'A key that outreach needs is missing. Run the setup check to see which.', href: '/admin/setup', action: 'Setup check' });
  }
  if (spend.capReached) {
    recs.push({ level: 'warn', title: 'Daily scan budget is used up', detail: `Outreach scans have stopped for today at $${spend.capUsd}. They resume tomorrow, or raise the cap in Settings.`, href: '/admin/settings', action: 'Settings' });
  }
  if (failedJobs) recs.push({ level: 'warn', title: `${failedJobs} background ${failedJobs === 1 ? 'job' : 'jobs'} failed in the last 24 hours`, detail: 'See the live jobs table below for the error message.' });

  // ── Campaign pipeline ─────────────────────────────────────────────────────────────────────────
  if (!active.length) {
    recs.push({ level: 'do', title: 'Create a campaign', detail: 'A campaign is one niche in one city (for example dentists in Leeds). Nothing is found or sent until one is active.', href: '/admin/campaigns', action: 'Campaigns' });
  } else if (!autopilot) {
    const manual = active.filter((c) => ['not_started', 'scanning'].includes(c.stage) || (c.stage === 'sending' && c.waiting > 0));
    recs.push({
      level: manual.length ? 'do' : 'info',
      title: 'Autopilot is off',
      detail: manual.length
        ? `${manual.length} ${manual.length === 1 ? 'campaign is' : 'campaigns are'} waiting for you to press Find leads, Scan leads or Start sending. Switch Autopilot on above and the worker does it every weekday.`
        : 'New leads are only found when you press the buttons. Switch it on to have the worker do it every weekday.',
    });
  }

  for (const c of active.filter((c) => c.stage === 'finished')) {
    recs.push({ level: 'do', title: `"${c.name}" is finished`, detail: c.found ? `All ${c.emailed} businesses were emailed and followed up (${c.interested} interested). Switch it off and start the next city or niche.` : 'Its search found no businesses. Check the spelling or switch it off.', href: '/admin/campaigns', action: 'Campaigns' });
  }

  if (capacityPerDay > 0 && active.length) {
    const backlog = active.reduce((s, c) => s + c.waiting, 0);
    const scanned = campaigns.filter((c) => c.qualified > 0);
    const perCampaign = scanned.length ? Math.max(3, Math.round(scanned.reduce((s, c) => s + c.qualified, 0) / scanned.length)) : DEFAULT_QUALIFIED_PER_CAMPAIGN;
    const pendingSearch = active.filter((c) => ['not_started', 'scanning'].includes(c.stage)).length;
    const want = capacityPerDay * 2; // keep two sending days of work in hand
    const have = backlog + pendingSearch * perCampaign;
    if (have < want) {
      const add = Math.max(1, Math.ceil((want - have) / perCampaign));
      recs.push({
        level: 'do',
        title: `Add ${add} new ${add === 1 ? 'campaign' : 'campaigns'}`,
        detail: `Your accounts can send ${capacityPerDay} emails a day, but only ${backlog} ${backlog === 1 ? 'business is' : 'businesses are'} waiting for a first email. One campaign gives about ${perCampaign} emailable businesses${scanned.length ? ' (your average so far)' : ' (a typical figure until you have history)'}. Pick a new city, or a new niche in the same city.`,
        href: '/admin/campaigns',
        action: 'Campaigns',
      });
    } else {
      recs.push({ level: 'info', title: 'Enough leads in hand', detail: `${backlog} businesses are waiting for a first email and you can send ${capacityPerDay} a day: about ${Math.ceil(backlog / capacityPerDay)} sending days of work. No new campaign needed today.` });
    }
  }

  const weekday = zonedParts(now, adminTimezone()).weekday;
  if (weekday === 0 || weekday === 6) recs.push({ level: 'info', title: 'Weekend: nothing is sent today', detail: 'Emails only go out Monday to Friday, 9 to 5 in each campaign’s timezone. Replies are still read.' });
  else if (capacityPerDay > 0) recs.push({ level: 'info', title: `Sending today: ${sentToday} of ${capacityPerDay}`, detail: 'Counted over the last 24 hours across all active accounts. Follow-ups use the same allowance as first emails.' });

  if (!recs.some((r) => r.level === 'do')) recs.unshift({ level: 'info', title: 'Nothing needs you right now', detail: 'The system is working on its own. Check the inbox again later today.' });
  const order = { warn: 0, do: 1, info: 2 } as const;
  return recs.sort((a, b) => order[a.level] - order[b.level]);
}
