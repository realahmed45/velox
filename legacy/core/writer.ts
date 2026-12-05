import { geminiJson } from '../ai/gemini';
import { makeUnsubscribeToken } from '../crypto';
import { appUrl, env, isMock } from '../env';
import { addSpend } from '../scanner/spend';

export interface EmailContext {
  businessName: string;
  niche: string;
  city: string;
  exampleQuery: string;
  mentions: number;
  total: number;
  topCompetitors: string[];
}

const FIRST_PROMPT = `You write short, honest cold emails for VELOX, an agency that helps local businesses get recommended by AI assistants.
Write ONE email to {businessName}, a {niche} in {city}.
Facts you may use (do not invent anything else):
- We asked AI assistants questions like: "{exampleQuery}"
- {businessName} was mentioned in {mentions} of {total} answers.
- Businesses that were recommended instead: {top3Competitors}
Rules:
- 60–110 words. Plain text. No links, no images, no attachments in the first email.
- Friendly, specific, no hype, no fake urgency, no false claims.
- Subject line: under 6 words, lowercase-style, honest (e.g. "ai answers for {city} {niche}s").
- Offer: send them the free full report. Ask a simple yes/no question.
- Sign off: "Ahmed\\nVELOX". Do not add a footer (the system adds it).
Return JSON: {"subject": string, "body": string}`;

const FOLLOWUP_PROMPT = `You write short, honest follow-up emails for VELOX, an agency that helps local businesses get recommended by AI assistants.
Write ONE gentle follow-up (follow-up number {step} of 2) to {businessName}, a {niche} in {city}. It is sent as a reply in the same thread as our first email, which said:
"""{previousBody}"""
Facts you may use (do not invent anything else):
- We asked AI assistants questions like: "{exampleQuery}"
- {businessName} was mentioned in {mentions} of {total} answers.
Rules:
- 40–70 words. Plain text. No links, no images, no attachments.
- Friendly, no pressure, no hype, no fake urgency, no guilt-tripping, no false claims.
- Offer the free full report again and ask a simple yes/no question.{lastNote}
- Sign off: "Ahmed\\nVELOX". Do not add a footer (the system adds it).
Return JSON: {"body": string}`;

const fill = (tpl: string, vars: Record<string, unknown>) =>
  tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** Enforce "plain text, no links" in code, whatever the model returned. */
function sanitizeBody(body: string): string {
  return body
    .replace(/\r/g, '')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/[*_`#]{1,3}/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function sanitizeSubject(subject: string, ctx: EmailContext): string {
  const s = subject.replace(/[\r\n]+/g, ' ').replace(/^\s*(re|fwd?)\s*:\s*/i, '').replace(/["“”]/g, '').trim();
  const fallback = `ai answers for ${ctx.city} ${ctx.niche}s`.toLowerCase();
  return !s || s.length > 70 ? fallback : s;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Footer appended to EVERY outreach email (CAN-SPAM: postal address + working unsubscribe). */
export function complianceFooter(prospectId: string): string {
  const address = env('BUSINESS_POSTAL_ADDRESS');
  if (!address) throw new Error('BUSINESS_POSTAL_ADDRESS is not set — outreach emails cannot be sent without it');
  return `\n\n—\nVELOX · ${address}\nNot interested? Reply "no" or unsubscribe: ${unsubscribeUrl(prospectId)}`;
}

export const unsubscribeUrl = (prospectId: string) => `${appUrl()}/unsubscribe/${makeUnsubscribeToken(prospectId)}`;

export async function writeFirstEmail(ctx: EmailContext): Promise<{ subject: string; body: string }> {
  const competitors = ctx.topCompetitors.slice(0, 3).join(', ') || 'other local businesses';
  if (isMock()) {
    return {
      subject: `ai answers for ${ctx.city} ${ctx.niche}s`.toLowerCase(),
      body: `Hi,\n\nI asked a few AI assistants "${ctx.exampleQuery}" and ${ctx.businessName} came up in ${ctx.mentions} of ${ctx.total} answers. The names that did come up were ${competitors}.\n\nI put the results into a short report. Would you like me to send it over? It is free.\n\nAhmed\nVELOX`,
    };
  }
  const prompt = fill(FIRST_PROMPT, { ...ctx, top3Competitors: competitors });
  let last: { subject: string; body: string } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, costUsd } = await geminiJson<{ subject?: string; body?: string }>(prompt, { temperature: 0.7 });
    await addSpend('writer', costUsd);
    const body = sanitizeBody(String(data.body ?? ''));
    last = { subject: sanitizeSubject(String(data.subject ?? ''), ctx), body };
    const words = wordCount(body);
    if (words >= 45 && words <= 130) return last;
  }
  if (!last || wordCount(last.body) < 20) throw new Error('Email writer returned an unusable draft');
  return last;
}

export async function writeFollowUp(ctx: EmailContext, step: 1 | 2, previousBody: string): Promise<{ body: string }> {
  if (isMock()) {
    return { body: `Hi,\n\nJust following up on my note about how AI assistants answer "${ctx.exampleQuery}". Happy to send the free report for ${ctx.businessName} if useful. Shall I?\n\nAhmed\nVELOX` };
  }
  const prompt = fill(FOLLOWUP_PROMPT, {
    ...ctx,
    step,
    previousBody: previousBody.split('\n—\n')[0].slice(0, 1500),
    lastNote: step === 2 ? '\n- This is the last follow-up: say you will not email again after this.' : '',
  });
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, costUsd } = await geminiJson<{ body?: string }>(prompt, { temperature: 0.7 });
    await addSpend('writer', costUsd);
    last = sanitizeBody(String(data.body ?? ''));
    const words = wordCount(last);
    if (words >= 30 && words <= 90) return { body: last };
  }
  if (wordCount(last) < 15) throw new Error('Follow-up writer returned an unusable draft');
  return { body: last };
}

const CLASSIFY_PROMPT = `Classify this reply to a cold email. Return JSON only:
{"classification":"interested"|"question"|"not_interested"|"out_of_office"|"unsubscribe"|"other","summary":string (max 20 words)}
REPLY:
"""{bodyText}"""`;

const CLASSES = ['interested', 'question', 'not_interested', 'out_of_office', 'unsubscribe', 'other'] as const;
export type Classification = (typeof CLASSES)[number];

export async function classifyReply(bodyText: string): Promise<{ classification: Classification; summary: string }> {
  const text = bodyText.trim().slice(0, 4000);
  // Cheap, certain cases first: honour opt-outs even if the AI call fails.
  if (/^\s*(no|no thanks|no thank you|stop|unsubscribe|remove me|not interested)[\s.!]*$/i.test(text)) {
    return { classification: /unsub|stop|remove/i.test(text) ? 'unsubscribe' : 'not_interested', summary: 'Asked not to be contacted.' };
  }
  if (isMock()) {
    const c: Classification = /unsubscribe|remove me|stop emailing/i.test(text) ? 'unsubscribe' : /out of (the )?office|on leave|annual leave/i.test(text) ? 'out_of_office' : /\byes\b|send (it|the report)|interested/i.test(text) ? 'interested' : /\?/.test(text) ? 'question' : 'other';
    return { classification: c, summary: text.split(/\s+/).slice(0, 18).join(' ') };
  }
  try {
    const { data, costUsd } = await geminiJson<{ classification?: string; summary?: string }>(CLASSIFY_PROMPT.replace('{bodyText}', text), { temperature: 0 });
    await addSpend('writer', costUsd);
    const classification = (CLASSES as readonly string[]).includes(data.classification ?? '') ? (data.classification as Classification) : 'other';
    return { classification, summary: String(data.summary ?? '').split(/\s+/).slice(0, 20).join(' ') };
  } catch {
    const c: Classification = /unsubscribe|remove me|stop (emailing|contacting)|take me off/i.test(text) ? 'unsubscribe' : 'other';
    return { classification: c, summary: 'Could not classify automatically — please read.' };
  }
}
