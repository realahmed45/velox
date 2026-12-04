import type { Types } from 'mongoose';

// Hand-written document types. (Inferring them from the schemas makes tsc run out of memory.)
type Id = Types.ObjectId;
interface Base {
  _id: Id;
  createdAt: Date;
  updatedAt: Date;
}

export interface BusinessEmail {
  address: string;
  source: 'website' | 'manual';
  verifiedMx: boolean;
}
export interface BusinessDoc extends Base {
  name: string;
  normalizedName: string;
  domain: string;
  website: string;
  phone: string;
  address: string;
  city: string;
  country: string;
  niche: string;
  googlePlaceId?: string;
  emails: BusinessEmail[];
  rating?: number;
  reviewCount?: number;
  latestScore?: number;
  latestScanId?: Id;
}

export interface ScanQueryDoc extends Base {
  niche: string;
  template: string;
  active: boolean;
}

export interface Recommended {
  name: string;
  domain?: string | null;
  rank: number;
}
export interface ScanResult {
  engine: string;
  query: string;
  answerText: string;
  citations: string[];
  recommended: Recommended[];
  targetMentioned: boolean;
  targetRank: number | null;
  error?: string;
  source: 'api' | 'cache' | 'manual';
  costUsd: number;
}
export type ScanType = 'free' | 'outreach' | 'audit' | 'weekly' | 'manual';
export type ScanStatus = 'queued' | 'running' | 'done' | 'failed';
export interface ScanDoc extends Base {
  businessId: Id;
  type: ScanType;
  queries: string[];
  engines: string[];
  results: ScanResult[];
  score: number;
  mentions: number;
  total: number;
  avgRank: number | null;
  competitors: Array<{ name: string; domain?: string | null; mentions: number }>;
  costUsd: number;
  status: ScanStatus;
  progress: { done: number; total: number; message: string };
  error?: string;
  unlocked: boolean;
  ip?: string;
}

export interface AnswerCacheDoc {
  engine: string;
  queryKey: string;
  answerText?: string;
  citations: string[];
  recommended: Recommended[];
  createdAt: Date;
}

export interface CampaignDoc extends Base {
  name: string;
  niche: string;
  city: string;
  country: string;
  timezone: string;
  active: boolean;
  dailyLimit: number;
  lastFoundAt?: Date;
  lastScannedAt?: Date;
  lastQueuedAt?: Date;
}

export const PROSPECT_STATUSES = [
  'new',
  'scanned',
  'qualified',
  'skipped',
  'queued',
  'contacted',
  'followed_up',
  'replied',
  'interested',
  'not_interested',
  'unsubscribed',
  'bounced',
  'converted',
] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export interface ProspectDoc extends Base {
  businessId: Id;
  campaignId: Id;
  email: string;
  status: ProspectStatus;
  skipReason?: string;
  score?: number;
  mentions?: number;
  total?: number;
  exampleQuery?: string;
  topCompetitors: string[];
  scanId?: Id;
  lastContactAt?: Date;
  followUpCount: number;
  followUpNotBefore?: Date | null;
  emailAccountId?: Id;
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

export interface LeadDoc extends Base {
  businessId?: Id;
  name?: string;
  email: string;
  message?: string;
  scanId?: Id;
  source: 'free_scan' | 'contact_form';
  status: 'new' | 'contacted' | 'won' | 'lost';
  reportSentAt?: Date;
}

export type ClientPlan = 'audit' | 'starter' | 'growth';
export type ClientStatus = 'onboarding' | 'active' | 'paused' | 'cancelled';
export interface ClientOnboarding {
  businessName: string;
  websiteUrl: string;
  cmsType: string;
  googleProfileAccess: boolean;
  customerQuestions: string[];
  knownCompetitors: string[];
  approvalContact: string;
  notes: string;
}
export interface ClientDoc extends Base {
  businessId?: Id;
  contactName: string;
  email: string;
  plan: ClientPlan;
  status: ClientStatus;
  locations: Array<{ city: string; address?: string }>;
  services: string[];
  targetQueries: string[];
  creemCustomerId?: string;
  creemSubscriptionId?: string;
  startedAt: Date;
  cancelledAt?: Date | null;
  onboardingCompletedAt?: Date;
  onboarding: ClientOnboarding;
  adminNotes: string;
  walkthroughVideoUrl: string;
}

export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'blocked';
export interface TaskDoc extends Base {
  clientId: Id;
  templateKey: string;
  title: string;
  description: string;
  howTo: string;
  category: 'foundation' | 'website' | 'citations' | 'reviews' | 'content';
  status: TaskStatus;
  recurring: boolean;
  dueDate?: Date;
  completedAt?: Date | null;
  proofUrl?: string | null;
  notes?: string;
  order: number;
  /** Ready-made material for this task, written automatically (see delivery/kit.ts). */
  kit: KitItem[];
  kitGeneratedAt?: Date | null;
  /** Set when the client pressed "I have done this" in the portal. */
  clientDoneAt?: Date | null;
}

export interface KitItem {
  label: string;
  /** Where this goes, in one plain sentence. */
  where: string;
  content: string;
  kind: 'text' | 'code';
}

export interface ReportDoc extends Base {
  clientId?: Id;
  scanId?: Id;
  kind: 'monthly' | 'audit' | 'free_scan';
  title?: string;
  periodStart?: Date;
  periodEnd?: Date;
  scoreStart?: number | null;
  scoreEnd?: number | null;
  tasksCompleted: Id[];
  pdfUrl?: string;
  pdfData?: Buffer; // select: false — request it explicitly with .select('+pdfData')
  sentAt?: Date;
}

export interface UserDoc extends Base {
  email: string;
  role: 'admin' | 'client';
  clientId?: Id;
  magicLinkTokenHash?: string;
  magicLinkExpiresAt?: Date;
  lastLoginAt?: Date;
}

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

export interface SpendDoc extends Base {
  date: string;
  scanUsd: number;
  writerUsd: number;
  calls: number;
}

export interface SettingsDoc extends Base {
  key: string;
  autopilot: boolean;
  pauseAllSending: boolean;
  maxDailyScanSpendUsd?: number | null;
  qualifyMaxScore: number;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
  freeScanPerIpPerDay: number;
  freeScanSitewidePerHour: number;
  placesMaxResults: number;
}

export interface RateLimitDoc {
  key: string;
  count: number;
  expiresAt: Date;
}
