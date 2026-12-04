import { PLANS, type PaidPlanId } from '../config/pricing';
import { templatesForPlan, DELIVERY_RULES } from '../config/tasks';
import { randomToken, sha256 } from '../crypto';
import { button, esc, layout, notifyAdmin, sendEmail } from '../email/resend';
import { adminEmail, appUrl, env } from '../env';
import { Business, Client, Lead, Prospect, Report, Scan, Task, User, type BusinessDoc, type ClientDoc } from '../models/index';
import { suppress } from '../outreach/leads';
import { enqueue } from '../queue';
import { normalizeDomain, normalizeName } from '../scanner/match';
import { createScan } from '../scanner/run';
import { planForProduct } from './creem';

// ── Magic links ─────────────────────────────────────────────────────────────

/** Stores a hashed one-time token on the user and returns the login URL. Default validity: 15 minutes. */
export async function createMagicLink(email: string, ttlMinutes = 15): Promise<string | null> {
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (!user) return null;
  const token = randomToken();
  user.magicLinkTokenHash = sha256(token);
  user.magicLinkExpiresAt = new Date(Date.now() + ttlMinutes * 60_000);
  await user.save();
  return `${appUrl()}/portal/verify?token=${token}&email=${encodeURIComponent(user.email)}`;
}

export async function sendMagicLink(email: string): Promise<void> {
  const link = await createMagicLink(email);
  if (!link) return; // never reveal whether an address has an account
  await sendEmail({
    to: email,
    subject: 'Your VELOX portal login link',
    html: layout('Log in to your VELOX portal', `<p>Click the button to log in. The link works once and expires in 15 minutes.</p>${button('Log in', link)}<p style="color:#777;font-size:13px">If you did not ask for this, you can ignore this email.</p>`),
  });
}

/** Verifies and consumes a magic-link token. */
export async function consumeMagicLink(email: string, token: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim() });
  if (!user?.magicLinkTokenHash || !user.magicLinkExpiresAt) return null;
  if (user.magicLinkExpiresAt < new Date() || user.magicLinkTokenHash !== sha256(token)) return null;
  user.magicLinkTokenHash = undefined;
  user.magicLinkExpiresAt = undefined;
  user.lastLoginAt = new Date();
  await user.save();
  return { userId: String(user._id), email: user.email, role: user.role, clientId: user.clientId ? String(user.clientId) : null };
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export async function createTasksForClient(client: Pick<ClientDoc, '_id' | 'plan' | 'startedAt'>): Promise<number> {
  const start = client.startedAt ?? new Date();
  const existing = new Set((await Task.find({ clientId: client._id }).select('templateKey').lean()).map((t) => t.templateKey));
  const docs = templatesForPlan(client.plan as PaidPlanId)
    .filter((t) => !existing.has(t.key))
    .map((t, i) => ({
      clientId: client._id,
      templateKey: t.key,
      title: t.title,
      description: t.description,
      howTo: `${t.howTo}\n\n${DELIVERY_RULES}`,
      category: t.category,
      recurring: !!t.recurring,
      dueDate: new Date(start.getTime() + t.dueOffsetDays * 864e5),
      order: i,
    }));
  if (docs.length) await Task.insertMany(docs);
  return docs.length;
}

// ── Payments → clients ──────────────────────────────────────────────────────

interface CreemObject {
  id?: string;
  object?: string;
  status?: string;
  metadata?: Record<string, string> | null;
  product?: { id?: string } | string | null;
  customer?: { id?: string; email?: string; name?: string } | string | null;
  subscription?: { id?: string } | string | null;
}

const idOf = (v: { id?: string } | string | null | undefined) => (typeof v === 'string' ? v : v?.id) ?? '';

/** Creates (or re-activates) the client after a successful payment. Idempotent: webhooks can repeat. */
export async function activateClient(input: {
  email: string;
  name?: string;
  plan: PaidPlanId;
  creemCustomerId?: string;
  creemSubscriptionId?: string;
  businessId?: string;
}): Promise<{ client: ClientDoc; created: boolean }> {
  const email = input.email.toLowerCase().trim();
  let client = await Client.findOne({
    $or: [...(input.creemSubscriptionId ? [{ creemSubscriptionId: input.creemSubscriptionId }] : []), { email, plan: input.plan }],
  });
  let created = false;

  if (!client) {
    // An audit buyer who upgrades keeps the same client record.
    client = await Client.findOne({ email });
    if (client) {
      client.plan = input.plan;
      client.startedAt = new Date();
    }
  }
  if (!client) {
    created = true;
    let businessId = input.businessId;
    if (!businessId) {
      const lead = await Lead.findOne({ email }).sort({ createdAt: -1 }).lean();
      businessId = lead?.businessId ? String(lead.businessId) : undefined;
    }
    client = new Client({ email, plan: input.plan, contactName: input.name ?? '', businessId, status: 'onboarding', startedAt: new Date() });
  }
  if (input.name && !client.contactName) client.contactName = input.name;
  if (input.creemCustomerId) client.creemCustomerId = input.creemCustomerId;
  if (input.creemSubscriptionId) client.creemSubscriptionId = input.creemSubscriptionId;
  if (client.status === 'cancelled' || client.status === 'paused') client.status = client.onboardingCompletedAt ? 'active' : 'onboarding';
  client.cancelledAt = undefined;
  await client.save();

  await User.updateOne({ email }, { $set: { clientId: client._id }, $setOnInsert: { email, role: 'client' } }, { upsert: true });
  const newTasks = await createTasksForClient(client);
  await suppress(email, 'client'); // clients never receive outreach
  await Lead.updateMany({ email }, { $set: { status: 'won' } });
  if (client.businessId) await Prospect.updateMany({ businessId: client.businessId }, { $set: { status: 'converted' } });
  await Prospect.updateMany({ email }, { $set: { status: 'converted' } });

  if (created || newTasks > 0) {
    const link = await createMagicLink(email, 60 * 24 * 7); // welcome link is valid for 7 days
    const plan = PLANS[input.plan];
    await sendEmail({
      to: email,
      subject: `Welcome to VELOX — ${plan.name}`,
      html: layout(
        `Welcome to VELOX`,
        `<p>Thank you for choosing <strong>${esc(plan.name)}</strong>. Your client portal is ready.</p>
         <p><strong>Next step (5 minutes):</strong> fill in the short onboarding form so we can start. It asks for your locations, services, website and the questions your customers ask most.</p>
         ${link ? button('Open my portal and start onboarding', link) : ''}
         <p style="color:#777;font-size:13px">This link works once and is valid for 7 days. After that, go to ${esc(appUrl())}/portal and enter this email address to get a fresh link.</p>
         ${env('CAL_BOOKING_URL') ? `<p>Prefer to talk it through? <a href="${esc(env('CAL_BOOKING_URL'))}" style="color:#8a6d2f">Book a call</a>.</p>` : ''}`,
      ),
    }).catch((err) => console.error('[welcome email] failed:', err instanceof Error ? err.message : err));
    await notifyAdmin(`New paying client: ${email} (${plan.name})`, `<p><strong>${esc(email)}</strong> just bought <strong>${esc(plan.name)}</strong>.</p>${button('Open client', `${appUrl()}/admin/clients/${client._id}`)}`);
  }
  return { client: client.toObject() as ClientDoc, created };
}

/** Handles a verified Creem webhook event. Returns a short description for logging. */
export async function handleCreemEvent(event: { eventType?: string; object?: CreemObject }): Promise<string> {
  const type = event.eventType ?? '';
  const obj = event.object ?? {};
  const customer = typeof obj.customer === 'object' && obj.customer ? obj.customer : {};
  const customerId = idOf(obj.customer);
  const subscriptionId = type.startsWith('subscription.') ? (obj.id ?? '') : idOf(obj.subscription);
  const plan = planForProduct(idOf(obj.product)) ?? ((obj.metadata?.plan as PaidPlanId | undefined) && PLANS[obj.metadata!.plan as PaidPlanId] ? (obj.metadata!.plan as PaidPlanId) : null);

  const findClient = () =>
    Client.findOne({ $or: [...(subscriptionId ? [{ creemSubscriptionId: subscriptionId }] : []), ...(customerId ? [{ creemCustomerId: customerId }] : [])] });

  switch (type) {
    case 'checkout.completed':
    case 'subscription.active':
    case 'subscription.paid':
    case 'subscription.trialing': {
      if (!plan || plan === ('free' as string)) return `${type}: ignored (unknown product)`;
      if (!customer.email) {
        const existing = await findClient();
        if (!existing) return `${type}: ignored (no customer email)`;
        if (existing.status === 'paused' || existing.status === 'cancelled') {
          existing.status = existing.onboardingCompletedAt ? 'active' : 'onboarding';
          await existing.save();
        }
        return `${type}: client ${existing.email} confirmed`;
      }
      const { client, created } = await activateClient({
        email: customer.email,
        name: customer.name,
        plan,
        creemCustomerId: customerId || undefined,
        creemSubscriptionId: subscriptionId || undefined,
        businessId: obj.metadata?.businessId,
      });
      return `${type}: client ${client.email} ${created ? 'created' : 'updated'} (${plan})`;
    }
    case 'subscription.canceled':
    case 'subscription.expired': {
      const client = await findClient();
      if (!client) return `${type}: no matching client`;
      // "expired" may arrive late and does not by itself end a subscription that has since been paid.
      if (type === 'subscription.expired' && obj.status === 'active') return `${type}: ignored (subscription still active)`;
      client.status = 'cancelled';
      client.cancelledAt = new Date();
      await client.save();
      await notifyAdmin(`Subscription cancelled: ${client.email}`, `<p>${esc(client.email)} (${esc(client.plan)}) is now cancelled.</p>`);
      return `${type}: client ${client.email} cancelled`;
    }
    case 'subscription.past_due':
    case 'subscription.unpaid':
    case 'subscription.paused': {
      const client = await findClient();
      if (!client) return `${type}: no matching client`;
      client.status = 'paused';
      await client.save();
      await notifyAdmin(`Payment problem: ${client.email}`, `<p>${esc(client.email)}: Creem reported <strong>${esc(type)}</strong>. The client is paused until payment succeeds.</p>`);
      return `${type}: client ${client.email} paused`;
    }
    case 'refund.created':
    case 'dispute.created': {
      await notifyAdmin(`Creem ${type}`, `<p>Creem reported <strong>${esc(type)}</strong>${customer.email ? ` for ${esc(customer.email)}` : ''}. Check the Creem dashboard.</p>`);
      return `${type}: admin notified`;
    }
    default:
      return `${type}: ignored`;
  }
}

// ── Onboarding ──────────────────────────────────────────────────────────────

export interface OnboardingInput {
  businessName: string;
  contactName?: string;
  niche: string;
  locations: Array<{ city: string; address?: string }>;
  services: string[];
  websiteUrl: string;
  cmsType?: string;
  googleProfileAccess: boolean;
  customerQuestions: string[];
  knownCompetitors: string[];
  approvalContact?: string;
  notes?: string;
}

/** Saves the onboarding form, links / creates the Business, and kicks off the baseline audit scan. */
export async function submitOnboarding(clientId: string, input: OnboardingInput): Promise<ClientDoc> {
  const client = await Client.findById(clientId);
  if (!client) throw new Error('Client not found');
  const city = input.locations[0]?.city?.trim() ?? '';
  const domain = normalizeDomain(input.websiteUrl);
  const fields = {
    name: input.businessName.trim(),
    normalizedName: normalizeName(input.businessName),
    domain,
    website: input.websiteUrl.trim(),
    city,
    niche: input.niche.trim().toLowerCase(),
    address: input.locations[0]?.address ?? '',
  };

  let business = client.businessId ? await Business.findById(client.businessId) : null;
  if (!business && domain) business = await Business.findOne({ domain });
  if (business) {
    business.set(fields);
    await business.save();
  } else {
    business = await Business.create(fields);
  }

  const questions = input.customerQuestions.map((q) => q.trim()).filter(Boolean).slice(0, 10);
  client.set({
    businessId: business._id,
    contactName: input.contactName?.trim() || client.contactName,
    locations: input.locations.filter((l) => l.city?.trim()).slice(0, client.plan === 'growth' ? 3 : 1),
    services: input.services.map((s) => s.trim()).filter(Boolean),
    targetQueries: questions,
    onboarding: {
      businessName: input.businessName.trim(),
      websiteUrl: input.websiteUrl.trim(),
      cmsType: input.cmsType ?? '',
      googleProfileAccess: !!input.googleProfileAccess,
      customerQuestions: questions,
      knownCompetitors: input.knownCompetitors.map((c) => c.trim()).filter(Boolean),
      approvalContact: input.approvalContact ?? '',
      notes: input.notes ?? '',
    },
    onboardingCompletedAt: new Date(),
    status: client.status === 'onboarding' ? 'active' : client.status,
  });
  await client.save();

  // Task 1: baseline audit scan starts automatically.
  if (!(await Scan.exists({ businessId: business._id, type: 'audit' }))) {
    const scan = await createScan(business.toObject() as BusinessDoc, 'audit', { ownQueries: questions });
    await enqueue('scan.run', { scanId: String(scan._id), clientId: String(client._id) });
    await Task.updateOne({ clientId: client._id, templateKey: 'baseline-audit', status: 'todo' }, { $set: { status: 'in_progress' } });
  }
  await notifyAdmin(`Onboarding submitted: ${fields.name}`, `<p><strong>${esc(fields.name)}</strong> (${esc(client.email)}) completed onboarding. The baseline audit scan has started.</p>${button('Open client', `${appUrl()}/admin/clients/${client._id}`)}`);
  return client.toObject() as ClientDoc;
}

// ── Weekly re-scan + monthly reports ────────────────────────────────────────

/** Job clients.weeklyScan (Mondays 06:00 UTC) — queues a weekly scan for every active client. */
export async function queueWeeklyScans() {
  const clients = await Client.find({ status: 'active', plan: { $in: ['starter', 'growth'] }, businessId: { $ne: null } }).lean();
  let queued = 0;
  for (const client of clients) {
    const business = (await Business.findById(client.businessId).lean()) as BusinessDoc | null;
    if (!business?.niche || !business.city) continue;
    const scan = await createScan(business, 'weekly', { ownQueries: client.targetQueries ?? [] });
    await enqueue('scan.run', { scanId: String(scan._id), clientId: String(client._id) });
    queued++;
  }
  return { clients: clients.length, queued };
}

/** Called after a client scan finishes: alert the admin when the score drops 15+ points. */
export async function afterClientScan(clientId: string, newScore: number, previousScore: number | null | undefined) {
  const client = await Client.findById(clientId).lean();
  if (!client) return;
  if (typeof previousScore === 'number' && previousScore - newScore >= 15) {
    const business = await Business.findById(client.businessId).lean();
    await notifyAdmin(
      `Score drop: ${business?.name ?? client.email} ${previousScore} → ${newScore}`,
      `<p><strong>${esc(business?.name ?? client.email)}</strong> dropped from <strong>${previousScore}</strong> to <strong>${newScore}</strong> in the latest scan.</p>${button('Open client', `${appUrl()}/admin/clients/${client._id}`)}`,
    );
  }
}

/** Same day-of-month as the start date (clamped for short months). */
export function isMonthlyAnniversary(startedAt: Date, today = new Date()): boolean {
  const lastDay = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
  const target = Math.min(startedAt.getUTCDate(), lastDay);
  const monthsElapsed = (today.getUTCFullYear() - startedAt.getUTCFullYear()) * 12 + today.getUTCMonth() - startedAt.getUTCMonth();
  return today.getUTCDate() === target && monthsElapsed >= 1;
}

/** Job clients.monthlyReport (daily 07:00 UTC) — queues a report for each client whose anniversary is today. */
export async function queueDueMonthlyReports(today = new Date()) {
  const clients = await Client.find({ status: 'active', plan: { $in: ['starter', 'growth'] } }).lean();
  let queued = 0;
  for (const client of clients) {
    if (!client.startedAt || !isMonthlyAnniversary(client.startedAt, today)) continue;
    const recent = await Report.exists({ clientId: client._id, kind: 'monthly', createdAt: { $gte: new Date(today.getTime() - 20 * 864e5) } });
    if (recent) continue;
    await enqueue('report.monthly', { clientId: String(client._id) }, { unique: true });
    queued++;
  }
  return { checked: clients.length, queued };
}

export interface MonthlyReportData {
  client: ClientDoc;
  business: BusinessDoc | null;
  periodStart: Date;
  periodEnd: Date;
  scoreStart: number | null;
  scoreEnd: number | null;
  history: Array<{ date: Date; score: number }>;
  engines: Array<{ engine: string; mentions: number; total: number }>;
  competitors: Array<{ name: string; mentions: number }>;
  completed: Array<{ id: string; title: string; proofUrl?: string | null; completedAt?: Date | null }>;
  upcoming: Array<{ title: string; dueDate?: Date | null }>;
}

/** Everything the monthly PDF needs (Section 9.4). */
export async function buildMonthlyReportData(clientId: string, periodEnd = new Date()): Promise<MonthlyReportData> {
  const client = (await Client.findById(clientId).lean()) as ClientDoc | null;
  if (!client) throw new Error('Client not found');
  const lastReport = await Report.findOne({ clientId, kind: 'monthly' }).sort({ periodEnd: -1 }).lean();
  const periodStart = lastReport?.periodEnd ?? new Date(Math.max(client.startedAt?.getTime() ?? 0, periodEnd.getTime() - 31 * 864e5));
  const business = client.businessId ? ((await Business.findById(client.businessId).lean()) as BusinessDoc | null) : null;

  const scans = business
    ? await Scan.find({ businessId: business._id, status: 'done', type: { $in: ['audit', 'weekly', 'manual'] } }).sort({ createdAt: 1 }).lean()
    : [];
  const inPeriod = scans.filter((s) => s.createdAt >= periodStart && s.createdAt <= periodEnd);
  const before = scans.filter((s) => s.createdAt < periodStart);
  const first = before[before.length - 1] ?? inPeriod[0] ?? null;
  const latest = scans[scans.length - 1] ?? null;

  const engineMap = new Map<string, { mentions: number; total: number }>();
  for (const r of latest?.results ?? []) {
    if (r.error) continue;
    const e = engineMap.get(r.engine) ?? { mentions: 0, total: 0 };
    e.total++;
    if (r.targetMentioned) e.mentions++;
    engineMap.set(r.engine, e);
  }

  const tasks = await Task.find({ clientId }).sort({ order: 1 }).lean();
  return {
    client,
    business,
    periodStart,
    periodEnd,
    scoreStart: first?.score ?? null,
    scoreEnd: latest?.score ?? null,
    history: scans.slice(-16).map((s) => ({ date: s.createdAt, score: s.score ?? 0 })),
    engines: [...engineMap.entries()].map(([engine, v]) => ({ engine, ...v })),
    competitors: (latest?.competitors ?? []).slice(0, 8).map((c) => ({ name: c.name ?? '', mentions: c.mentions ?? 0 })),
    completed: tasks
      .filter((t) => t.status === 'done' && t.completedAt && t.completedAt >= periodStart && t.completedAt <= periodEnd)
      .map((t) => ({ id: String(t._id), title: t.title, proofUrl: t.proofUrl, completedAt: t.completedAt })),
    upcoming: tasks.filter((t) => t.status !== 'done').slice(0, 8).map((t) => ({ title: t.title, dueDate: t.dueDate })),
  };
}

/** Monthly rollover: recurring tasks that were completed go back to "todo" for the next period. */
export async function resetRecurringTasks(clientId: string, nextDue: Date) {
  await Task.updateMany({ clientId, recurring: true, status: 'done' }, { $set: { status: 'todo', dueDate: nextDue, completedAt: null, proofUrl: null } });
}

export const adminContact = () => adminEmail();
