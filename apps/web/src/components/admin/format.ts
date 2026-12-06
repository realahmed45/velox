// Pure display helpers shared by admin server pages and client components.
const TZ = 'Asia/Karachi';

export function fmtDate(d: unknown, withTime = true): string {
  if (!d) return '—';
  const date = new Date(d as string);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB', {
    timeZone: TZ,
    day: '2-digit',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }),
  });
}

/** $1,234 (whole dollars). */
export const money = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n).toLocaleString('en-US')}` : '—');

export const usd = (n: unknown, digits = 2) => `$${(Number(n) || 0).toFixed(digits)}`;

const GOOD = new Set(['done', 'confirmed', 'active', 'sent', 'interested', 'qualified', 'won', 'converted', 'contacted', 'followed_up']);
const WARN = new Set(['running', 'likely', 'researching', 'researched', 'pending', 'queued', 'scheduled', 'sending', 'onboarding', 'paused', 'question', 'in_progress', 'new', 'replied', 'out_of_office']);
const BAD = new Set(['failed', 'error', 'bounced', 'bounce', 'cancelled', 'blocked', 'unsubscribed', 'unsubscribe', 'not_interested', 'lost']);

export function badgeClass(status: string | undefined | null): string {
  const s = String(status ?? '');
  if (GOOD.has(s)) return 'badge-ok';
  if (WARN.has(s)) return 'badge-warn';
  if (BAD.has(s)) return 'badge-bad';
  return 'badge';
}

export const label = (s: string | undefined | null) => String(s ?? '').replace(/[_.]/g, ' ');

export function scoreClass(score: number | undefined | null): string {
  if (typeof score !== 'number') return 'text-bone-dim';
  return score >= 60 ? 'text-ok' : score > 20 ? 'text-warn' : 'text-bad';
}
