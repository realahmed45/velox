import mongoose, { Schema, type Model } from 'mongoose';
import type * as T from './types';

export * from './types';

const { ObjectId, Mixed } = Schema.Types;
const ts = { timestamps: true } as const;

function def<T>(name: string, schema: Schema<any>): Model<T> {
  // Cast via unknown: a union of two Model types makes tsc run out of memory.
  return (mongoose.models[name] as unknown as Model<T>) ?? (mongoose.model(name, schema) as unknown as Model<T>);
}

// ── Business ────────────────────────────────────────────────────────────────
const BusinessSchema = new Schema<any>(
  {
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, index: true },
    domain: { type: String, default: '', index: true },
    website: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    city: { type: String, default: '' },
    country: { type: String, default: '' },
    niche: { type: String, default: '' },
    googlePlaceId: { type: String, unique: true, sparse: true },
    emails: [
      {
        _id: false,
        address: { type: String, required: true },
        source: { type: String, enum: ['website', 'manual'], default: 'website' },
        verifiedMx: { type: Boolean, default: false },
      },
    ],
    rating: Number,
    reviewCount: Number,
    latestScore: Number,
    latestScanId: { type: ObjectId, ref: 'Scan' },
  },
  ts,
);
BusinessSchema.index({ normalizedName: 1, domain: 1, city: 1 });
export const Business = def<T.BusinessDoc>('Business', BusinessSchema);

// ── ScanQuery ───────────────────────────────────────────────────────────────
const ScanQuerySchema = new Schema<any>(
  {
    niche: { type: String, required: true, lowercase: true, trim: true, index: true }, // "*" = all niches
    template: { type: String, required: true },
    active: { type: Boolean, default: true },
  },
  ts,
);
export const ScanQuery = def<T.ScanQueryDoc>('ScanQuery', ScanQuerySchema);

// ── Scan ────────────────────────────────────────────────────────────────────
const RecommendedSchema = new Schema<any>(
  { name: { type: String, required: true }, domain: { type: String, default: null }, rank: { type: Number, default: 0 } },
  { _id: false },
);
const ScanResultSchema = new Schema<any>(
  {
    engine: { type: String, required: true },
    query: { type: String, required: true },
    answerText: { type: String, default: '' },
    citations: { type: [String], default: [] },
    recommended: { type: [RecommendedSchema], default: [] },
    targetMentioned: { type: Boolean, default: false },
    targetRank: { type: Number, default: null },
    error: String,
    source: { type: String, enum: ['api', 'cache', 'manual'], default: 'api' },
    costUsd: { type: Number, default: 0 },
  },
  { _id: false },
);
const ScanSchema = new Schema<any>(
  {
    businessId: { type: ObjectId, ref: 'Business', required: true, index: true },
    type: { type: String, enum: ['free', 'outreach', 'audit', 'weekly', 'manual'], required: true },
    queries: { type: [String], default: [] },
    engines: { type: [String], default: [] },
    results: { type: [ScanResultSchema], default: [] },
    score: { type: Number, default: 0 },
    mentions: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    avgRank: { type: Number, default: null },
    competitors: [{ _id: false, name: String, domain: { type: String, default: null }, mentions: Number }],
    costUsd: { type: Number, default: 0 },
    status: { type: String, enum: ['queued', 'running', 'done', 'failed'], default: 'queued', index: true },
    progress: { done: { type: Number, default: 0 }, total: { type: Number, default: 0 }, message: { type: String, default: '' } },
    error: String,
    unlocked: { type: Boolean, default: false }, // free scan: email captured → full report visible
    ip: String,
  },
  ts,
);
ScanSchema.index({ businessId: 1, createdAt: -1 });
ScanSchema.index({ type: 1, createdAt: -1 });
export const Scan = def<T.ScanDoc>('Scan', ScanSchema);

// ── AnswerCache (identical engine+query within 24h → reuse) ────────────────
const AnswerCacheSchema = new Schema<any>({
  engine: { type: String, required: true },
  queryKey: { type: String, required: true },
  answerText: String,
  citations: [String],
  recommended: [RecommendedSchema],
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 },
});
AnswerCacheSchema.index({ engine: 1, queryKey: 1 });
export const AnswerCache = def<T.AnswerCacheDoc>('AnswerCache', AnswerCacheSchema);

// ── Campaign ────────────────────────────────────────────────────────────────
const CampaignSchema = new Schema<any>(
  {
    name: { type: String, required: true },
    niche: { type: String, required: true },
    city: { type: String, required: true },
    country: { type: String, default: '' },
    timezone: { type: String, required: true, default: 'Europe/London' },
    active: { type: Boolean, default: true },
    dailyLimit: { type: Number, default: 30 },
    lastFoundAt: Date,
    lastScannedAt: Date,
    lastQueuedAt: Date,
  },
  ts,
);
export const Campaign = def<T.CampaignDoc>('Campaign', CampaignSchema);

// ── Prospect ────────────────────────────────────────────────────────────────
import { PROSPECT_STATUSES, REPLY_CLASSES } from './types';

const ProspectSchema = new Schema<any>(
  {
    businessId: { type: ObjectId, ref: 'Business', required: true, unique: true },
    campaignId: { type: ObjectId, ref: 'Campaign', required: true, index: true },
    email: { type: String, default: '', lowercase: true, index: true },
    status: { type: String, enum: PROSPECT_STATUSES, default: 'new', index: true },
    skipReason: String,
    score: Number,
    mentions: Number,
    total: Number,
    exampleQuery: String,
    topCompetitors: { type: [String], default: [] },
    scanId: { type: ObjectId, ref: 'Scan' },
    lastContactAt: Date,
    followUpCount: { type: Number, default: 0 },
    followUpNotBefore: Date, // pushed back by out-of-office replies
    emailAccountId: { type: ObjectId, ref: 'EmailAccount' }, // account that owns the thread
  },
  ts,
);
export const Prospect = def<T.ProspectDoc>('Prospect', ProspectSchema);

// ── EmailAccount ────────────────────────────────────────────────────────────
const EmailAccountSchema = new Schema<any>(
  {
    address: { type: String, required: true, unique: true, lowercase: true, trim: true },
    displayName: { type: String, default: 'Ahmed | VELOX' },
    appPasswordEncrypted: { type: String, required: true },
    startedAt: { type: Date, default: Date.now },
    sentToday: { type: Number, default: 0 },
    lastSentAt: Date,
    nextSendAt: Date,
    status: { type: String, enum: ['active', 'paused', 'error'], default: 'active' },
    pausedReason: String,
    bounceCount7d: { type: Number, default: 0 },
    replyCount7d: { type: Number, default: 0 },
    lastInboxUid: { type: Number, default: 0 },
    lastInboxCheckAt: Date,
    lastInboxError: String,
  },
  ts,
);
export const EmailAccount = def<T.EmailAccountDoc>('EmailAccount', EmailAccountSchema);

// ── OutboundEmail ───────────────────────────────────────────────────────────
const OutboundEmailSchema = new Schema<any>(
  {
    prospectId: { type: ObjectId, ref: 'Prospect', required: true, index: true },
    emailAccountId: { type: ObjectId, ref: 'EmailAccount', index: true }, // assigned at send time for step 0
    step: { type: Number, enum: [0, 1, 2], default: 0 },
    toAddress: { type: String, required: true, lowercase: true },
    toDomain: { type: String, default: '', index: true },
    subject: { type: String, required: true },
    bodyText: { type: String, required: true }, // includes the compliance footer
    messageId: { type: String, index: true },
    threadKey: String, // Message-ID of step 0
    status: {
      type: String,
      enum: ['scheduled', 'sending', 'sent', 'failed', 'bounced', 'cancelled'],
      default: 'scheduled',
      index: true,
    },
    scheduledFor: { type: Date, required: true, index: true },
    sentAt: { type: Date, index: true },
    error: String,
  },
  ts,
);
export const OutboundEmail = def<T.OutboundEmailDoc>('OutboundEmail', OutboundEmailSchema);

// ── InboundReply ────────────────────────────────────────────────────────────

const InboundReplySchema = new Schema<any>(
  {
    prospectId: { type: ObjectId, ref: 'Prospect', index: true },
    emailAccountId: { type: ObjectId, ref: 'EmailAccount', required: true },
    fromAddress: { type: String, lowercase: true },
    subject: String,
    bodyText: String,
    receivedAt: { type: Date, index: true },
    inReplyTo: String,
    messageId: String,
    references: [String],
    classification: { type: String, enum: REPLY_CLASSES, default: 'other', index: true },
    aiSummary: String,
    handled: { type: Boolean, default: false },
    responses: [{ _id: false, bodyText: String, sentAt: Date, messageId: String }],
  },
  ts,
);
InboundReplySchema.index({ emailAccountId: 1, messageId: 1 }, { unique: true, sparse: true });
export const InboundReply = def<T.InboundReplyDoc>('InboundReply', InboundReplySchema);

// ── Suppression ─────────────────────────────────────────────────────────────
const SuppressionSchema = new Schema<any>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    domain: { type: String, index: true }, // set only when the WHOLE domain must be suppressed
    reason: { type: String, enum: ['unsubscribe', 'bounce', 'manual', 'client'], required: true },
  },
  ts,
);
export const Suppression = def<T.SuppressionDoc>('Suppression', SuppressionSchema);

// ── Lead (inbound) ──────────────────────────────────────────────────────────
const LeadSchema = new Schema<any>(
  {
    businessId: { type: ObjectId, ref: 'Business' },
    name: String,
    email: { type: String, required: true, lowercase: true, index: true },
    message: String,
    scanId: { type: ObjectId, ref: 'Scan' },
    source: { type: String, enum: ['free_scan', 'contact_form'], default: 'free_scan' },
    status: { type: String, enum: ['new', 'contacted', 'won', 'lost'], default: 'new' },
    reportSentAt: Date,
  },
  ts,
);
export const Lead = def<T.LeadDoc>('Lead', LeadSchema);

// ── Client ──────────────────────────────────────────────────────────────────
const ClientSchema = new Schema<any>(
  {
    businessId: { type: ObjectId, ref: 'Business' },
    contactName: { type: String, default: '' },
    email: { type: String, required: true, lowercase: true, index: true },
    plan: { type: String, enum: ['audit', 'starter', 'growth'], required: true },
    status: { type: String, enum: ['onboarding', 'active', 'paused', 'cancelled'], default: 'onboarding', index: true },
    locations: [{ _id: false, city: String, address: String }],
    services: { type: [String], default: [] },
    targetQueries: { type: [String], default: [] },
    creemCustomerId: { type: String, index: true },
    creemSubscriptionId: { type: String, index: true },
    startedAt: { type: Date, default: Date.now },
    cancelledAt: Date,
    onboardingCompletedAt: Date,
    onboarding: {
      businessName: { type: String, default: '' },
      websiteUrl: { type: String, default: '' },
      cmsType: { type: String, default: '' },
      googleProfileAccess: { type: Boolean, default: false },
      customerQuestions: { type: [String], default: [] },
      knownCompetitors: { type: [String], default: [] },
      approvalContact: { type: String, default: '' },
      notes: { type: String, default: '' },
    },
    adminNotes: { type: String, default: '' },
    walkthroughVideoUrl: { type: String, default: '' },
  },
  ts,
);
export const Client = def<T.ClientDoc>('Client', ClientSchema);

// ── Task ────────────────────────────────────────────────────────────────────
const TaskSchema = new Schema<any>(
  {
    clientId: { type: ObjectId, ref: 'Client', required: true, index: true },
    templateKey: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    howTo: { type: String, default: '' },
    category: { type: String, enum: ['foundation', 'website', 'citations', 'reviews', 'content'], required: true },
    status: { type: String, enum: ['todo', 'in_progress', 'done', 'blocked'], default: 'todo' },
    recurring: { type: Boolean, default: false },
    dueDate: Date,
    completedAt: Date,
    proofUrl: String,
    notes: String,
    order: { type: Number, default: 0 },
    kit: { type: [{ _id: false, label: String, where: String, content: String, kind: { type: String, enum: ['text', 'code'], default: 'text' } }], default: [] },
    kitGeneratedAt: Date,
    clientDoneAt: Date,
  },
  ts,
);
export const Task = def<T.TaskDoc>('Task', TaskSchema);

// ── Report (PDF stored in Mongo; Render disks are ephemeral) ────────────────
const ReportSchema = new Schema<any>(
  {
    clientId: { type: ObjectId, ref: 'Client', index: true },
    scanId: { type: ObjectId, ref: 'Scan' },
    kind: { type: String, enum: ['monthly', 'audit', 'free_scan'], default: 'monthly' },
    title: String,
    periodStart: Date,
    periodEnd: Date,
    scoreStart: Number,
    scoreEnd: Number,
    tasksCompleted: [{ type: ObjectId, ref: 'Task' }],
    pdfUrl: String,
    pdfData: { type: Buffer, select: false },
    sentAt: Date,
  },
  ts,
);
export const Report = def<T.ReportDoc>('Report', ReportSchema);

// ── User (portal login) ─────────────────────────────────────────────────────
const UserSchema = new Schema<any>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, enum: ['admin', 'client'], default: 'client' },
    clientId: { type: ObjectId, ref: 'Client' },
    magicLinkTokenHash: String,
    magicLinkExpiresAt: Date,
    lastLoginAt: Date,
  },
  ts,
);
export const User = def<T.UserDoc>('User', UserSchema);

// ── Job (queue) ─────────────────────────────────────────────────────────────
const JobSchema = new Schema<any>(
  {
    type: { type: String, required: true, index: true },
    payload: { type: Mixed, default: {} },
    status: { type: String, enum: ['pending', 'running', 'done', 'failed'], default: 'pending', index: true },
    runAt: { type: Date, default: Date.now, index: true },
    lockedAt: Date,
    lockedBy: String,
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    lastError: String,
    progress: { type: String, default: '' },
    result: { type: Mixed },
    finishedAt: Date,
  },
  ts,
);
JobSchema.index({ status: 1, runAt: 1 });
export const Job = def<T.JobDoc>('Job', JobSchema);

// ── DailyReport ─────────────────────────────────────────────────────────────
const DailyReportSchema = new Schema<any>(
  {
    date: { type: String, required: true, unique: true }, // YYYY-MM-DD in ADMIN_TIMEZONE
    stats: { type: Mixed, default: {} },
    sentAt: Date,
  },
  ts,
);
export const DailyReport = def<T.DailyReportDoc>('DailyReport', DailyReportSchema);

// ── Spend (per UTC day) ─────────────────────────────────────────────────────
const SpendSchema = new Schema<any>(
  {
    date: { type: String, required: true, unique: true }, // YYYY-MM-DD (UTC)
    scanUsd: { type: Number, default: 0 },
    writerUsd: { type: Number, default: 0 },
    calls: { type: Number, default: 0 },
  },
  ts,
);
export const Spend = def<T.SpendDoc>('Spend', SpendSchema);

// ── Settings (singleton, key = "global") ────────────────────────────────────
const SettingsSchema = new Schema<any>(
  {
    key: { type: String, default: 'global', unique: true },
    autopilot: { type: Boolean, default: false },
    pauseAllSending: { type: Boolean, default: false },
    maxDailyScanSpendUsd: Number, // overrides MAX_DAILY_SCAN_SPEND_USD when set
    qualifyMaxScore: { type: Number, default: 20 },
    sendWindowStartHour: { type: Number, default: 9 },
    sendWindowEndHour: { type: Number, default: 17 },
    freeScanPerIpPerDay: { type: Number, default: 3 },
    freeScanSitewidePerHour: { type: Number, default: 20 },
    placesMaxResults: { type: Number, default: 60 },
  },
  ts,
);
export const Settings = def<T.SettingsDoc>('Settings', SettingsSchema);

export async function getSettings(): Promise<T.SettingsDoc> {
  const doc = await Settings.findOneAndUpdate(
    { key: 'global' },
    { $setOnInsert: { key: 'global' } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  return doc as T.SettingsDoc;
}

// ── RateLimit (fixed window counters, auto-expiring) ────────────────────────
const RateLimitSchema = new Schema<any>({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
});
export const RateLimit = def<T.RateLimitDoc>('RateLimit', RateLimitSchema);

/** Returns true when the action is allowed (and counts it). */
export async function hitRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
  const doc = await RateLimit.findOneAndUpdate(
    { key: `${key}:${bucket}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 1) * windowSeconds * 1000) } },
    { upsert: true, new: true },
  ).lean();
  return (doc?.count ?? 1) <= limit;
}
