import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { offerFor, toolGroup } from '../src/config/index';
import { parseCsv, slug } from '../src/data/csv';
import { hostsIn, parsePriceRange, parseSignatures, seatPriceIsAddOn } from '../src/data/signatures';
import { detectTools, findKeyword, knownTools, type DnsFacts, type WebFacts } from '../src/research/detect';
import { buildEstimate, moneySkipReason, seatsFor } from '../src/research/estimate';
import { nextSearch } from '../src/research/leads';
import { findMarket } from '../src/research/markets';
import { headcountStatements, parseSizeBand, quoteIsOnPage, sizeSkipReason } from '../src/research/people';
import { parseRobots } from '../src/outreach/crawler';
import { captureFromHtml, jobPostLinks, planPages } from '../src/research/website';

// The real research file: these tests fail if a change to it breaks what the code reads from it.
const rows = parseCsv(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'data', 'agencies_tools.csv'), 'utf8'));
const tools = rows.map((raw) => {
  const seatPrice = parsePriceRange(raw.price_per_seat_month_usd);
  const flatPrice = parsePriceRange(raw.flat_price_month_usd);
  const pricing: 'seat' | 'flat' | 'none' = seatPrice && !(flatPrice && seatPriceIsAddOn(raw.price_per_seat_month_usd)) ? 'seat' : flatPrice ? 'flat' : 'none';
  return { key: slug(raw.tool), name: raw.tool, category: raw.category, group: toolGroup(raw.category), ...offerFor(raw.tool, raw.replacement_type), seatPrice, flatPrice, pricing, signatures: parseSignatures(raw) };
});
const tool = (key: string) => tools.find((t) => t.key === key)!;
const noDns: DnsFacts = { txt: [], mx: [], dkim: [], wildcard: false, subdomains: [], errors: [] };
const noWeb: WebFacts = { requests: [], iframes: [], links: [], careersText: [] };

test('price file: 36 tools, every one has a price and a group', () => {
  assert.equal(tools.length, 36);
  for (const t of tools) {
    assert.notEqual(t.pricing, 'none', `${t.name} has no price`);
    assert.notEqual(t.group, 'other', `${t.name} (${t.category}) has no group`);
  }
});

test('price cells: first statement only, brackets and trailing notes ignored', () => {
  assert.deepEqual(parsePriceRange('90 (annual) / 100 (monthly)'), { low: 90, base: 90, high: 100 });
  assert.deepEqual(parsePriceRange('800 (annual) / 890 (monthly), incl. 3 Core seats, 2,000 marketing contacts'), { low: 800, base: 800, high: 890 });
  assert.deepEqual(parsePriceRange('9 Core / 16 Pro / 29 Teams (annual, 10k credits); 10.59 / 18.82 / 34.12 monthly'), { low: 9, base: 9, high: 29 });
  assert.deepEqual(parsePriceRange('199 or 249 Starter; 329 or 399 Business (10 seats incl.)'), { low: 199, base: 199, high: 249 });
  assert.equal(parsePriceRange(''), null);
  assert.equal(tool('clickup').seatPrice!.base, 17);
  assert.equal(tool('harvest').seatPrice!.base, 9);
  // HubSpot Marketing lists only the price of an extra seat, so the flat plan price is the bill.
  assert.equal(tool('hubspot-marketing-hub').pricing, 'flat');
  assert.equal(tool('hootsuite').pricing, 'seat');
});

test('offer: the briefing table decides what is replaced now, later or never', () => {
  for (const key of ['clickup', 'asana', 'harvest', 'hubspot-sales-hub', 'pipedrive', 'zendesk', 'intercom', 'calendly', 'typeform', 'pandadoc', 'zapier', 'make', 'notion', 'confluence', 'mailchimp']) {
    assert.equal(tool(key).offer, 'phase1', key);
  }
  assert.equal(tool('calendly').replacement, 'Easy!Appointments');
  assert.equal(tool('zapier').replacement, 'Activepieces');
  for (const key of ['slack', 'sprout-social', 'hootsuite', 'agencyanalytics', 'harvest-forecast', 'hubspot-marketing-hub']) assert.equal(tool(key).offer, 'later', key);
  for (const key of ['google-workspace', 'xero', 'quickbooks-online', 'semrush']) assert.equal(tool(key).offer, 'never', key);
});

test('signals: host names are read out of the free-text cells', () => {
  assert.deepEqual(hostsIn('*.hs-scripts.com (e.g. js.hs-scripts.com/<HubID>.js)').map((h) => h.host), ['hs-scripts.com', 'js.hs-scripts.com']);
  assert.deepEqual(hostsIn('<HubID>.groupX.sites.hubspot.net for website/landing-page domains'), [{ host: 'sites.hubspot.net' }]);
  assert.deepEqual(hostsIn('help.<domain> CNAME -> <subdomain>.zendesk.com'), [{ host: 'zendesk.com' }]);
  assert.deepEqual(hostsIn('JS tf.createWidget and widget.js'), []);
  const hubspot = tool('hubspot-sales-hub').signatures;
  assert.ok(hubspot.txt.includes('hubspot-developer-verification'));
  assert.ok(hubspot.spf.includes('hubspotemail.net'));
  assert.deepEqual(tool('google-workspace').signatures.mx, ['aspmx.l.google.com', 'googlemail.com']);
  // "google-site-verification" is marked "not tool-specific" in the file and must never count.
  assert.ok(!tool('google-workspace').signatures.txt.some((t) => t.startsWith('google-site')));
  assert.ok(tool('zendesk').signatures.spf.includes('mail.zendesk.com'));
  assert.ok(tool('docusign-esignature').signatures.txt.includes('docusign'));
  assert.ok(tool('forms' in {} ? '' : 'monday-com-work-management').signatures.scriptHosts.some((h) => h.host === 'forms.monday.com' && h.unverified));
  assert.ok(tool('loom').signatures.scriptHosts.some((h) => h.host === 'loom.com' && h.path === '/embed'));
  assert.deepEqual(tool('semrush').signatures.scriptHosts, []);
  assert.ok(!tool('agencyanalytics').signatures.keywords.includes('client reporting'));
});

test('detection: DNS, scripts, links and careers text each give evidence', () => {
  const known = knownTools(tools);
  const dns: DnsFacts = {
    ...noDns,
    txt: ['v=spf1 include:_spf.google.com include:mail.zendesk.com ~all', 'atlassian-domain-verification=abc123', 'slack-domain-verification=xyz', 'google-site-verification=zzz'],
    mx: ['aspmx.l.google.com'],
    dkim: [{ selector: 'k2', target: 'dkim2.mcsv.net' }],
    subdomains: [{ name: 'help.agency.co.uk', target: 'agency.zendesk.com' }],
  };
  const web: WebFacts = {
    requests: [{ url: 'https://js.hs-scripts.com/12345.js', page: 'https://agency.co.uk/' }, { url: 'https://assets.calendly.com/assets/external/widget.js', page: 'https://agency.co.uk/contact' }],
    iframes: [],
    links: [{ url: 'https://form.asana.com/?k=abc', page: 'https://agency.co.uk/contact' }],
    careersText: [{ text: 'You will have experience with ClickUp, Harvest and Slack. We pick up the slack for each other.', page: 'https://agency.co.uk/careers' }],
  };
  const hits = detectTools(known, dns, web);
  const get = (name: string) => hits.find((h) => h.toolName.startsWith(name));
  assert.equal(get('Google Workspace')!.confidence, 'confirmed');
  assert.equal(get('Zendesk')!.confidence, 'confirmed');
  assert.ok(get('Zendesk')!.evidence.some((e) => e.type === 'subdomain'));
  assert.equal(get('Slack')!.confidence, 'confirmed');
  assert.equal(get('Mailchimp')!.evidence[0].type, 'dkim');
  assert.equal(get('Calendly')!.confidence, 'confirmed');
  assert.equal(get('Asana')!.confidence, 'likely'); // a link is weaker than a loaded script
  assert.equal(get('ClickUp')!.confidence, 'likely');
  assert.equal(get('Harvest')!.confidence, 'likely');
  // One HubSpot script fits two HubSpot products: neither may be called confirmed.
  assert.equal(get('HubSpot Sales')!.confidence, 'likely');
  assert.equal(get('HubSpot Marketing')!.confidence, 'likely');
  // Same for the Atlassian record shared by Jira and Confluence.
  assert.equal(get('Jira')!.confidence, 'likely');
  // Nothing matched on "google-site-verification".
  assert.ok(!hits.some((h) => h.evidence.some((e) => e.detail.includes('google-site-verification'))));
});

test('detection: a wildcard domain gives no subdomain evidence; ordinary words are not tools', () => {
  const known = knownTools(tools);
  const hits = detectTools(known, { ...noDns, wildcard: true, subdomains: [{ name: 'help.a.com', target: 'a.zendesk.com' }] }, noWeb);
  assert.equal(hits.length, 0);
  assert.equal(findKeyword('We pick up the slack and make time to float ideas at harvest.', 'Slack'), null);
  assert.equal(findKeyword('Our notion of teamwork is simple.', 'Notion'), null);
  assert.ok(findKeyword('Tools we use: Notion, Loom and Float.', 'Notion', ['Loom', 'Float']));
  assert.ok(findKeyword('experience using Pipedrive is a bonus', 'Pipedrive'));
  const none = detectTools(known, noDns, { ...noWeb, careersText: [{ text: 'Great teamwork, a notion of fun and no slack.', page: 'x' }] });
  assert.equal(none.length, 0);
});

test('estimate: seats from headcount, assumed tools labelled, one tool per job, range low to high', () => {
  assert.deepEqual(seatsFor('crm', 60), { low: 6, base: 7, high: 9, who: 'sales, new business and account managers' });
  const nothing = buildEstimate(60, [], tools);
  assert.deepEqual(nothing.lines.map((l) => [l.toolKey, l.source, l.monthlyUsd]), [['clickup', 'assumed', 1020], ['harvest', 'assumed', 459]]);
  assert.equal(nothing.monthlyLowUsd, 0); // nothing was actually found
  assert.equal(nothing.replaceableBaseUsd, 1479);
  assert.ok(moneySkipReason(nothing).includes('under'));

  const e = buildEstimate(
    80,
    [
      { toolKey: 'asana', confidence: 'confirmed' },
      { toolKey: 'clickup', confidence: 'likely' },
      { toolKey: 'hubspot-sales-hub', confidence: 'likely' },
      { toolKey: 'slack', confidence: 'confirmed' },
      { toolKey: 'google-workspace', confidence: 'confirmed' },
      { toolKey: 'zoho', confidence: 'confirmed' }, // not in the price file: no line
    ],
    tools,
  );
  const line = (k: string) => e.lines.find((l) => l.toolKey === k)!;
  assert.equal(line('asana').counted, true);
  assert.equal(line('clickup').counted, false);
  assert.equal(line('harvest').source, 'assumed'); // no time tracker found
  assert.equal(line('slack').replaceable, false);
  assert.equal(line('google-workspace').offer, 'never');
  // Replaceable = Asana 80 × 24.99 + HubSpot Sales 10 × 90 + Harvest 68 × 9
  assert.equal(e.replaceableBaseUsd, 1999 + 900 + 612);
  assert.equal(e.veloxFeeUsd, Math.round(3511 * 0.25));
  assert.equal(e.savingMonthlyUsd, 3511 - 878);
  assert.equal(e.savingYearlyUsd, (3511 - 878) * 12);
  assert.ok(e.monthlyLowUsd < e.monthlyBaseUsd && e.monthlyBaseUsd < e.monthlyHighUsd);
  assert.equal(moneySkipReason(e), '');
});

test('headcount: the agency’s own words, never client or award counts', () => {
  assert.equal(headcountStatements('We are a team of 60+ strategists and creatives.')[0].n, 60);
  assert.equal(headcountStatements('Our 85-strong agency works with brands worldwide.')[0].n, 85);
  assert.equal(headcountStatements('Now 45 people across Leeds and London.')[0].n, 45);
  assert.deepEqual(headcountStatements('Trusted by 200 clients. Winner of 35 awards. Founded in 2010.'), []);
  assert.deepEqual(headcountStatements('More than 500 people attended our event.'), []);
  assert.deepEqual(parseSizeBand('50 - 249'), { min: 50, max: 249 });
  assert.ok(quoteIsOnPage('team of  60+', 'We are a Team of 60+ people'));
  assert.ok(!quoteIsOnPage('team of 90', 'We are a team of 60+ people'));
  assert.ok(sizeSkipReason(22, '', 'medium').startsWith('Too small'));
  assert.ok(sizeSkipReason(150, '', 'medium').startsWith('Too large'));
  assert.equal(sizeSkipReason(60, '', 'medium'), '');
  // A hand-entered band only rules an agency out when the whole band is outside 30–120.
  assert.equal(sizeSkipReason(100, '50 - 249', 'low'), '');
  assert.ok(sizeSkipReason(5, '2 - 9', 'low').startsWith('Too small'));
});

test('website: which pages to read, and what the HTML fallback sees', () => {
  const html = `<html><head><script src="https://js.hs-scripts.com/1.js"></script></head><body>
    <a href="/about-us">About</a><a href="/our-team">Meet the team</a><a href="/careers/">Careers</a><a href="/careers/seo-manager">SEO Manager</a>
    <a href="https://apply.workable.com/agency/">Jobs</a><a href="/contact">Contact</a><a href="mailto:hello@agency.co.uk">Email</a>
    <iframe src="https://calendly.com/agency/intro"></iframe><p>We are a team of 52 people.</p></body></html>`;
  const home = captureFromHtml(html, 'https://agency.co.uk/', 'home', 200, 'agency.co.uk');
  assert.deepEqual(home.requests, ['https://js.hs-scripts.com/1.js']);
  assert.deepEqual(home.iframes, ['https://calendly.com/agency/intro']);
  assert.deepEqual(home.emails, ['hello@agency.co.uk']);
  const plan = planPages(home, 'agency.co.uk');
  assert.deepEqual(plan.pages, [
    { kind: 'team', url: 'https://agency.co.uk/our-team' },
    { kind: 'about', url: 'https://agency.co.uk/about-us' },
    { kind: 'careers', url: 'https://agency.co.uk/careers/' },
    { kind: 'contact', url: 'https://agency.co.uk/contact' },
  ]);
  assert.deepEqual(plan.externalCareers, ['apply.workable.com']);
  const careers = captureFromHtml(html, 'https://agency.co.uk/careers/', 'careers', 200, 'agency.co.uk');
  assert.deepEqual(jobPostLinks(careers, 'agency.co.uk'), ['https://agency.co.uk/careers/seo-manager']);
});

test('robots.txt: wildcards, Allow rules and our own group are respected', () => {
  const wp = parseRobots('User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\nDisallow: /*?s=\nDisallow: /*.pdf$\n\nUser-agent: GPTBot\nDisallow: /');
  assert.equal(wp('/'), true);
  assert.equal(wp('/careers/'), true);
  assert.equal(wp('/wp-admin/options.php'), false);
  assert.equal(wp('/wp-admin/admin-ajax.php'), true);
  assert.equal(wp('/blog/?s=test'), false);
  assert.equal(wp('/files/deck.pdf'), false);
  assert.equal(parseRobots('User-agent: *\nDisallow: /')('/about'), false);
  assert.equal(parseRobots('User-agent: *\nDisallow:')('/about'), true);
  // A group written for our robot replaces the general one.
  const ours = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: VeloxResearchBot\nDisallow: /');
  assert.equal(ours('/'), false);
  assert.equal(parseRobots('User-agent: AhrefsBot\nUser-agent: SemrushBot\nDisallow: /')('/'), true);
});

test('campaigns: cities are searched in order, one query at a time', () => {
  const c = { cities: ['London', 'Leeds'], queries: ['marketing agency', 'digital agency'], searches: [{ city: 'London', query: 'marketing agency', at: new Date(), found: 60, added: 40 }] };
  assert.deepEqual(nextSearch(c), { city: 'London', query: 'digital agency' });
  assert.equal(findMarket('UK')!.code, 'GB');
  assert.equal(findMarket('united states')!.code, 'US');
});
