// Browser check of /admin as the owner: node --env-file=.env scripts/e2e-admin.mjs <base url> <server log file> [screenshot dir]
import fs from 'node:fs';
import { chromium } from 'playwright';

const [base, logFile, shotDir] = process.argv.slice(2);
const email = (process.env.ADMIN_EMAIL ?? '').split(',')[0].trim().toLowerCase();
if (!email) throw new Error('ADMIN_EMAIL is not set');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
try {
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
  await page.goto(link);
  await page.waitForURL('**/search');
  await page.getByRole('link', { name: 'Admin' }).click();
  await page.waitForURL('**/admin');
  await page.getByRole('heading', { name: 'Admin' }).waitFor();
  console.log('  ok  the owner sees the Admin link and the admin page opens');

  // Manual plan override on the newest test user, then back to Free.
  await page.getByText('Places spend today').waitFor();
  // A removal request from the public form: hiding with text that matches nothing changes nothing.
  const removal = page.locator('tbody tr', { hasText: 'E2E Removal' }).first();
  if (await removal.count()) {
    await removal.getByRole('button', { name: 'Hide' }).click();
    await page.getByText('Nothing was changed.').waitFor();
    console.log('  ok  removal requests are listed; hiding reports how many businesses matched');
  }
  const row = page.locator('tbody tr', { hasText: '@smoke.velox.test' }).filter({ has: page.locator('select') }).first();
  if (await row.count()) {
    await row.locator('select').selectOption('starter');
    await row.getByRole('button', { name: 'Set' }).click();
    await row.getByText('Starter', { exact: true }).first().waitFor();
    await row.getByText('active').waitFor();
    console.log('  ok  manual plan override: a test user set to Starter shows as active');
    if (shotDir) await page.screenshot({ path: `${shotDir}/admin.png`, fullPage: true });
    await row.locator('select').selectOption('free');
    await row.getByRole('button', { name: 'Set' }).click();
    await row.getByText('free', { exact: true }).waitFor();
    console.log('  ok  and set back to Free');
  } else if (shotDir) await page.screenshot({ path: `${shotDir}/admin.png`, fullPage: true });
  console.log('\nADMIN CHECKS PASSED');
} catch (err) {
  if (shotDir) await page.screenshot({ path: `${shotDir}/admin-failure.png`, fullPage: true }).catch(() => {});
  console.error('\nADMIN CHECK FAILED:', err.message, '\nat', page.url());
  process.exitCode = 1;
} finally {
  await browser.close();
}
