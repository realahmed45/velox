// Where leads can be sent (CLAUDE.md phase 5): a GoHighLevel or generic webhook, Google Sheets, and an API key.
// Webhook URLs and the Google token are stored encrypted. The API key is stored only as a hash.
import { decryptSecret, encryptSecret, randomToken, sha256 } from './crypto';
import { prisma } from './db';
import { requireEnv } from './env';
import { assertPublicUrl } from './enrich/fetch';
import type { LeadColumn, LeadRow } from './leads';

export type WebhookKind = 'ghl' | 'webhook';
const FIELD: Record<WebhookKind, 'ghlWebhookUrl' | 'webhookUrl'> = { ghl: 'ghlWebhookUrl', webhook: 'webhookUrl' };

export async function saveWebhookUrl(userId: string, kind: WebhookKind, raw: string): Promise<void> {
  const value = raw.trim();
  if (value) {
    const url = await assertPublicUrl(value).catch(() => null);
    if (!url || url.protocol !== 'https:') throw new Error('Enter a public https:// address.');
  }
  const data = { [FIELD[kind]]: value ? encryptSecret(value) : null };
  await prisma.integration.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

export async function getIntegration(userId: string) {
  const row = await prisma.integration.findUnique({ where: { userId } });
  const open = (v: string | null | undefined) => {
    try {
      return v ? decryptSecret(v) : null;
    } catch {
      return null;
    }
  };
  return {
    ghlWebhookUrl: open(row?.ghlWebhookUrl),
    webhookUrl: open(row?.webhookUrl),
    googleEmail: row?.googleEmail ?? null,
    googleConnected: Boolean(row?.googleRefreshToken),
    apiKeyPrefix: row?.apiKeyPrefix ?? null,
    apiKeyCreatedAt: row?.apiKeyCreatedAt ?? null,
  };
}

/** Plain objects keyed by column, unlocked columns only. This is what webhooks and the API send. */
export function leadsAsObjects(columns: LeadColumn[], rows: LeadRow[]) {
  const open = columns.filter((c) => !c.locked);
  return rows.map((r) => Object.fromEntries(open.map((c) => [c.key, r.cells[c.key]])));
}

/** Sends the leads of a search to the user's webhook, one request with all rows. */
export async function pushToWebhook(
  userId: string,
  kind: WebhookKind,
  search: { id: string; niche: string; city: string },
  columns: LeadColumn[],
  rows: LeadRow[],
): Promise<number> {
  const url = (await getIntegration(userId))[FIELD[kind]];
  if (!url) throw new Error('Add the webhook address on the Integrations page first.');
  await assertPublicUrl(url);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'VELOX-Webhook/1.0' },
    body: JSON.stringify({ source: 'velox', search, count: rows.length, leads: leadsAsObjects(columns, rows) }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`The webhook answered ${res.status}.`);
  return rows.length;
}

// ── API key (Agency plan) ───────────────────────────────────────────────────────────────────────────────
/** Makes a new key and returns it once. Only its hash is kept, so it cannot be shown again. */
export async function createApiKey(userId: string): Promise<string> {
  const key = `vx_${randomToken(30)}`;
  const data = { apiKeyHash: sha256(key), apiKeyPrefix: key.slice(0, 9), apiKeyCreatedAt: new Date() };
  await prisma.integration.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return key;
}

export async function revokeApiKey(userId: string): Promise<void> {
  await prisma.integration.updateMany({ where: { userId }, data: { apiKeyHash: null, apiKeyPrefix: null, apiKeyCreatedAt: null } });
}

export async function userForApiKey(key: string | null | undefined) {
  if (!key || !key.startsWith('vx_')) return null;
  const row = await prisma.integration.findUnique({ where: { apiKeyHash: sha256(key) }, include: { user: true } });
  return row?.user ?? null;
}

// ── Google Sheets ───────────────────────────────────────────────────────────────────────────────────────
// Uses the same Google OAuth client as sign-in, with the "drive.file" scope: VELOX can only see the
// spreadsheets it creates itself, nothing else in the user's Drive.
export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const sheetsConfigured = () => Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
const redirectUri = () => `${requireEnv('APP_URL').replace(/\/$/, '')}/api/integrations/google/callback`;

export function googleConnectUrl(state: string): string {
  const q = new URLSearchParams({
    client_id: requireEnv('AUTH_GOOGLE_ID'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: `${SHEETS_SCOPE} email`,
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function googleToken(params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: requireEnv('AUTH_GOOGLE_ID'), client_secret: requireEnv('AUTH_GOOGLE_SECRET'), ...params }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Google refused the request (${res.status}).`);
  return (await res.json()) as { access_token: string; refresh_token?: string; id_token?: string };
}

/** Finishes "Connect Google Sheets": swaps the code for a refresh token and stores it encrypted. */
export async function saveGoogleConnection(userId: string, code: string): Promise<void> {
  const token = await googleToken({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  if (!token.refresh_token) throw new Error('Google did not return a refresh token. Remove VELOX under your Google account permissions and connect again.');
  let googleEmail: string | null = null;
  try {
    googleEmail = JSON.parse(Buffer.from(token.id_token!.split('.')[1], 'base64url').toString()).email ?? null;
  } catch {
    /* the email is only shown as a label */
  }
  const data = { googleRefreshToken: encryptSecret(token.refresh_token), googleEmail };
  await prisma.integration.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

export async function disconnectGoogle(userId: string): Promise<void> {
  await prisma.integration.updateMany({ where: { userId }, data: { googleRefreshToken: null, googleEmail: null } });
}

/** Creates a new spreadsheet in the user's Drive with the leads and returns its address. */
export async function exportToSheets(userId: string, title: string, columns: LeadColumn[], rows: LeadRow[]): Promise<string> {
  const row = await prisma.integration.findUnique({ where: { userId } });
  if (!row?.googleRefreshToken) throw new Error('Connect Google Sheets on the Integrations page first.');
  const { access_token } = await googleToken({ refresh_token: decryptSecret(row.googleRefreshToken), grant_type: 'refresh_token' });
  const open = columns.filter((c) => !c.locked);
  const cell = (v: string) => ({ userEnteredValue: { stringValue: v } });
  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: [
        {
          properties: { title: 'Leads', gridProperties: { frozenRowCount: 1 } },
          data: [
            {
              startRow: 0,
              startColumn: 0,
              rowData: [{ values: open.map((c) => cell(c.label)) }, ...rows.map((r) => ({ values: open.map((c) => cell(r.cells[c.key])) }))],
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Google Sheets answered ${res.status}.`);
  return ((await res.json()) as { spreadsheetUrl: string }).spreadsheetUrl;
}
