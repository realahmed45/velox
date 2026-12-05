import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { SEND_RULES, veloxFee } from '../src/config/index';
import { firstNumber, parseCsv, slug, splitList } from '../src/data/csv';
import { normalizeDomain } from '../src/domain';
import { dailyLimitFor } from '../src/outreach/accounts';
import { addBusinessDays, isWithinSendWindow } from '../src/outreach/time';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

test('CSV: quoted cells, commas inside quotes, blank lines', () => {
  const rows = parseCsv(fixture('tools.sample.csv'));
  assert.equal(rows.length, 3);
  assert.equal(rows[1].tool, 'Sample CRM, Sales edition');
  assert.equal(rows[0].detection_script_hosts, 'cdn.samplepm.example; app.samplepm.example');
  assert.deepEqual(parseCsv('a,b\r\n"x ""quoted""","line\nbreak"\r\n\r\n'), [{ a: 'x "quoted"', b: 'line\nbreak' }]);
  assert.deepEqual(parseCsv('﻿name\nA'), [{ name: 'A' }]);
});

test('CSV helpers', () => {
  assert.equal(firstNumber('$12.50 / seat'), 12.5);
  assert.equal(firstNumber('1,090'), 1090);
  assert.equal(firstNumber(''), null);
  assert.deepEqual(splitList('a.com; b.com | c.com'), ['a.com', 'b.com', 'c.com']);
  assert.equal(slug('HubSpot Sales & Marketing'), 'hubspot-sales-and-marketing');
});

test('VELOX fee: 25% of the replaced bill, minimum $399', () => {
  assert.equal(veloxFee(1000), 399);
  assert.equal(veloxFee(1596), 399);
  assert.equal(veloxFee(4000), 1000);
});

test('domain normalising', () => {
  assert.equal(normalizeDomain('https://www.Example.co.uk/about'), 'example.co.uk');
  assert.equal(normalizeDomain('agency.com'), 'agency.com');
  assert.equal(normalizeDomain('not a domain'), '');
  assert.equal(normalizeDomain(''), '');
});

test('ramp-up: 5 → 10 → 18 a day, never above 20', () => {
  const now = new Date('2026-12-07T12:00:00Z');
  const startedDaysAgo = (d: number) => new Date(now.getTime() - d * 864e5);
  assert.equal(dailyLimitFor(startedDaysAgo(0), now), 5);
  assert.equal(dailyLimitFor(startedDaysAgo(8), now), 10);
  assert.equal(dailyLimitFor(startedDaysAgo(30), now), 18);
  assert.ok(Math.max(...SEND_RULES.rampPerDay) <= SEND_RULES.hardMaxPerDay);
});

test('send window is Monday to Friday, 9 to 5 in the recipient time zone', () => {
  assert.equal(isWithinSendWindow(new Date('2026-12-07T10:00:00Z'), 'Europe/London'), true); // Monday 10:00
  assert.equal(isWithinSendWindow(new Date('2026-12-07T18:00:00Z'), 'Europe/London'), false); // Monday 18:00
  assert.equal(isWithinSendWindow(new Date('2026-12-06T10:00:00Z'), 'Europe/London'), false); // Sunday
  assert.equal(isWithinSendWindow(new Date('2026-12-07T10:00:00Z'), 'America/New_York'), false); // 05:00 in New York
});

test('follow-ups count business days (4, then 6 more)', () => {
  const friday = new Date('2026-12-04T12:00:00Z');
  assert.equal(addBusinessDays(friday, SEND_RULES.followUpBusinessDays[0], 'Europe/London').toISOString().slice(0, 10), '2026-12-10');
});
