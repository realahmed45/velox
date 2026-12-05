import type { Types } from 'mongoose';

// Hand-written document types. (Inferring them from the schemas makes tsc run out of memory.)
type Id = Types.ObjectId;
interface Base {
  _id: Id;
  createdAt: Date;
  updatedAt: Date;
}

export type Confidence = 'confirmed' | 'likely' | 'assumed';

// ── Price data (imported from data/*.csv) ───────────────────────────────────
/** One SaaS tool agencies pay for (a row of data/agencies_tools.csv). */
export interface ToolDoc extends Base {
  key: string; // slug of the name, e.g. "clickup"
  name: string;
  category: string;
  /** Typical monthly price per seat in USD, when the CSV gives one. */
  pricePerSeatUsd: number | null;
  /** Flat monthly price in USD for tools not priced per seat. */
  flatMonthlyUsd: number | null;
  replaceable: boolean;
  replacement: string;
  detectionDnsTxt: string[];
  detectionScriptHosts: string[];
  priceCheckedAt: string;
  /** Every column of the CSV row exactly as written, so nothing in the research is lost. */
  raw: Record<string, string>;
}

/** One open-source project we can install (a row of data/opensource_replacements.csv). */
export interface ReplacementDoc extends Base {
  key: string;
  name: string;
  replaces: string;
  licence: string;
  /** False when the licence forbids our hosting model (Section 1, licence rules). */
  allowedForClients: boolean;
  raw: Record<string, string>;
}

// ── Research ────────────────────────────────────────────────────────────────
export const AGENCY_STATUSES = ['new', 'researching', 'researched', 'qualified', 'skipped', 'failed'] as const;
export type AgencyStatus = (typeof AGENCY_STATUSES)[number];

export interface AgencyDoc extends Base {
  name: string;
  domain: string;
  website: string;
  address: string;
  city: string;
  country: string;
  timezone: string;
  phone: string;
  googlePlaceId?: string;
  rating?: number;
  reviewCount?: number;
  source: 'places' | 'csv' | 'manual';
  /** Size band typed in by hand from Clutch etc., e.g. "50 - 249". */
  sizeBand: string;
  headcountEstimate: number | null;
  headcountSource: string;
  headcountConfidence: 'high' | 'medium' | 'low' | '';
  /** Sells web / app development: flagged, not skipped ("we'll do it ourselves"). */
  sellsDevelopment: boolean;
  holdingGroup: string;
  status: AgencyStatus;
  skipReason: string;
  researchedAt?: Date | null;
  researchError?: string | null;
  notes: string;
}

export interface ContactDoc extends Base {
  agencyId: Id;
  firstName: string;
  lastName: string;
  role: string;
  email: string;
  /** Page of the agency's own website where the address was published. */
  sourceUrl: string;
  verifiedMx: boolean;
  /** info@, hello@ … (a company address, not a named person). */
  generic: boolean;
}

export interface Evidence {
  type: 'dns_txt' | 'spf' | 'mx' | 'dkim' | 'subdomain' | 'script' | 'careers' | 'assumed';
  detail: string;
  url?: string;
}
export interface ToolDetectionDoc extends Base {
  agencyId: Id;
  toolKey: string;
  toolName: string;
  category: string;
  confidence: Confidence;
  evidence: Evidence[];
}

export interface CostLine {
  toolKey: string;
  toolName: string;
  category: string;
  seats: number;
  pricePerSeatUsd: number;
  monthlyUsd: number;
  source: 'detected' | 'assumed';
  confidence: Confidence;
  replaceable: boolean;
  replacement: string;
}
export interface CostEstimateDoc extends Base {
  agencyId: Id;
  headcount: number;
  lines: CostLine[];
  monthlyLowUsd: number;
  monthlyBaseUsd: number;
  monthlyHighUsd: number;
  replaceableLowUsd: number;
  replaceableBaseUsd: number;
  replaceableHighUsd: number;
  veloxFeeUsd: number;
  savingMonthlyUsd: number;
  savingYearlyUsd: number;
}

// ── Outreach ────────────────────────────────────────────────────────────────
export const PROSPECT_STATUSES = [
  'qualified', // research says worth emailing; no draft yet
  'draft', // email written, waiting for Ahmed to approve or edit
  'approved',
  'queued',
  'contacted',
  'followed_up',
  'replied',
  'interested',
  'not_interested',
  'unsubscribed',
  'bounced',
  'converted',
  'skipped',
] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];

/** One agency we intend to email, through one contact at a time. */
export interface ProspectDoc extends Base {
  agencyId: Id;
  contactId?: Id | null;
  email: string;
  status: ProspectStatus;
  skipReason: string;
  draft?: { subject: string; body: string; edited: boolean; approvedAt?: Date | null } | null;
  lastContactAt?: Date | null;
  followUpCount: number;
  followUpNotBefore?: Date | null;
  emailAccountId?: Id | null;
  estimateSentAt?: Date | null;
}

export interface EmailAccountDoc extends Base {
  address: string;
  displayName: string;
  appPasswordEncrypted: string;
  startedAt: Date;
  sentToday: number;
  lastSentAt?: Date;
  nextSendAt?: Date;
  status: 'active' | 'paused' | 'error';
  pausedReason?: string | null;
  bounceCount7d: number;
  replyCount7d: number;
  lastInboxUid: number;
  lastInboxCheckAt?: Date;
  lastInboxError?: string | null;
}

export type OutboundStatus = 'scheduled' | 'sending' | 'sent' | 'failed' | 'bounced' | 'cancelled';
export interface OutboundEmailDoc extends Base {
  prospectId: Id;
  emailAccountId?: Id | null;
  step: 0 | 1 | 2;
  toAddress: string;
  toDomain: string;
  subject: string;
  bodyText: string;
  messageId?: string;
  threadKey?: string;
  status: OutboundStatus;
  scheduledFor: Date;
  sentAt?: Date;
  error?: string | null;
}

export const REPLY_CLASSES = ['interested', 'question', 'not_interested', 'out_of_office', 'unsubscribe', 'bounce', 'other'] as const;
export type ReplyClass = (typeof REPLY_CLASSES)[number];
export interface InboundReplyDoc extends Base {
  prospectId?: Id;
  emailAccountId: Id;
  fromAddress?: string;
  subject?: string;
  bodyText?: string;
  receivedAt?: Date;
  inReplyTo?: string;
  messageId?: string;
  references: string[];
  classification: ReplyClass;
  aiSummary?: string;
  handled: boolean;
  responses: Array<{ bodyText: string; sentAt: Date; messageId?: string }>;
}

export interface SuppressionDoc extends Base {
  email: string;
  domain?: string;
  reason: 'unsubscribe' | 'bounce' | 'manual' | 'client';
}

/** Existing clients: never emailed. */
export interface ClientDoc extends Base {
  name: string;
  domain: string;
  notes: string;
}

// ── System ──────────────────────────────────────────────────────────────────
export interface JobDoc extends Base {
  type: string;
  payload: Record<string, any>;
  status: 'pending' | 'running' | 'done' | 'failed';
  runAt: Date;
  lockedAt?: Date | null;
  lockedBy?: string | null;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  progress: string;
  result?: any;
  finishedAt?: Date;
}

export interface DailyReportDoc extends Base {
  date: string;
  stats: Record<string, any>;
  sentAt?: Date;
}

export interface SettingsDoc extends Base {
  key: string;
  autopilot: boolean;
  pauseAllSending: boolean;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  placesMaxResults: number;
  /** When the price data was last imported, and how many rows. */
  dataImportedAt?: Date | null;
  dataImportSummary?: string;
}

export interface RateLimitDoc {
  key: string;
  count: number;
  expiresAt: Date;
}
