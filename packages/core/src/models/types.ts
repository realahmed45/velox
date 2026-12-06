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
export interface PriceRange {
  low: number;
  base: number;
  high: number;
}
export interface HostSignature {
  host: string;
  /** Optional path prefix, e.g. "/embed". */
  path?: string;
  /** Signals the research files mark "unverified" only ever give a "likely" detection. */
  unverified?: boolean;
}
export interface ToolSignatures {
  scriptHosts: HostSignature[];
  /** Substrings of script URLs (for scripts served from the agency's own domain). */
  urlContains: string[];
  txt: string[];
  spf: string[];
  mx: string[];
  cname: HostSignature[];
  keywords: string[];
}

/** One SaaS tool agencies pay for (a row of data/agencies_tools.csv). */
export interface ToolDoc extends Base {
  key: string; // slug of the name, e.g. "clickup"
  name: string;
  category: string;
  /** Typical monthly price per seat in USD, when the CSV gives one. */
  pricePerSeatUsd: number | null;
  /** Flat monthly price in USD for tools not priced per seat. */
  flatMonthlyUsd: number | null;
  /** True only for tools in the Phase 1 offer. */
  replaceable: boolean;
  replacement: string;
  /** Normalised category (project, time, crm …) used for seat rules and "one tool per group". */
  group: string;
  /** phase1 = we replace it now, later = optional later, never = we never replace it. */
  offer: 'phase1' | 'later' | 'never';
  /** Price range read from the CSV cell: lowest, first-listed (typical plan) and highest figure. */
  seatPrice: PriceRange | null;
  flatPrice: PriceRange | null;
  /** Whether the bill is seats × price or one flat amount. */
  pricing: 'seat' | 'flat' | 'none';
  /** Detection signals parsed from the CSV's detection columns. */
  signatures: ToolSignatures;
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
  campaignId?: Id | null;
  /** Size band typed in by hand from Clutch etc., e.g. "50 - 249". */
  sizeBand: string;
  headcountEstimate: number | null;
  headcountSource: string;
  headcountConfidence: 'high' | 'medium' | 'low' | '';
  /** Sells web / app development: flagged, not skipped ("we'll do it ourselves"). */
  sellsDevelopment: boolean;
  holdingGroup: string;
  /** Words from the site that suggest an in-house tools or IT team ('' when none). */
  internalToolsSignal: string;
  status: AgencyStatus;
  skipReason: string;
  /** Set when Ahmed overrules the automatic decision; research never changes it back. */
  manualDecision: 'qualified' | 'skipped' | '';
  researchedAt?: Date | null;
  researchError?: string | null;
  notes: string;
  /** People named on the team page (most senior first). Used for the greeting in Phase 3. */
  keyPeople: Array<{ name: string; role: string }>;
  /** Short facts found during research, e.g. "HubSpot partner", "careers page hosted on Workable". */
  flags: string[];
  /** What was looked at, so every finding can be traced. */
  research?: ResearchLog | null;
}

export interface ResearchLog {
  engine: 'playwright' | 'fetch';
  pages: Array<{ url: string; kind: string; status: number }>;
  thirdPartyHosts: string[];
  dns: { txt: number; mx: string[]; wildcard: boolean; subdomains: Array<{ name: string; target: string }>; errors: string[] };
  openRoles: number;
  usedAi: boolean;
  seconds: number;
}

// ── Campaigns (which country and cities autopilot works through) ────────────
export interface CampaignDoc extends Base {
  name: string;
  country: string; // market code, e.g. "GB"
  cities: string[];
  queries: string[];
  status: 'active' | 'paused' | 'done';
  /** One entry per (city, query) search already run. */
  searches: Array<{ city: string; query: string; at: Date; found: number; added: number; error?: string }>;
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
  type: 'dns_txt' | 'spf' | 'mx' | 'dkim' | 'subdomain' | 'script' | 'iframe' | 'link' | 'careers' | 'assumed';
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
  /** False for tools that are not in the price file (detected, but no cost line). */
  priced: boolean;
}

export interface CostLine {
  toolKey: string;
  toolName: string;
  category: string;
  /** 'seat' = seats × price, 'flat' = one monthly amount. */
  pricing: 'seat' | 'flat';
  seats: number;
  seatsLow: number;
  seatsHigh: number;
  pricePerSeatUsd: number;
  monthlyLowUsd: number;
  monthlyUsd: number;
  monthlyHighUsd: number;
  source: 'detected' | 'assumed';
  confidence: Confidence;
  offer: 'phase1' | 'later' | 'never';
  replaceable: boolean;
  replacement: string;
  /** False when another tool of the same kind is already counted (never count two project tools). */
  counted: boolean;
  note: string;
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
  draft?: { subject: string; body: string; edited: boolean; approvedAt?: Date | null; writtenAt?: Date | null; /** 'gemini' or 'template' (no Gemini key) */ source?: string; /** Checks the draft failed; never approved automatically while any remain. */ problems?: string[] } | null;
  draftError: string;
  lastContactAt?: Date | null;
  followUpCount: number;
  followUpNotBefore?: Date | null;
  emailAccountId?: Id | null;
  estimateSentAt?: Date | null;
  estimatePdfAt?: Date | null;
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
  responses: Array<{ bodyText: string; sentAt: Date; messageId?: string; withEstimate?: boolean }>;
}

export interface SuppressionDoc extends Base {
  email: string;
  domain?: string;
  reason: 'unsubscribe' | 'bounce' | 'manual' | 'client';
}

export interface EstimatePdfDoc extends Base {
  prospectId: Id;
  fileName: string;
  pdfData: Buffer;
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
  /** Autopilot limits: agencies researched per day, and paid Places searches per day. */
  researchPerDay: number;
  placesSearchesPerDay: number;
  /** Briefing rule: skip agencies that show signs of their own tools or IT team. Can be switched off. */
  skipInternalTools: boolean;
  /** When on, drafts that pass every check are approved and queued without Ahmed reading them first. */
  autoApprove: boolean;
  /** When the price data was last imported, and how many rows. */
  dataImportedAt?: Date | null;
  dataImportSummary?: string;
}

export interface RateLimitDoc {
  key: string;
  count: number;
  expiresAt: Date;
}
