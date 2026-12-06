import mongoose, { Schema, type Model } from 'mongoose';
import type * as T from './types';
import { AGENCY_STATUSES, PROSPECT_STATUSES, REPLY_CLASSES } from './types';

export * from './types';

const { ObjectId, Mixed } = Schema.Types;
const ts = { timestamps: true } as const;

function def<T>(name: string, schema: Schema<any>): Model<T> {
  // Cast via unknown: a union of two Model types makes tsc run out of memory.
  return (mongoose.models[name] as unknown as Model<T>) ?? (mongoose.model(name, schema) as unknown as Model<T>);
}

const CONFIDENCE = ['confirmed', 'likely', 'assumed'];

// ── Tool (price data: data/agencies_tools.csv) ──────────────────────────────
const ToolSchema = new Schema<any>(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    category: { type: String, default: '', index: true },
    pricePerSeatUsd: { type: Number, default: null },
    flatMonthlyUsd: { type: Number, default: null },
    replaceable: { type: Boolean, default: false },
    replacement: { type: String, default: '' },
    group: { type: String, default: 'other' },
    offer: { type: String, enum: ['phase1', 'later', 'never'], default: 'later' },
    seatPrice: { type: Mixed, default: null },
    flatPrice: { type: Mixed, default: null },
    pricing: { type: String, enum: ['seat', 'flat', 'none'], default: 'none' },
    signatures: { type: Mixed, default: {} },
    detectionDnsTxt: { type: [String], default: [] },
    detectionScriptHosts: { type: [String], default: [] },
    priceCheckedAt: { type: String, default: '' },
    raw: { type: Mixed, default: {} },
  },
  ts,
);
export const Tool = def<T.ToolDoc>('Tool', ToolSchema);

// ── Replacement (data/opensource_replacements.csv) ──────────────────────────
const ReplacementSchema = new Schema<any>(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    replaces: { type: String, default: '' },
    licence: { type: String, default: '' },
    allowedForClients: { type: Boolean, default: true },
    raw: { type: Mixed, default: {} },
  },
  ts,
);
export const Replacement = def<T.ReplacementDoc>('Replacement', ReplacementSchema);

// ── Agency ──────────────────────────────────────────────────────────────────
const AgencySchema = new Schema<any>(
  {
    name: { type: String, required: true, trim: true },
    domain: { type: String, default: '' },
    website: { type: String, default: '' },
    address: { type: String, default: '' },
    city: { type: String, default: '', index: true },
    country: { type: String, default: '', index: true },
    timezone: { type: String, default: '' },
    phone: { type: String, default: '' },
    googlePlaceId: { type: String, unique: true, sparse: true },
    rating: Number,
    reviewCount: Number,
    source: { type: String, enum: ['places', 'csv', 'manual'], default: 'manual' },
    campaignId: { type: ObjectId, ref: 'Campaign', index: true },
    sizeBand: { type: String, default: '' },
    headcountEstimate: { type: Number, default: null },
    headcountSource: { type: String, default: '' },
    headcountConfidence: { type: String, enum: ['high', 'medium', 'low', ''], default: '' },
    sellsDevelopment: { type: Boolean, default: false },
    holdingGroup: { type: String, default: '' },
    internalToolsSignal: { type: String, default: '' },
    status: { type: String, enum: AGENCY_STATUSES, default: 'new', index: true },
    skipReason: { type: String, default: '' },
    manualDecision: { type: String, enum: ['qualified', 'skipped', ''], default: '' },
    researchedAt: Date,
    researchError: String,
    notes: { type: String, default: '' },
    keyPeople: { type: [{ _id: false, name: String, role: String }], default: [] },
    flags: { type: [String], default: [] },
    research: { type: Mixed, default: null },
  },
  ts,
);
// One record per domain (agencies without a website are allowed and not deduplicated).
AgencySchema.index({ domain: 1 }, { unique: true, partialFilterExpression: { domain: { $gt: '' } } });
export const Agency = def<T.AgencyDoc>('Agency', AgencySchema);

// ── Campaign ────────────────────────────────────────────────────────────────
const CampaignSchema = new Schema<any>(
  {
    name: { type: String, required: true, trim: true },
    country: { type: String, required: true, index: true },
    cities: { type: [String], default: [] },
    queries: { type: [String], default: ['marketing agency', 'digital agency'] },
    status: { type: String, enum: ['active', 'paused', 'done'], default: 'active', index: true },
    searches: { type: [{ _id: false, city: String, query: String, at: Date, found: Number, added: Number, error: String }], default: [] },
  },
  ts,
);
export const Campaign = def<T.CampaignDoc>('Campaign', CampaignSchema);

// ── Contact ─────────────────────────────────────────────────────────────────
const ContactSchema = new Schema<any>(
  {
    agencyId: { type: ObjectId, ref: 'Agency', required: true, index: true },
    firstName: { type: String, default: '' },
    lastName: { type: String, default: '' },
    role: { type: String, default: '' },
    email: { type: String, required: true, lowercase: true, trim: true },
    sourceUrl: { type: String, default: '' },
    verifiedMx: { type: Boolean, default: false },
    generic: { type: Boolean, default: false },
  },
  ts,
);
ContactSchema.index({ agencyId: 1, email: 1 }, { unique: true });
export const Contact = def<T.ContactDoc>('Contact', ContactSchema);

// ── ToolDetection ───────────────────────────────────────────────────────────
const ToolDetectionSchema = new Schema<any>(
  {
    agencyId: { type: ObjectId, ref: 'Agency', required: true, index: true },
    toolKey: { type: String, required: true },
    toolName: { type: String, required: true },
    category: { type: String, default: '' },
    confidence: { type: String, enum: CONFIDENCE, required: true },
    evidence: [{ _id: false, type: { type: String, required: true }, detail: { type: String, default: '' }, url: String }],
    priced: { type: Boolean, default: true },
  },
  ts,
);
ToolDetectionSchema.index({ agencyId: 1, toolKey: 1 }, { unique: true });
export const ToolDetection = def<T.ToolDetectionDoc>('ToolDetection', ToolDetectionSchema);

// ── CostEstimate (one current estimate per agency) ──────────────────────────
const CostEstimateSchema = new Schema<any>(
  {
    agencyId: { type: ObjectId, ref: 'Agency', required: true, unique: true },
    headcount: { type: Number, required: true },
    lines: [
      {
        _id: false,
        toolKey: String,
        toolName: String,
        category: String,
        pricing: String,
        seats: Number,
        seatsLow: Number,
        seatsHigh: Number,
        pricePerSeatUsd: Number,
        monthlyLowUsd: Number,
        monthlyUsd: Number,
        monthlyHighUsd: Number,
        source: { type: String, enum: ['detected', 'assumed'] },
        confidence: { type: String, enum: CONFIDENCE },
        offer: String,
        replaceable: Boolean,
        replacement: String,
        counted: { type: Boolean, default: true },
        note: { type: String, default: '' },
      },
    ],
    monthlyLowUsd: Number,
    monthlyBaseUsd: Number,
    monthlyHighUsd: Number,
    replaceableLowUsd: Number,
    replaceableBaseUsd: Number,
    replaceableHighUsd: Number,
    veloxFeeUsd: Number,
    savingMonthlyUsd: Number,
    savingYearlyUsd: Number,
  },
  ts,
);
export const CostEstimate = def<T.CostEstimateDoc>('CostEstimate', CostEstimateSchema);

// ── Prospect (one per agency) ───────────────────────────────────────────────
const ProspectSchema = new Schema<any>(
  {
    agencyId: { type: ObjectId, ref: 'Agency', required: true, unique: true },
    contactId: { type: ObjectId, ref: 'Contact' },
    email: { type: String, default: '', lowercase: true, trim: true, index: true },
    status: { type: String, enum: PROSPECT_STATUSES, default: 'qualified', index: true },
    skipReason: { type: String, default: '' },
    draft: { type: { _id: false, subject: String, body: String, edited: { type: Boolean, default: false }, approvedAt: Date, writtenAt: Date, source: String, problems: [String] }, default: null },
    draftError: { type: String, default: '' },
    lastContactAt: Date,
    followUpCount: { type: Number, default: 0 },
    followUpNotBefore: Date,
    emailAccountId: { type: ObjectId, ref: 'EmailAccount' },
    estimateSentAt: Date,
    estimatePdfAt: Date,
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
    responses: [{ _id: false, bodyText: String, sentAt: Date, messageId: String, withEstimate: Boolean }],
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

// ── EstimatePdf (the one-page estimate, made on request and reviewed before it is sent) ──
const EstimatePdfSchema = new Schema<any>(
  {
    prospectId: { type: ObjectId, ref: 'Prospect', required: true, unique: true },
    fileName: { type: String, default: 'velox-estimate.pdf' },
    pdfData: { type: Buffer, required: true },
  },
  ts,
);
export const EstimatePdf = def<T.EstimatePdfDoc>('EstimatePdf', EstimatePdfSchema);

// ── Client (existing clients are never emailed) ─────────────────────────────
const ClientSchema = new Schema<any>(
  {
    name: { type: String, required: true, trim: true },
    domain: { type: String, required: true, unique: true, lowercase: true, trim: true },
    notes: { type: String, default: '' },
  },
  ts,
);
export const Client = def<T.ClientDoc>('Client', ClientSchema);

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

// ── Settings (singleton, key = "global") ────────────────────────────────────
const SettingsSchema = new Schema<any>(
  {
    key: { type: String, default: 'global', unique: true },
    autopilot: { type: Boolean, default: false },
    pauseAllSending: { type: Boolean, default: false },
    sendWindowStartHour: { type: Number, default: 9 },
    sendWindowEndHour: { type: Number, default: 17 },
    placesMaxResults: { type: Number, default: 60 },
    researchPerDay: { type: Number, default: 40 },
    placesSearchesPerDay: { type: Number, default: 4 },
    skipInternalTools: { type: Boolean, default: true },
    autoApprove: { type: Boolean, default: false },
    dataImportedAt: Date,
    dataImportSummary: { type: String, default: '' },
  },
  ts,
);
export const Settings = def<T.SettingsDoc>('Settings', SettingsSchema);

export async function getSettings(): Promise<T.SettingsDoc> {
  const doc = await Settings.findOneAndUpdate({ key: 'global' }, { $setOnInsert: { key: 'global' } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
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
