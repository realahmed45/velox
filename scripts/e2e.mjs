// Browser check of Phase 1 on a running site: node scripts/e2e.mjs <base url> <server log file>
// The server must run without RESEND_API_KEY and with AUTH_DEV_LINKS=1, so the sign-in link is in its log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { chromium } from 'playwright';

const [base, logFile, shotDir] = process.argv.slice(2);
const email = `e2e-${Date.now()}@smoke.velox.test`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (text) => console.log(`  ok  ${text}`);
const fail = (text) => {
  throw new Error(text);
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
try {
  // Pages that need a login send visitors to /login.
  await page.goto(`${base}/search`);
  if (!page.url().endsWith('/login')) fail(`/search without login went to ${page.url()}`);
  const admin = await page.goto(`${base}/admin`);
  if (admin.status() !== 404) fail(`/admin without login returned ${admin.status()}`);
  ok('/search needs a login; /admin is a 404 for visitors');

  // Sign up with a magic link.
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
  ok('signed up by magic link and landed on /search, on the Free plan');

  // The link works once.
  const other = await browser.newPage();
  await other.goto(link);
  if (!other.url().includes('/login')) fail('a used sign-in link worked a second time');
  await other.getByText('already used or has expired').waitFor();
  await other.close();
  ok('the same link does not work a second time');

  // Three searches pass, the fourth shows the upgrade card.
  for (let i = 1; i <= 4; i++) {
    await page.getByLabel('Niche').fill('dentists');
    await page.getByLabel('City').fill('Dubai');
    await page.getByRole('button', { name: 'Find leads' }).click();
    if (i <= 3) {
      await page.getByText('Search started: dentists in Dubai').waitFor();
      await page.getByText(`${i} of 3`).waitFor();
    }
  }
  await page.getByText('You have used all 3 searches for today on the Free plan.').waitFor();
  await page.getByRole('link', { name: 'Upgrade to Starter' }).waitFor();
  if ((await page.locator('tbody tr').count()) !== 3) fail('the 4th search was recorded');
  if (shotDir) await page.screenshot({ path: `${shotDir}/search-blocked.png`, fullPage: true });
  ok('3 searches pass; the 4th shows the upgrade card naming Starter and is not recorded');

  await page.getByRole('link', { name: 'Upgrade to Starter' }).click();
  await page.waitForURL('**/billing?plan=starter');
  await page.getByText('You are on the Free plan').waitFor();
  if (shotDir) await page.screenshot({ path: `${shotDir}/billing.png`, fullPage: true });
  ok('the upgrade link opens the billing page with the plan table');

  // A normal user cannot open /admin.
  const denied = await page.goto(`${base}/admin`);
  if (denied.status() !== 404) fail(`/admin for a normal user returned ${denied.status()}`);
  ok('/admin is a 404 for a signed-in user who is not the owner');

  // Creem webhook: signature needed, stored once.
  const secret = process.env.CREEM_WEBHOOK_SECRET;
  const body = JSON.stringify({ id: `evt_e2e_${Date.now()}`, eventType: 'subscription.paid', object: { id: 'sub_test' } });
  const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const post = (signature) =>
    fetch(`${base}/api/webhooks/creem`, { method: 'POST', headers: { 'creem-signature': signature }, body });
  if ((await post('0'.repeat(64))).status !== 401) fail('a wrong webhook signature was accepted');
  const first = await post(sig);
  const again = await (await post(sig)).json();
  if (first.status !== 200 || (await first.json()).duplicate !== false || again.duplicate !== true) fail('webhook storage is wrong');
  ok('webhook: wrong signature gets 401, right one is stored, a repeat is recognised');

  if (shotDir) {
    await page.goto(`${base}/`);
    await page.screenshot({ path: `${shotDir}/home.png`, fullPage: true });
  }
  console.log(`\nBROWSER CHECKS PASSED (test user ${email})`);
} catch (err) {
  if (shotDir) await page.screenshot({ path: `${shotDir}/failure.png`, fullPage: true }).catch(() => {});
  console.error('\nBROWSER CHECK FAILED:', err.message, '\nat', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}
