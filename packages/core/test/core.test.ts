import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyLimitFor, isAuthOrLimitError } from '../src/outreach/accounts';
import { extractEmails, rankEmail } from '../src/outreach/crawler';
import { stripQuoted } from '../src/outreach/inbox';
import { addBusinessDays, isWithinSendWindow, nextWindowStart, zonedParts } from '../src/outreach/time';
import { isMonthlyAnniversary } from '../src/delivery/clients';
import { evaluate, type BaseResult } from '../src/scanner/run';
import { matchTarget, nameSimilarity, normalizeDomain, normalizeName } from '../src/scanner/match';

test('name normalisation and domains', () => {
  assert.equal(normalizeName("Dr. O'Brien & Sons Dental Ltd."), 'dr obrien and sons dental ltd');
  assert.equal(normalizeDomain('https://www.Example.co.uk/contact?x=1'), 'example.co.uk');
  assert.equal(normalizeDomain(''), '');
});

test('fuzzy matching: same business, different wording', () => {
  assert.ok(nameSimilarity('Smile Dental Care', 'Smile Dental', 'Manchester') >= 0.85);
  assert.ok(nameSimilarity('Smile Dental Care Manchester', 'The Smile Dental Clinic', 'Manchester') >= 0.85);
  assert.ok(nameSimilarity('Kings Road Dental Practice', 'Kings Road Dentist') >= 0.85);
});

test('fuzzy matching: different businesses do not match', () => {
  assert.ok(nameSimilarity('Smile Dental', 'Bright Dental', 'Manchester') < 0.85);
  assert.ok(nameSimilarity('Manchester Dental Clinic', 'Manchester Dental Centre', 'Manchester') < 0.85); // generic-only names must match exactly
  assert.ok(nameSimilarity('Oakwood Law', 'Riverside Law LLP') < 0.85);
  assert.ok(nameSimilarity('The Dental Clinic', 'Smile Dental Clinic') < 0.85);
});

test('target match by name, domain and citation', () => {
  const target = { name: 'Northgate Dental', domain: 'northgatedental.co.uk', city: 'Leeds' };
  assert.deepEqual(matchTarget(target, [{ name: 'Other', rank: 1 }, { name: 'Northgate Dental Practice', rank: 2 }], []), { targetMentioned: true, targetRank: 2 });
  assert.equal(matchTarget(target, [{ name: 'Something Else', domain: 'www.northgatedental.co.uk', rank: 1 }], []).targetMentioned, true);
  assert.deepEqual(matchTarget(target, [], ['https://northgatedental.co.uk/about']), { targetMentioned: true, targetRank: null });
  assert.equal(matchTarget(target, [{ name: 'Riverside Dental', rank: 1 }], ['https://yelp.com/x']).targetMentioned, false);
});

test('score = mentions / successful results; failed engines are excluded; competitors exclude the target', () => {
  const r = (engine: string, names: string[], error?: string): BaseResult => ({ engine, query: 'q', answerText: error ? '' : 'a', citations: [], recommended: names.map((name, i) => ({ name, rank: i + 1 })), error, source: 'api', costUsd: 0 });
  const ev = evaluate({ name: 'Acme Dental', domain: '', city: 'Leeds' }, [r('chatgpt', ['Acme Dental', 'Beta Dental']), r('gemini', ['Beta Dental', 'Gamma Dental']), r('claude', ['Beta Dental']), r('grok', [], 'Timed out')]);
  assert.equal(ev.total, 3);
  assert.equal(ev.mentions, 1);
  assert.equal(ev.score, 33);
  assert.equal(ev.competitors[0].name, 'Beta Dental');
  assert.equal(ev.competitors[0].mentions, 3);
  assert.ok(!ev.competitors.some((c) => /acme/i.test(c.name)));
});

test('email extraction: obfuscation, junk filtering, preference order', () => {
  const html = `<a href="mailto:Info@smile.co.uk">mail</a> jane.doe [at] smile [dot] co.uk logo@2x.png noreply@smile.co.uk
    design by hello@webagency.io smileleeds@gmail.com user@example.com`;
  const found = extractEmails(html);
  assert.ok(found.includes('info@smile.co.uk'));
  assert.ok(found.includes('jane.doe@smile.co.uk'));
  assert.ok(!found.some((e) => e.includes('2x.png') || e.startsWith('noreply') || e.endsWith('example.com')));
  assert.equal(rankEmail('jane.doe@smile.co.uk', 'smile.co.uk'), 0);
  assert.equal(rankEmail('info@smile.co.uk', 'smile.co.uk'), 1);
  assert.equal(rankEmail('smileleeds@gmail.com', 'smile.co.uk'), 2);
  assert.equal(rankEmail('hello@webagency.io', 'smile.co.uk'), null);
});

test('send window: Mon–Fri 9–17 in the campaign timezone', () => {
  const tz = 'Europe/London';
  assert.equal(isWithinSendWindow(new Date('2026-12-07T10:00:00Z'), tz), true); // Monday 10:00
  assert.equal(isWithinSendWindow(new Date('2026-12-07T08:59:00Z'), tz), false);
  assert.equal(isWithinSendWindow(new Date('2026-12-07T17:00:00Z'), tz), false);
  assert.equal(isWithinSendWindow(new Date('2026-12-05T12:00:00Z'), tz), false); // Saturday
  assert.equal(isWithinSendWindow(new Date('2026-12-07T15:00:00Z'), 'America/New_York'), true); // 10:00 local
  assert.equal(isWithinSendWindow(new Date('2026-12-07T12:00:00Z'), 'America/New_York'), false); // 07:00 local
  const next = nextWindowStart(new Date('2026-12-04T18:30:00Z'), tz); // Friday evening → Monday 09:00
  const p = zonedParts(next, tz);
  assert.deepEqual([p.weekday, p.hour, p.minute], [1, 9, 0]);
});

test('business days skip weekends', () => {
  const due = addBusinessDays(new Date('2026-12-03T10:00:00Z'), 3, 'Europe/London'); // Thu + 3 → Tue
  assert.equal(zonedParts(due, 'Europe/London').weekday, 2);
});

test('ramp-up: 5 → 10 → 18 per day, never above 20', () => {
  const now = new Date('2026-12-04T00:00:00Z');
  assert.equal(dailyLimitFor(new Date('2026-12-03T00:00:00Z'), now), 5);
  assert.equal(dailyLimitFor(new Date('2026-11-25T00:00:00Z'), now), 10);
  assert.equal(dailyLimitFor(new Date('2026-11-01T00:00:00Z'), now), 18);
  assert.ok(dailyLimitFor(new Date('2020-01-01T00:00:00Z'), now) <= 20);
});

test('SMTP auth / limit errors are recognised', () => {
  assert.equal(isAuthOrLimitError({ code: 'EAUTH' }), true);
  assert.equal(isAuthOrLimitError({ responseCode: 550, message: '550 5.4.5 Daily user sending limit exceeded' }), true);
  assert.equal(isAuthOrLimitError({ responseCode: 550, message: '550 5.1.1 The email account does not exist' }), false);
});

test('quoted reply text is stripped before classification', () => {
  const text = 'Yes please, send it over.\n\nOn Mon, 7 Dec 2026 at 10:02, Ahmed | VELOX <a@gmail.com> wrote:\n> Hi,\n> I asked a few AI assistants';
  assert.equal(stripQuoted(text), 'Yes please, send it over.');
});

test('monthly anniversary handles short months', () => {
  assert.equal(isMonthlyAnniversary(new Date('2026-01-31T12:00:00Z'), new Date('2026-02-28T07:00:00Z')), true);
  assert.equal(isMonthlyAnniversary(new Date('2026-01-15T12:00:00Z'), new Date('2026-02-15T07:00:00Z')), true);
  assert.equal(isMonthlyAnniversary(new Date('2026-01-15T12:00:00Z'), new Date('2026-02-16T07:00:00Z')), false);
  assert.equal(isMonthlyAnniversary(new Date('2026-01-15T12:00:00Z'), new Date('2026-01-15T13:00:00Z')), false);
});
