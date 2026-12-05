// "Setup check": live tests of every connected service, run from Admin → Setup check.
// Each check makes one small real request, so a green tick means the key actually works.
import mongoose from 'mongoose';
import { geminiJson } from './ai/gemini';
import { ENGINE_LABELS, OUTREACH_ENGINES, type EngineId } from './config/index';
import { CREEM_PRODUCT_ENV, type PaidPlanId } from './config/pricing';
import { decryptSecret } from './crypto';
import { createCheckout } from './delivery/creem';
import { sendEmail, layout } from './email/resend';
import { adminEmail, appUrl, env, isMock } from './env';
import { EmailAccount, Job } from './models/index';
import { testConnection } from './outreach/accounts';
import { searchPlaces } from './outreach/places';
import { enqueue } from './queue';
import { getEngine } from './scanner/engines';

export type SetupGroup = 'Core' | 'AI engines' | 'Email to clients' | 'Payments' | 'Outreach' | 'Optional';
export interface SetupCheck {
  group: SetupGroup;
  label: string;
  status: 'ok' | 'fail' | 'warn';
  detail: string;
  /** What to do when it is not green. */
  fix?: string;
}

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').slice(0, 260);
const has = (name: string) => !!env(name);
const timed = async <T>(fn: () => Promise<T>): Promise<{ value: T; seconds: string }> => {
  const start = Date.now();
  const value = await fn();
  return { value, seconds: ((Date.now() - start) / 1000).toFixed(1) };
};
const withTimeout = <T>(p: Promise<T>, ms: number, what: string): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${what} did not answer within ${ms / 1000}s`)), ms))]);

async function core(): Promise<SetupCheck[]> {
  const out: SetupCheck[] = [];
  const g = 'Core' as const;
  try {
    await mongoose.connection.db!.admin().ping();
    out.push({ group: g, label: 'Database', status: 'ok', detail: 'Connected.' });
  } catch (err) {
    out.push({ group: g, label: 'Database', status: 'fail', detail: msg(err), fix: 'Check MONGODB_URI and that Atlas Network Access allows 0.0.0.0/0.' });
  }

  try {
    const job = await enqueue('test.echo', { setupCheck: Date.now() });
    let status = 'pending';
    for (let i = 0; i < 15 && status !== 'done' && status !== 'failed'; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      status = (await Job.findById(job!._id).select('status').lean())?.status ?? 'pending';
    }
    out.push(
      status === 'done'
        ? { group: g, label: 'Background worker', status: 'ok', detail: 'Picked up a test job.' }
        : { group: g, label: 'Background worker', status: 'fail', detail: 'A test job was not picked up within 15 seconds.', fix: 'Check that the velox-worker service on Render is running and has the same environment group.' },
    );
  } catch (err) {
    out.push({ group: g, label: 'Background worker', status: 'fail', detail: msg(err) });
  }

  const problems: string[] = [];
  if ((env('SESSION_SECRET').length ?? 0) < 32) problems.push('SESSION_SECRET is missing or too short');
  if (!/^[0-9a-f]{64}$/i.test(env('ENCRYPTION_KEY'))) problems.push('ENCRYPTION_KEY must be 64 hex characters');
  if (!has('ADMIN_EMAIL')) problems.push('ADMIN_EMAIL is missing');
  out.push(
    problems.length
      ? { group: g, label: 'Secrets', status: 'fail', detail: problems.join('; ') + '.', fix: 'Run "npm run gen-secrets" and paste the values into the Render environment group.' }
      : { group: g, label: 'Secrets', status: 'ok', detail: 'Session secret, encryption key and admin email are set.' },
  );

  const url = appUrl();
  out.push(
    /^https:\/\//.test(url) && !/localhost/.test(url)
      ? { group: g, label: 'Site address (APP_URL)', status: 'ok', detail: url }
      : { group: g, label: 'Site address (APP_URL)', status: 'warn', detail: `${url} — links in emails will point here.`, fix: 'Set APP_URL to the public https address, with no trailing slash.' },
  );

  if (isMock()) {
    out.push({ group: g, label: 'Mock mode', status: 'fail', detail: 'SCAN_MOCK=1 is set: AI answers are fake and outreach emails are not really sent.', fix: 'Remove SCAN_MOCK from the environment before going live.' });
  }
  return out;
}

async function engine(id: EngineId): Promise<SetupCheck> {
  const label = ENGINE_LABELS[id];
  const usedFor = OUTREACH_ENGINES.includes(id) ? 'Used for website scans and outreach scans.' : 'Used for website and client scans.';
  if (isMock()) return { group: 'AI engines', label, status: 'warn', detail: 'Not tested: mock mode answers with fake data.' };
  const e = getEngine(id);
  if (!e.configured()) {
    return { group: 'AI engines', label, status: 'warn', detail: `No key or model set: scans skip this engine. ${usedFor}`, fix: 'Add its API key and model name to the environment.' };
  }
  try {
    const { value, seconds } = await timed(() => withTimeout(e.ask('What is the best coffee shop in Leeds?'), 60_000, label));
    if ((value.answerText ?? '').trim().length < 20) throw new Error('The engine returned an empty answer');
    const web = value.citations.length ? `${value.citations.length} web sources` : 'no web sources returned (check the model supports web search)';
    return { group: 'AI engines', label, status: value.citations.length ? 'ok' : 'warn', detail: `Answered in ${seconds}s, ${web}.` };
  } catch (err) {
    return { group: 'AI engines', label, status: 'fail', detail: msg(err), fix: 'Check the API key, that the model name is spelled exactly as in the provider console, and that billing is enabled.' };
  }
}

async function writer(): Promise<SetupCheck> {
  const label = 'Gemini writer (reads answers, writes emails, sorts replies)';
  if (!has('GEMINI_API_KEY') || !has('GEMINI_WRITER_MODEL')) {
    return { group: 'AI engines', label, status: 'fail', detail: 'GEMINI_API_KEY or GEMINI_WRITER_MODEL is missing. Scans cannot work without it.', fix: 'Add both to the environment.' };
  }
  try {
    const { value, seconds } = await timed(() => withTimeout(geminiJson<{ ok?: boolean }>('Return exactly this JSON: {"ok": true}', { temperature: 0 }), 45_000, 'Gemini'));
    if (value.data?.ok !== true) throw new Error('Unexpected reply from the model');
    return { group: 'AI engines', label, status: 'ok', detail: `Working (${seconds}s).` };
  } catch (err) {
    return { group: 'AI engines', label, status: 'fail', detail: msg(err), fix: 'Check GEMINI_API_KEY and GEMINI_WRITER_MODEL.' };
  }
}

async function resend(): Promise<SetupCheck> {
  const g = 'Email to clients' as const;
  const label = 'Resend (reports, login links, alerts)';
  if (!has('RESEND_API_KEY')) return { group: g, label, status: 'fail', detail: 'RESEND_API_KEY is missing: no report, welcome or login email can be sent.', fix: 'Create a key at resend.com and verify the sending domain.' };
  if (!adminEmail()) return { group: g, label, status: 'fail', detail: 'ADMIN_EMAIL is missing, so there is nowhere to send the test.' };
  try {
    await sendEmail({ to: adminEmail(), subject: 'VELOX setup check', html: layout('Setup check', '<p>This test email was sent by the Setup check page. If you are reading it, Resend is connected.</p>') });
    return { group: g, label, status: 'ok', detail: `Test email sent to ${adminEmail()}. Check that it arrived (and not in spam).` };
  } catch (err) {
    return { group: g, label, status: 'fail', detail: msg(err), fix: `Verify the domain used in RESEND_FROM (${env('RESEND_FROM', 'VELOX <hello@velox.click>')}) in Resend, and check the key.` };
  }
}

async function creem(): Promise<SetupCheck[]> {
  const g = 'Payments' as const;
  const out: SetupCheck[] = [];
  if (!has('CREEM_API_KEY')) {
    return [{ group: g, label: 'Creem', status: 'fail', detail: 'CREEM_API_KEY is missing: the pay buttons will show "checkout not available".', fix: 'Add the API key from creem.io → Developers.' }];
  }
  const test = env('CREEM_API_KEY').startsWith('creem_test_');
  for (const plan of ['audit', 'starter', 'growth'] as PaidPlanId[]) {
    const label = `Creem checkout: ${plan}`;
    if (!has(CREEM_PRODUCT_ENV[plan])) {
      out.push({ group: g, label, status: 'fail', detail: `${CREEM_PRODUCT_ENV[plan]} is missing.`, fix: 'Create the product in Creem and paste its id (prod_…).' });
      continue;
    }
    try {
      await createCheckout({ plan });
      out.push({ group: g, label, status: 'ok', detail: `Checkout page created${test ? ' (test mode)' : ''}.` });
    } catch (err) {
      out.push({ group: g, label, status: 'fail', detail: msg(err), fix: `Check ${CREEM_PRODUCT_ENV[plan]} is a product id from the same Creem mode (test or live) as the API key${plan === 'starter' && has('CREEM_FOUNDING_DISCOUNT_CODE') ? ', and that the founding discount code exists' : ''}.` });
    }
  }
  if (test) out.push({ group: g, label: 'Creem mode', status: 'warn', detail: 'Using a test key: no real money moves.', fix: 'Switch to the live key and live product ids when you are ready to charge.' });
  out.push(
    has('CREEM_WEBHOOK_SECRET')
      ? { group: g, label: 'Creem webhook secret', status: 'ok', detail: `Set. The webhook in Creem must point to ${appUrl()}/api/webhooks/creem — a test payment is the only way to prove it.` }
      : { group: g, label: 'Creem webhook secret', status: 'fail', detail: 'CREEM_WEBHOOK_SECRET is missing: payments will not create clients.', fix: `Add a webhook in Creem for ${appUrl()}/api/webhooks/creem and paste its signing secret.` },
  );
  return out;
}

async function outreach(): Promise<SetupCheck[]> {
  const g = 'Outreach' as const;
  const out: SetupCheck[] = [];
  if (!has('GOOGLE_PLACES_API_KEY')) {
    out.push({ group: g, label: 'Google Places (lead finding)', status: 'fail', detail: 'GOOGLE_PLACES_API_KEY is missing: "Find leads" cannot work.', fix: 'Enable "Places API (New)" in Google Cloud and create a key.' });
  } else {
    try {
      const places = await withTimeout(searchPlaces('dentist', 'Leeds', 'UK', 5), 30_000, 'Google Places');
      out.push(
        places.length
          ? { group: g, label: 'Google Places (lead finding)', status: 'ok', detail: `Found businesses (for example ${places[0].name}).` }
          : { group: g, label: 'Google Places (lead finding)', status: 'warn', detail: 'The key works but the test search returned nothing.' },
      );
    } catch (err) {
      out.push({ group: g, label: 'Google Places (lead finding)', status: 'fail', detail: msg(err), fix: 'Make sure "Places API (New)" is enabled for the key and billing is on in Google Cloud.' });
    }
  }

  out.push(
    has('BUSINESS_POSTAL_ADDRESS')
      ? { group: g, label: 'Postal address in email footer', status: 'ok', detail: env('BUSINESS_POSTAL_ADDRESS') }
      : { group: g, label: 'Postal address in email footer', status: 'fail', detail: 'BUSINESS_POSTAL_ADDRESS is missing: outreach refuses to send without it.', fix: 'Set it to your real postal address.' },
  );

  const accounts = await EmailAccount.find({}).lean();
  if (!accounts.length) {
    out.push({ group: g, label: 'Gmail sending accounts', status: 'fail', detail: 'No accounts added yet.', fix: 'Admin → Email accounts → add each Gmail address with its app password.' });
  }
  for (const a of accounts) {
    const label = `Gmail: ${a.address}`;
    if (isMock()) {
      out.push({ group: g, label, status: 'warn', detail: 'Not tested in mock mode.' });
      continue;
    }
    try {
      const t = await withTimeout(testConnection(a.address, decryptSecret(a.appPasswordEncrypted)), 60_000, 'Gmail');
      out.push(
        t.smtp && t.imap
          ? { group: g, label, status: a.status === 'active' ? 'ok' : 'warn', detail: a.status === 'active' ? 'Can send and read replies.' : `Login works, but the account is ${a.status}${a.pausedReason ? `: ${a.pausedReason}` : ''}.`, ...(a.status === 'active' ? {} : { fix: 'Resume it in Email accounts when the cause is fixed.' }) }
          : { group: g, label, status: 'fail', detail: t.error ?? 'Login failed.', fix: 'Create a new app password, make sure IMAP is enabled in Gmail, then re-add the account.' },
      );
    } catch (err) {
      out.push({ group: g, label, status: 'fail', detail: msg(err), fix: 'If ENCRYPTION_KEY was changed, stored passwords can no longer be read: re-add the account.' });
    }
  }
  return out;
}

function optional(): SetupCheck[] {
  const g = 'Optional' as const;
  const site = has('TURNSTILE_SITE_KEY');
  const secret = has('TURNSTILE_SECRET_KEY');
  return [
    site && secret
      ? { group: g, label: 'Cloudflare Turnstile (bot protection)', status: 'ok', detail: 'Both keys are set. Run a free scan on the site to confirm the widget appears.' }
      : site !== secret
        ? { group: g, label: 'Cloudflare Turnstile (bot protection)', status: 'fail', detail: 'Only one of the two keys is set, which blocks the free scan form.', fix: 'Set both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY, or neither.' }
        : { group: g, label: 'Cloudflare Turnstile (bot protection)', status: 'warn', detail: 'Not set. The free scan still works and is rate-limited.' },
    has('CAL_BOOKING_URL')
      ? { group: g, label: 'Booking link', status: 'ok', detail: env('CAL_BOOKING_URL') }
      : { group: g, label: 'Booking link', status: 'warn', detail: 'CAL_BOOKING_URL is not set: "book a call" buttons are hidden.' },
  ];
}

/** Runs every check. Takes up to about a minute because the AI engines answer real questions. */
export async function runSetupChecks(): Promise<SetupCheck[]> {
  const engines = (Object.keys(ENGINE_LABELS) as EngineId[]).filter((id) => ['chatgpt', 'gemini', 'claude', 'perplexity', 'grok'].includes(id));
  const groups = await Promise.all([core(), Promise.all([writer(), ...engines.map(engine)]), resend().then((c) => [c]), creem(), outreach()]);
  return [...groups.flat(), ...optional()];
}
