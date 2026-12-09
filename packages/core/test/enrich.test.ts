import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLANS } from '../src/config/plans';
import { analysePage, isRoleAddress, speedScore, whatsappFromHref } from '../src/enrich/analyse';
import { assertPublicUrl, robotsTextAllows } from '../src/enrich/fetch';
import { columnsFor, slugForCacheKey, toCsv, type LeadRow } from '../src/leads';

const PAGE = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/wp-content/themes/x/style.css">
<script>!function(f,b,e,v){}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','123');</script>
<script src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>
<script src="https://assets.calendly.com/assets/external/widget.js"></script>
<script>var hidden = "tracker@sentry.io";</script>
</head><body>
<a href="mailto:Hello@Smile-Clinic.com?subject=Hi">Email us</a>
<a href="https://wa.me/971501234567?text=Hi">WhatsApp</a>
<a href="https://www.facebook.com/smileclinic">Facebook</a>
<a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a>
<a href="https://instagram.com/smileclinic/">Instagram</a>
<a href="/contact-us">Contact</a>
<p>Bookings: bookings [at] smile-clinic [dot] com or call us. Logo: logo@2x.png</p>
<p>Manager: sara@smile-clinic.com.</p>
</body></html>`;

test('a page gives emails, WhatsApp, socials, widgets and tech', () => {
  const f = analysePage(PAGE, 'https://smile-clinic.com/');
  const emails = f.emails.map((e) => e.address).sort();
  assert.deepEqual(emails, ['bookings@smile-clinic.com', 'hello@smile-clinic.com', 'sara@smile-clinic.com']);
  assert.equal(f.emails.find((e) => e.address === 'hello@smile-clinic.com')!.confidence, 'high');
  assert.equal(f.emails.find((e) => e.address === 'sara@smile-clinic.com')!.confidence, 'medium');
  assert.equal(f.whatsappNumber, '971501234567');
  assert.equal(f.hasWhatsappButton, true);
  assert.equal(f.socialLinks.facebook, 'https://www.facebook.com/smileclinic');
  assert.equal(f.socialLinks.instagram, 'https://instagram.com/smileclinic');
  assert.ok(f.techStack.includes('WordPress') && f.techStack.includes('Meta Pixel') && f.techStack.includes('Google Analytics'));
  assert.equal(f.hasMetaPixel, true);
  assert.equal(f.hasViewport, true);
  assert.deepEqual(f.widgets, ['Calendly (booking)']);
  assert.deepEqual(f.contactLinks, ['https://smile-clinic.com/contact-us']);
});

test('an empty page gives nothing, and no false email from scripts or file names', () => {
  const f = analysePage('<html><body><script>a="x@y.com"</script><img src="a@2x.png"><p>Hello</p></body></html>', 'http://x.test/');
  assert.deepEqual(f.emails, []);
  assert.equal(f.whatsappNumber, null);
  assert.equal(f.hasWhatsappButton, false);
  assert.equal(f.hasViewport, false);
  assert.equal(f.hasMetaPixel, false);
});

test('WhatsApp links in their different forms', () => {
  assert.equal(whatsappFromHref('https://wa.me/+44 7700 900123'), '447700900123');
  assert.equal(whatsappFromHref('https://api.whatsapp.com/send?phone=923001234567&text=hi'), '923001234567');
  assert.equal(whatsappFromHref('https://api.whatsapp.com/send/?phone=%2B14155550100'), '14155550100');
  assert.equal(whatsappFromHref('whatsapp://send?phone=971500000000'), '971500000000');
  assert.equal(whatsappFromHref('https://wa.link/abc123'), '');
  assert.equal(whatsappFromHref('https://wa.me/'), '');
  assert.equal(whatsappFromHref('https://example.com/wa.me'), null);
  assert.equal(whatsappFromHref('https://example.com/contact'), null);
});

test('shared inboxes are recognised', () => {
  assert.equal(isRoleAddress('info@x.com'), true);
  assert.equal(isRoleAddress('sales@x.com'), true);
  assert.equal(isRoleAddress('sara@x.com'), false);
});

test('speed score falls as the response gets slower', () => {
  assert.equal(speedScore(300), 100);
  assert.equal(speedScore(600), 100);
  assert.equal(speedScore(1600), 80);
  assert.equal(speedScore(3600), 40);
  assert.equal(speedScore(60_000), 5);
});

test('robots.txt: our own section wins over *, longest rule wins', () => {
  const all = 'User-agent: *\nDisallow: /private\nAllow: /private/open\n';
  assert.equal(robotsTextAllows(all, '/'), true);
  assert.equal(robotsTextAllows(all, '/private/x'), false);
  assert.equal(robotsTextAllows(all, '/private/open/x'), true);
  assert.equal(robotsTextAllows('User-agent: *\nDisallow: /\n', '/'), false);
  assert.equal(robotsTextAllows('User-agent: *\nDisallow:\n', '/anything'), true);
  const ours = 'User-agent: *\nDisallow:\n\nUser-agent: VELOXBot\nDisallow: /\n';
  assert.equal(robotsTextAllows(ours, '/'), false);
  const others = 'User-agent: BadBot\nUser-agent: OtherBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\n';
  assert.equal(robotsTextAllows(others, '/'), true);
  assert.equal(robotsTextAllows(others, '/admin/x'), false);
  assert.equal(robotsTextAllows('', '/'), true);
});

test('private and non-web addresses are refused', async () => {
  delete process.env.ENRICH_ALLOW_LOCAL;
  await assert.rejects(() => assertPublicUrl('http://127.0.0.1/admin'));
  await assert.rejects(() => assertPublicUrl('http://10.0.0.5/'));
  await assert.rejects(() => assertPublicUrl('http://192.168.1.1/'));
  await assert.rejects(() => assertPublicUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(() => assertPublicUrl('http://[::1]/'));
  await assert.rejects(() => assertPublicUrl('file:///etc/passwd'));
  await assert.rejects(() => assertPublicUrl('ftp://example.com/'));
  await assert.rejects(() => assertPublicUrl('http://localhost/'));
});

test('columns: Free locks contact data and names the plan that unlocks it', () => {
  const free = columnsFor(PLANS.free);
  const col = (k: string) => free.find((c) => c.key === k)!;
  assert.equal(col('name').locked, false);
  assert.equal(col('hasWebsite').locked, false);
  assert.equal(col('phone').locked, true);
  assert.equal(col('phone').unlockPlan, 'starter');
  assert.equal(col('email').unlockPlan, 'starter');
  assert.equal(col('techStack').unlockPlan, 'pro');
  const starter = columnsFor(PLANS.starter);
  assert.equal(starter.find((c) => c.key === 'whatsapp')!.locked, false);
  assert.equal(starter.find((c) => c.key === 'techStack')!.locked, true);
  assert.ok(columnsFor(PLANS.pro).every((c) => !c.locked));
});

test('CSV: only unlocked columns, quoting, and no spreadsheet formulas', () => {
  const columns = columnsFor(PLANS.starter);
  const cells = Object.fromEntries(columns.map((c) => [c.key, ''])) as LeadRow['cells'];
  const row: LeadRow = { id: '1', links: {}, checking: false, cells: { ...cells, name: '=HYPERLINK("http://evil")', address: '1 High St, "Old" Town', phone: '+971 50 123 4567', techStack: 'SECRET' } };
  const csv = toCsv(columns, [row], { source: 'velox.click' });
  const [header, line] = csv.trim().split('\r\n');
  assert.ok(header.startsWith('Business,Category,Rating'));
  assert.ok(!header.includes('Tech stack'));
  assert.ok(header.endsWith(',Source'));
  assert.ok(line.startsWith(`"'=HYPERLINK(""http://evil"")"`));
  assert.ok(line.includes('"1 High St, ""Old"" Town"'));
  assert.ok(line.includes(',+971 50 123 4567,'));
  assert.ok(!line.includes('SECRET'));
  assert.ok(!toCsv(columns, [row]).includes('Source'));
});

test('public page address from a stored query', () => {
  assert.equal(slugForCacheKey('dentists|dubai|'), 'dentists-in-dubai');
  assert.equal(slugForCacheKey('real estate agents|new york|'), 'real-estate-agents-in-new-york');
});
