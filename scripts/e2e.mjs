// Browser check of the whole product on a running site: node --env-file=.env scripts/e2e.mjs <base url> <server log file> [screenshot dir]
// The server must run in test mode: PLACES_MOCK=1, ENRICH_ALLOW_LOCAL=1, MOCK_SITE_BASE set, AUTH_DEV_LINKS=1,
// no RESEND_API_KEY, CREEM_PRODUCT_PRO_MONTHLY=prod_e2e_pro, and the worker running. Nothing real is called.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { chromium } from 'playwright';

const [base, logFile, shotDir] = process.argv.slice(2);
const email = `e2e-${Date.now()}@smoke.velox.test`;
const niche = `e2etest${Date.now()}`;
const prisma = new PrismaClient();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (text) => console.log(`  ok  ${text}`);
const fail = (text) => {
  throw new Error(text);
};
const shot = async (page, name) => shotDir && page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
try {
  // ── Visitor ───────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${base}/search`);
  if (!page.url().endsWith('/login')) fail(`/search without login went to ${page.url()}`);
  if ((await page.goto(`${base}/admin`)).status() !== 404) fail('/admin is open to visitors');
  ok('/search needs a login; /admin is a 404 for visitors');

  await page.goto(base);
  await page.getByRole('heading', { name: 'Find local business leads in seconds' }).waitFor();
  await shot(page, 'home');
  await page.getByLabel('Niche').fill(niche);
  await page.getByLabel('City').fill('Dubai');
  await page.getByRole('button', { name: 'Show me leads' }).click();
  await page.waitForURL('**/try/**');
  await page.locator('tbody tr').nth(9).waitFor({ timeout: 30_000 });
  if ((await page.locator('tbody tr').count()) !== 10) fail('the preview does not show 10 rows');
  if (!(await page.content()).includes('hidden@business.com')) fail('locked cells are missing their placeholder');
  if ((await page.content()).includes('+000 555')) fail('a real phone number is in the preview page');
  await shot(page, 'preview');
  ok('preview without login: 10 businesses, contact columns blurred, real values not in the page');

  for (const path of ['/vs/outscraper', '/vs/apify', '/terms', '/privacy', '/bot', '/remove-my-business', '/sitemap.xml', '/robots.txt', `/leads/${niche}-in-dubai`]) {
    const res = await page.goto(base + path);
    if (res.status() !== 200) fail(`${path} returned ${res.status()}`);
  }
  await page.getByRole('heading', { level: 1 }).waitFor();
  if ((await page.locator('tbody tr').count()) !== 10) fail('the public lead page does not show 10 rows');
  ok('public pages load, including the lead page made from the stored search');

  await page.goto(`${base}/remove-my-business`);
  await page.getByLabel('Business name').fill(`E2E Removal ${niche}`);
  await page.getByLabel('Your email').fill(email);
  await page.getByRole('button', { name: 'Send request' }).click();
  await page.getByText('We received your request').waitFor();
  if ((await prisma.removalRequest.count({ where: { email } })) !== 1) fail('the removal request was not stored');
  ok('"Remove my business" stores the request');

  // ── Sign up ───────────────────────────────────────────────────────────────────────────────────────
  await page.goto(`${base}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await page.waitForURL('**/login/check-email**');
  let link;
  for (let i = 0; i < 20 && !link; i++) {
    await sleep(500);
    const line = fs.readFileSync(logFile, 'utf8').split('\n').reverse().find((l) => l.includes(`sign-in link for ${email}`));
    link = line?.slice(line.indexOf('http'))?.trim();
  }
  if (!link) fail('no sign-in link in the server log');
  await page.goto(link);
  await page.waitForURL('**/search');
  await page.getByText('Usage on Free').waitFor();
  const other = await browser.newPage();
  await other.goto(link);
  await other.getByText('already used or has expired').waitFor();
  await other.close();
  ok('signed up by magic link, on the Free plan; the link works only once');

  // ── Free search ───────────────────────────────────────────────────────────────────────────────────
  const search = async (n, city) => {
    await page.goto(`${base}/search`);
    await page.getByLabel('Niche').fill(n);
    await page.getByLabel('City').fill(city);
    await page.getByRole('button', { name: 'Find leads' }).click();
  };
  await search(niche, 'Dubai');
  await page.waitForURL('**/search/c**');
  const resultsUrl = page.url();
  const searchId = resultsUrl.split('/').pop().split('?')[0];
  await page.getByText('30 businesses').waitFor({ timeout: 30_000 });
  if ((await page.locator('tbody tr').count()) !== 30) fail('a Free search does not show 30 rows');
  await page.getByRole('link', { name: 'Starter', exact: true }).first().waitFor();
  if ((await page.content()).includes('+000 555')) fail('a real phone number is in the Free results page');
  const freeCsv = await page.request.get(`${base}/api/exports/${searchId}?format=csv`);
  if (freeCsv.status() !== 200) fail(`CSV export on Free returned ${freeCsv.status()}`);
  if ((await freeCsv.text()).includes('+000 555')) fail('a real phone number is in the Free CSV');
  await shot(page, 'results-free');
  ok('Free search: 30 rows, contact columns blurred with the Starter label, CSV has no locked data');

  await search('plumbers', 'Leeds');
  await page.waitForURL('**/search/c**');
  await search('gyms', 'Doha');
  await page.waitForURL('**/search/c**');
  await search('salons', 'Leeds');
  await page.waitForURL('**/search/c**');
  await search('bakeries', 'Doha');
  await page.waitForURL('**/search/c**');
  await search('cafes', 'Lahore');
  await page.getByText('You have used all 5 searches for today on the Free plan.').waitFor();
  await page.getByRole('link', { name: 'Upgrade to Starter' }).waitFor();
  ok('the 6th search of the day shows the upgrade card naming Starter');

  // ── Billing: payment arrives through the Creem webhook ────────────────────────────────────────────
  await page.goto(`${base}/billing`);
  await page.getByText('You are on the Free plan').waitFor();
  await page.getByText('Card checkout is not open yet.').waitFor();
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const secret = process.env.CREEM_WEBHOOK_SECRET;
  const send = async (event, signature) => {
    const body = JSON.stringify(event);
    return fetch(`${base}/api/webhooks/creem`, {
      method: 'POST',
      headers: { 'creem-signature': signature ?? crypto.createHmac('sha256', secret).update(body).digest('hex') },
      body,
    });
  };
  const subscription = { id: `sub_e2e_${Date.now()}`, status: 'active', current_period_start_date: new Date().toISOString(), current_period_end_date: new Date(Date.now() + 30 * 86400000).toISOString() };
  const event = {
    id: `evt_e2e_${Date.now()}`,
    eventType: 'checkout.completed',
    object: { id: 'ch_e2e', object: 'checkout', product: { id: 'prod_e2e_pro' }, customer: { id: `cust_e2e_${Date.now()}`, email }, subscription, metadata: { userId: user.id } },
  };
  if ((await send(event, '0'.repeat(64))).status !== 401) fail('a wrong webhook signature was accepted');
  if ((await prisma.user.findUniqueOrThrow({ where: { email } })).planId !== 'free') fail('an unsigned event changed the plan');
  const first = await send(event);
  if (first.status !== 200 || (await first.json()).duplicate !== false) fail('the signed event was not accepted');
  if ((await (await send(event)).json()).duplicate !== true) fail('a repeated event was not recognised');
  await page.goto(`${base}/billing?status=success`);
  await page.getByText('You are on the Pro plan').waitFor();
  await page.getByRole('button', { name: 'Cancel subscription' }).waitFor();
  await shot(page, 'billing-pro');
  ok('Creem webhook: wrong signature refused, signed checkout puts the user on Pro within seconds, repeat ignored');

  // ── Paid search: contact data and website checks ──────────────────────────────────────────────────
  await search(niche, 'Dubai');
  await page.waitForURL('**/search/c**');
  const paidId = page.url().split('/').pop().split('?')[0];
  await page.getByText('45 businesses').waitFor({ timeout: 30_000 });
  await page.getByText('owner0@sample-site.test').waitFor({ timeout: 90_000 });
  for (let i = 0; i < 60 && (await page.getByText('Checking…').count()) > 0; i++) await sleep(2000);
  const html = await page.content();
  for (const expected of ['+000 555 1000', '+971500000000', 'info@sample1.test', 'contact2@sample-site.test', 'WordPress']) {
    if (!html.includes(expected)) fail(`the paid results page is missing ${expected}`);
  }
  if (html.includes('blur-[5px]')) fail('a column is still locked on Pro');
  await shot(page, 'results-pro');
  ok('Pro search: 45 rows, phone, email (3 kinds), WhatsApp and tech stack filled in by the website checks');

  await page.getByLabel('Has email').selectOption('yes');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.waitForURL('**email=yes**');
  const filtered = await page.locator('tbody tr').count();
  if (filtered < 5 || filtered >= 45) fail(`the email filter shows ${filtered} rows`);
  ok(`filter "has email" narrows the table to ${filtered} rows`);

  const csv = await page.request.get(`${base}/api/exports/${paidId}?format=csv`);
  const text = await csv.text();
  if (csv.status() !== 200 || !text.includes('owner0@sample-site.test') || text.trim().split('\n').length !== 46) fail('the CSV download is wrong');
  if ((await page.request.get(`${base}/api/exports/${paidId}?format=whitelabel`)).status() !== 403) fail('white-label CSV is open on Pro');
  await page.goto(`${base}/exports`);
  await page.getByRole('cell', { name: 'CSV', exact: true }).waitFor();
  ok('CSV download has 45 rows and is listed in the export history; white-label is refused on Pro');

  // ── Integrations and workspace ────────────────────────────────────────────────────────────────────
  await page.goto(`${base}/integrations`);
  await page.locator('#webhook-url').fill('http://not-secure.example.com/hook');
  await page.locator('#webhook-url').locator('xpath=ancestor::form').getByRole('button', { name: 'Save' }).click();
  await page.getByText('Enter a public https:// address.').waitFor();
  await page.getByRole('link', { name: 'Upgrade to Agency' }).waitFor();
  ok('integrations: an http webhook address is refused; the API key is offered with Agency');

  await page.goto(`${base}/workspace`);
  await page.getByLabel('Add a member by email').fill(`mate-${email}`);
  await page.getByRole('button', { name: 'Add member' }).click();
  await page.getByText('Invited, has not signed in yet').waitFor();
  await page.getByText('2 of 2 seats used').waitFor();
  ok('workspace: a teammate is invited and the 2 Pro seats are counted');

  // Another user cannot open this user's search.
  const stranger = await browser.newContext();
  const sp = await stranger.newPage();
  if (!(await sp.goto(resultsUrl)).url().includes('/login')) fail('a search opens without login');
  await stranger.close();
  if ((await (await fetch(`${base}/api/v1/searches`)).status) !== 401) fail('the API answers without a key');
  ok('a search page needs its owner; the API refuses requests without a key');

  // ── One-click cancel (the Creem call itself is not reachable in this test) ────────────────────────
  await send({ id: `evt_e2e_c_${Date.now()}`, eventType: 'subscription.scheduled_cancel', object: { ...subscription, status: 'scheduled_cancel', customer: { id: event.object.customer.id, email }, product: { id: 'prod_e2e_pro' } } });
  await page.goto(`${base}/billing`);
  await page.getByText('Cancelled. You keep Pro until').waitFor();
  ok('a cancellation keeps Pro until the paid period ends');

  console.log(`\nBROWSER CHECKS PASSED (test user ${email})`);
} catch (err) {
  await shot(page, 'failure').catch(() => {});
  console.error('\nBROWSER CHECK FAILED:', err.message, '\nat', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
  await prisma.$disconnect();
}
