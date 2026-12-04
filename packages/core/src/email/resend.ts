import { adminEmail, appUrl, env } from '../env';

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  attachments?: Array<{ filename: string; content: Buffer }>;
}

/** Transactional email via Resend. Without RESEND_API_KEY (local dev) it logs and returns false. */
export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const key = env('RESEND_API_KEY');
  if (!key) {
    console.log(`[email:skipped — no RESEND_API_KEY] to=${input.to} subject="${input.subject}"`);
    return false;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env('RESEND_FROM', 'VELOX <hello@velox.click>'),
      to: Array.isArray(input.to) ? input.to : [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
      reply_to: input.replyTo || adminEmail() || undefined,
      attachments: input.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString('base64') })),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Resend error ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return true;
}

export const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Branded wrapper: charcoal + gold, sharp edges. `body` is trusted HTML built by the caller. */
export function layout(title: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#111113;font-family:Arial,Helvetica,sans-serif;color:#1a1a1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#111113;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff">
<tr><td style="background:#16161a;padding:22px 32px;border-bottom:3px solid #c5a358">
<span style="font-size:22px;font-weight:800;letter-spacing:4px;color:#c5a358">VELOX</span></td></tr>
<tr><td style="padding:32px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#16161a">${esc(title)}</h1>
<div style="font-size:15px;line-height:1.65;color:#333">${body}</div></td></tr>
<tr><td style="padding:18px 32px;background:#f4f2ec;font-size:12px;color:#777">VELOX · AI visibility for local businesses · <a href="${appUrl()}" style="color:#8a6d2f">${appUrl().replace(/^https?:\/\//, '')}</a></td></tr>
</table></td></tr></table></body></html>`;
}

export function button(label: string, url: string): string {
  return `<p style="margin:24px 0"><a href="${esc(url)}" style="background:#c5a358;color:#16161a;font-weight:700;text-decoration:none;padding:14px 26px;display:inline-block;letter-spacing:.5px">${esc(label)}</a></p>`;
}

export async function notifyAdmin(subject: string, bodyHtml: string): Promise<void> {
  const to = adminEmail();
  if (!to) return;
  try {
    await sendEmail({ to, subject: `[VELOX] ${subject}`, html: layout(subject, bodyHtml) });
  } catch (err) {
    console.error('[notifyAdmin] failed:', err instanceof Error ? err.message : err);
  }
}
