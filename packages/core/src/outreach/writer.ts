// Email writer (briefing 2.2 step 6). Gemini writes; this file decides what it may say and checks what it wrote.
// A draft that names a tool we did not find, a figure that is not in the estimate, or a link is never sent as it is.
import { geminiJson } from '../ai/gemini';
import { makeUnsubscribeToken } from '../crypto';
import { appUrl, env } from '../env';
import { getSettings, Prospect } from '../models/index';
import { loadProspect, type EmailFacts } from './facts';

export const aiAvailable = () => !!env('GEMINI_API_KEY') && !!env('GEMINI_WRITER_MODEL');

export interface Draft {
  subject: string;
  body: string;
  source: 'gemini' | 'template';
  problems: string[];
}

// ── Footer and unsubscribe link ─────────────────────────────────────────────
export const unsubscribeUrl = (prospectId: string) => `${appUrl()}/unsubscribe/${makeUnsubscribeToken(prospectId)}`;
/** The address mail clients call for one-click unsubscribe (List-Unsubscribe header). */
export const unsubscribeApiUrl = (prospectId: string) => `${appUrl()}/api/unsubscribe/${makeUnsubscribeToken(prospectId)}`;

/** Added to EVERY outreach email: postal address and a working opt-out (CAN-SPAM, UK and EU rules). */
export function complianceFooter(prospectId: string): string {
  const address = env('BUSINESS_POSTAL_ADDRESS');
  if (!address) throw new Error('BUSINESS_POSTAL_ADDRESS is not set. Outreach emails cannot be sent without a postal address in the footer.');
  return `\n\n—\nVELOX · ${address}\nNot relevant? Reply "no" and I won't email again, or unsubscribe: ${unsubscribeUrl(prospectId)}`;
}

// ── Checks ──────────────────────────────────────────────────────────────────
/** Product names the writer might be tempted to use. A name is allowed only when that tool is in the facts. */
const BRANDS = [
  'HubSpot', 'Pipedrive', 'Salesforce', 'ClickUp', 'Asana', 'monday.com', 'Teamwork', 'Basecamp', 'Jira', 'Trello', 'Wrike', 'Smartsheet', 'Airtable', 'Harvest', 'Toggl', 'Clockify', 'Filestage',
  'Zendesk', 'Intercom', 'Freshdesk', 'Help Scout', 'Calendly', 'Typeform', 'Jotform', 'PandaDoc', 'DocuSign', 'Proposify', 'Sprout Social', 'Hootsuite', 'AgencyAnalytics', 'DashThis', 'Zapier',
  'Mailchimp', 'Notion', 'Confluence', 'Slack', 'Loom', 'Semrush', 'Ahrefs', 'QuickBooks', 'Xero', 'Google Workspace', 'Microsoft 365', 'Zoho', 'NordPass', '1Password', 'Mailgun', 'SendGrid',
];
/** We never use the open-source projects' names in outreach (briefing: no other projects' trademarks in marketing). */
const OPEN_SOURCE_NAMES = ['OpenProject', 'solidtime', 'Kimai', 'Twenty CRM', 'EspoCRM', 'Chatwoot', 'Zammad', 'FreeScout', 'Documenso', 'Formbricks', 'Easy!Appointments', 'Activepieces', 'Vaultwarden', 'BookStack', 'listmonk', 'Nextcloud', 'Bitwarden', 'n8n'];
const CERTAIN = /\b(clearly|definitely|certainly|obviously|undoubtedly|easily|we know|i know|i can see that you|you are (paying|spending)|you (pay|spend) )\b/i;
const HYPE = /\b(guarantee[ds]? (you|to)|act now|limited time|last chance|don't miss|urgent|revolutionary|game.?chang|skyrocket|100% (free|guaranteed)|risk.?free)\b/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, (ch) => `\\${ch}`);
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const mentions = (text: string, name: string) => new RegExp(`(^|[^A-Za-z0-9])${escapeRe(name)}(?![A-Za-z0-9])`).test(text);

/** Money figures a draft may contain: the estimate range, and for the last follow-up the per-seat example. */
function allowedAmounts(facts: EmailFacts, step: number): Set<number> {
  const set = new Set([facts.rangeLowUsd, facts.rangeHighUsd]);
  if (step > 0 && facts.seatExample) {
    set.add(facts.seatExample.pricePerSeatUsd);
    set.add(facts.seatExample.tenHiresUsd);
  }
  return set;
}

/** Every dollar amount in the text, as plain numbers ("$3,000–4,500" gives 3000 and 4500; "$3.5k" gives 3500). */
export function dollarAmounts(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k\b)?(?:\s?(?:-|–|—|to)\s?\$?(\d[\d,]*(?:\.\d+)?)\s?(k\b)?)?/gi)) {
    const num = (digits: string, k?: string) => Math.round(parseFloat(digits.replace(/,/g, '')) * (k ? 1000 : 1));
    const first = num(m[1], m[2] ?? (m[3] ? m[4] : undefined));
    out.push(first);
    if (m[3]) out.push(num(m[3], m[4]));
  }
  return out;
}

/**
 * What is wrong with a draft, in plain words. Empty list = good to send.
 * step 0 = first email (70–120 words), 1 and 2 = follow-ups (30–60 words).
 */
export function draftProblems(facts: EmailFacts, draft: { subject?: string; body: string }, step: 0 | 1 | 2 = 0): string[] {
  const problems: string[] = [];
  const text = `${draft.subject ?? ''}\n${draft.body}`;
  const allowedNames = facts.tools.map((t) => t.name.toLowerCase());
  for (const brand of BRANDS) {
    if (mentions(text, brand) && !allowedNames.some((n) => n.includes(brand.toLowerCase()))) problems.push(`names ${brand}, which was not found for this agency`);
  }
  for (const name of OPEN_SOURCE_NAMES) if (mentions(text, name)) problems.push(`names the open-source product ${name} (we do not use project names in outreach)`);
  const allowed = allowedAmounts(facts, step);
  for (const amount of dollarAmounts(text)) if (!allowed.has(amount)) problems.push(`contains $${amount.toLocaleString('en-US')}, which is not a figure from the estimate`);
  if (/https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|co\.uk|io|click|net|org)\/\S/i.test(draft.body)) problems.push('contains a link');
  if (HYPE.test(text)) problems.push('uses hype or pressure wording');
  if (CERTAIN.test(text)) problems.push('claims certainty about their tools or costs (it must stay "it looks like", "likely")');
  const words = wordCount(draft.body);
  const [min, max] = step === 0 ? [60, 130] : [25, 70];
  if (words < min || words > max) problems.push(`is ${words} words (should be ${step === 0 ? '70–120' : '30–60'})`);
  if (step === 0) {
    if (!draft.body.toLowerCase().includes(facts.agencyName.toLowerCase().split(/\s+/)[0])) problems.push('does not mention the agency by name');
    if (!dollarAmounts(draft.body).length) problems.push('does not give the estimated range');
    if (!/\b(estimate[ds]?|roughly|likely|around|about|probably|approximately)\b/i.test(draft.body)) problems.push('presents the figures as fact instead of as an estimate');
    const subjectWords = wordCount(draft.subject ?? '');
    if (!draft.subject || subjectWords > 7) problems.push('subject is missing or longer than 7 words');
    if (/^\s*(re|fwd?)\s*:/i.test(draft.subject ?? '')) problems.push('subject pretends to be a reply or a forward');
  }
  if (!/Ahmed/.test(draft.body)) problems.push('is not signed by Ahmed');
  return [...new Set(problems)];
}

/** Plain text only, whatever the model returned: no markdown, no links. */
export function cleanBody(body: string): string {
  return String(body ?? '')
    .replace(/\r/g, '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/(\*\*|__|`|^#{1,3}\s)/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n*(Ahmed)[,\s]*\n*VELOX\s*$/i, '\n\nAhmed, VELOX')
    .trim();
}
export const cleanSubject = (subject: string) => String(subject ?? '').replace(/[\r\n]+/g, ' ').replace(/^\s*((re|fwd?)\s*:\s*)+/i, '').replace(/["“”]/g, '').trim().slice(0, 90);

// ── Prompts ─────────────────────────────────────────────────────────────────
const money = (n: number) => `$${n.toLocaleString('en-US')}`;
const rangeText = (f: EmailFacts) => (f.rangeLowUsd === f.rangeHighUsd ? `around ${money(f.rangeLowUsd)} a month` : `${money(f.rangeLowUsd)}–${f.rangeHighUsd.toLocaleString('en-US')} a month`);
const greeting = (f: EmailFacts) => (f.firstName ? `Hi ${f.firstName},` : `Hi ${f.agencyName} team,`);

function factSheet(f: EmailFacts): string {
  const replaceable = f.tools.filter((t) => t.replaceable);
  const lines = [
    `Agency name: ${f.agencyName}`,
    f.city ? `City: ${f.city}` : '',
    `Greeting to use: "${greeting(f)}"`,
    `Team size: about ${f.staffBand} people (an estimate from their website)`,
    replaceable.length
      ? `Tools found in public signals (their website and DNS records). You may name these, and only these:\n${replaceable.map((t) => `  - ${t.name} (${t.kind.toLowerCase()}; ${t.confidence === 'confirmed' ? 'clear signal' : 'likely, weaker signal'})`).join('\n')}`
      : 'Tools found: none that we replace. Do NOT name any software product. Speak about kinds of tool only (project management, time tracking, CRM).',
    `Estimated monthly cost: ${rangeText(f)}. This covers ${f.rangeCovers}. It is an estimate from public list prices, not their real bill.`,
    `What VELOX does: replaces per-seat software like this with open-source equivalents that VELOX installs, hosts and maintains on a server the agency owns. The agency keeps its data. The monthly fee is ${f.feePercent}% of the bill replaced.`,
  ];
  return lines.filter(Boolean).join('\n');
}

const COMMON_RULES = `- Use ONLY the facts above. Never invent a tool, a person, a client, a number or a result.
- Name a software product only if it is in the "Tools found" list. Never name an open-source product.
- Money is always an estimate and a range, written exactly as given above. No other dollar figures.
- Never claim to know what they use or pay: it is "from public information", "it looks like", "likely".
- Plain text. No links, no images, no attachments, no bullet lists, no markdown, no emoji.
- Friendly, specific and calm. No hype, no urgency, no flattery, no "I hope this finds you well".
- End with exactly: "Ahmed, VELOX" on its own line. Do not add a footer, address or unsubscribe line (the system adds it).`;

/** Every agency gets its own shape of email, chosen from its name so a rewrite keeps the same shape. */
const OPENINGS = [
  'Open with what you noticed in public signals about their software, in one plain sentence.',
  'Open with a short, direct question about what their software costs each month, then say what you found.',
  'Open with their team size and what per-seat pricing means at that size.',
  'Open with one line on who you are and why you are writing to this agency in particular.',
  'Open with the estimate itself, then say what it is built on.',
];
const ASKS = ['a free 20-minute software cost audit', 'the one-page estimate: they only need to reply "send it"'];
const SUBJECTS = (name: string) => [`software costs at ${name}`, `${name}'s software bill`, `per-seat tools at ${name}`, `a question about ${name}'s tools`, `${name}: software cost estimate`];
export function shapeFor(agencyName: string): { opening: string; ask: string; subject: string } {
  let h = 0;
  for (const ch of agencyName) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const subjects = SUBJECTS(agencyName);
  return { opening: OPENINGS[h % OPENINGS.length], ask: ASKS[(h >>> 3) % ASKS.length], subject: subjects[(h >>> 5) % subjects.length] };
}

function firstPrompt(f: EmailFacts, fix: string[]): string {
  const shape = shapeFor(f.agencyName);
  return `You write one short, honest cold email for Ahmed, who runs VELOX, a one-person agency.

FACTS
${factSheet(f)}

RULES
${COMMON_RULES}
- 70 to 120 words in the body.
- Mention ${f.agencyName} by name.
- ${shape.opening}
- One clear ask, as a question at the end: ${shape.ask}. No second ask.
- Subject: under 7 words, honest and plain, in the style of "${shape.subject}". Never "Re:" or "Fwd:".
- Say what VELOX does in your own words; do not copy the fact sheet's sentences. Write like one person writing to one agency.
${fix.length ? `\nYOUR LAST DRAFT WAS REJECTED because it ${fix.join('; ')}. Fix exactly that.\n` : ''}
Return JSON only: {"subject": string, "body": string}`;
}

const ANGLES: Record<1 | 2, (f: EmailFacts) => string> = {
  1: () => 'Angle: offer the one-page estimate. It lists the tools found, the estimated cost range and what would replace them. They only need to reply "send it".',
  2: (f) =>
    f.seatExample
      ? `Angle: per-seat pricing grows with every hire. ${f.seatExample.name} lists at about ${money(f.seatExample.pricePerSeatUsd)} per seat per month, so ten more hires adds about ${money(f.seatExample.tenHiresUsd)} a month for that one tool. Self-hosted software does not charge per seat.`
      : 'Angle: per-seat software gets more expensive with every hire, while self-hosted software does not charge per seat. Do not give a figure for this.',
};

function followUpPrompt(f: EmailFacts, step: 1 | 2, firstBody: string, fix: string[]): string {
  return `You write one short, honest follow-up email for Ahmed, who runs VELOX. It is sent in the same thread as his first email, which got no answer.

FIRST EMAIL (for context, do not repeat it)
"""${firstBody.split('\n—\n')[0].slice(0, 1500)}"""

FACTS
${factSheet(f)}

${ANGLES[step](f)}

RULES
${COMMON_RULES}
- 30 to 60 words in the body. Start with the greeting given above.
- No guilt, no "just bumping this", no "did you see my email".
- One simple question at the end.${step === 2 ? '\n- This is the last email: say plainly that you will not write again.' : ''}
${fix.length ? `\nYOUR LAST DRAFT WAS REJECTED because it ${fix.join('; ')}. Fix exactly that.\n` : ''}
Return JSON only: {"body": string}`;
}

// ── Templates (used when there is no Gemini key, and as the safe fallback for follow-ups) ──
export function templateFirst(f: EmailFacts): { subject: string; body: string } {
  const named = f.tools.filter((t) => t.replaceable).map((t) => t.name);
  const seen = named.length
    ? `From public information it looks like ${f.agencyName} uses ${named.slice(0, 3).join(named.length === 2 ? ' and ' : ', ')}.`
    : `I looked at what agencies the size of ${f.agencyName} usually pay for project management and time tracking software.`;
  const body = `${greeting(f)}

${seen} For a team of about ${f.staffBand} people, list prices put that at roughly ${rangeText(f)}. That is an estimate, not your real bill.

I run VELOX. I replace per-seat tools like these with open-source equivalents that I install, host and maintain on a server you own, for ${f.feePercent}% of the bill replaced. You keep your data and your team keeps working the same way.

Would a free 20-minute software cost audit be useful?

Ahmed, VELOX`;
  return { subject: `software costs at ${f.agencyName}`.slice(0, 80), body };
}

export function templateFollowUp(f: EmailFacts, step: 1 | 2): { body: string } {
  if (step === 1) {
    return { body: `${greeting(f)}\n\nI put the estimate for ${f.agencyName} on one page: the tools involved, the likely cost range of roughly ${rangeText(f)}, and what would replace each one. Shall I send it over? A reply of "send it" is enough.\n\nAhmed, VELOX` };
  }
  const seat = f.seatExample ? `${f.seatExample.name} lists at about ${money(f.seatExample.pricePerSeatUsd)} per seat per month, so ten more hires adds about ${money(f.seatExample.tenHiresUsd)} a month for that one tool.` : 'Per-seat software costs more with every hire.';
  return { body: `${greeting(f)}\n\nOne last thought. ${seat} Self-hosted software has no per-seat charge. If that is ever worth a look for ${f.agencyName}, would you like the one-page estimate? I will not write again after this.\n\nAhmed, VELOX` };
}

// ── Writing ─────────────────────────────────────────────────────────────────
export async function writeFirstEmail(facts: EmailFacts, opts: { useAi?: boolean } = {}): Promise<Draft> {
  if (!(opts.useAi ?? true) || !aiAvailable()) {
    const t = templateFirst(facts);
    return { ...t, source: 'template', problems: draftProblems(facts, t, 0) };
  }
  let best: Draft | null = null;
  let fix: string[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await geminiJson<{ subject?: string; body?: string }>(firstPrompt(facts, fix), { temperature: 0.8, timeoutMs: 45_000 });
    const draft = { subject: cleanSubject(data.subject ?? ''), body: cleanBody(data.body ?? '') };
    const problems = draftProblems(facts, draft, 0);
    if (!best || problems.length < best.problems.length) best = { ...draft, source: 'gemini', problems };
    if (!problems.length) break;
    fix = problems;
  }
  if (!best || wordCount(best.body) < 20) throw new Error('The email writer returned an unusable draft');
  return best;
}

/** Follow-ups go out without review, so a draft that fails a check is replaced by the fixed template. */
export async function writeFollowUp(facts: EmailFacts, step: 1 | 2, firstBody: string, opts: { useAi?: boolean } = {}): Promise<{ body: string; source: 'gemini' | 'template' }> {
  if ((opts.useAi ?? true) && aiAvailable()) {
    let fix: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { data } = await geminiJson<{ body?: string }>(followUpPrompt(facts, step, firstBody, fix), { temperature: 0.8, timeoutMs: 45_000 });
        const body = cleanBody(data.body ?? '');
        fix = draftProblems(facts, { body }, step);
        if (!fix.length) return { body, source: 'gemini' };
      } catch {
        break;
      }
    }
  }
  return { ...templateFollowUp(facts, step), source: 'template' };
}

/**
 * Job writer.draft: writes (or rewrites) the first email for one qualified prospect and stores it as a draft.
 * With "approve automatically" on in Settings, a draft that passes every check and has an address is approved.
 */
export async function draftProspect(prospectId: unknown, opts: { useAi?: boolean } = {}): Promise<{ status: string; problems: string[]; source: string }> {
  const { prospect, facts } = await loadProspect(prospectId);
  if (!['qualified', 'draft', 'approved'].includes(prospect.status)) throw new Error(`This prospect is ${prospect.status.replace(/_/g, ' ')}; a new draft cannot be written`);
  if (!facts) throw new Error('No cost estimate yet (the agency needs a headcount first)');
  try {
    const draft = await writeFirstEmail(facts, opts);
    const settings = await getSettings();
    const approve = !!settings.autoApprove && !draft.problems.length && !!prospect.email && draft.source === 'gemini';
    const now = new Date();
    await Prospect.updateOne(
      { _id: prospect._id },
      { $set: { status: approve ? 'approved' : 'draft', draftError: '', draft: { subject: draft.subject, body: draft.body, edited: false, approvedAt: approve ? now : null, writtenAt: now, source: draft.source, problems: draft.problems } } },
    );
    return { status: approve ? 'approved' : 'draft', problems: draft.problems, source: draft.source };
  } catch (err) {
    await Prospect.updateOne({ _id: prospect._id }, { $set: { draftError: (err as Error).message.slice(0, 300) } });
    throw err;
  }
}

// ── Reply classification (briefing 2.4) ─────────────────────────────────────
const CLASSES = ['interested', 'question', 'not_interested', 'out_of_office', 'unsubscribe', 'other'] as const;
export type Classification = (typeof CLASSES)[number];

const CLASSIFY_PROMPT = `Classify this reply to a cold business email about software costs. Return JSON only:
{"classification":"interested"|"question"|"not_interested"|"out_of_office"|"unsubscribe"|"other","summary":string (20 words at most)}
- interested: wants the estimate, the audit, a call or more details ("send it" counts).
- question: asks something without showing interest yet.
- not_interested: declines.
- unsubscribe: asks not to be emailed again.
- out_of_office: an automatic away message.
REPLY:
"""{bodyText}"""`;

function byRules(text: string): Classification {
  if (/unsubscribe|remove me|stop (emailing|contacting)|take me off|do not (email|contact)/i.test(text)) return 'unsubscribe';
  if (/out of (the )?office|on (annual )?leave|away until|back on|automatic reply/i.test(text)) return 'out_of_office';
  if (/\b(not interested|no thanks|no thank you|we're (all )?(good|set)|not for us)\b/i.test(text)) return 'not_interested';
  if (/\bsend it\b|\byes\b|interested|sounds good|let's (talk|chat)|book a call|send (me |us )?(the|that) (estimate|pdf|details)/i.test(text)) return 'interested';
  return /\?/.test(text) ? 'question' : 'other';
}

export async function classifyReply(bodyText: string, opts: { useAi?: boolean } = {}): Promise<{ classification: Classification; summary: string }> {
  const text = bodyText.trim().slice(0, 4000);
  const short = text.split(/\s+/).slice(0, 18).join(' ');
  // Certain cases first, so an opt-out is honoured even when the AI call fails.
  if (/^\s*(no|no thanks|no thank you|stop|unsubscribe|remove me|not interested)[\s.!]*$/i.test(text)) {
    return { classification: /unsub|stop|remove/i.test(text) ? 'unsubscribe' : 'not_interested', summary: 'Asked not to be contacted.' };
  }
  if (!(opts.useAi ?? true) || !aiAvailable()) return { classification: byRules(text), summary: short };
  try {
    const { data } = await geminiJson<{ classification?: string; summary?: string }>(CLASSIFY_PROMPT.replace('{bodyText}', text), { temperature: 0 });
    const classification = (CLASSES as readonly string[]).includes(data.classification ?? '') ? (data.classification as Classification) : 'other';
    return { classification, summary: String(data.summary ?? '').split(/\s+/).slice(0, 20).join(' ') };
  } catch {
    const c = byRules(text);
    return { classification: c === 'unsubscribe' || c === 'out_of_office' ? c : 'other', summary: 'Could not be classified automatically. Please read it.' };
  }
}
