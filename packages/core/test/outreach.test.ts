import assert from 'node:assert/strict';
import { test } from 'node:test';
import { factsFrom, offerRange, staffBand } from '../src/outreach/facts';
import { stripQuoted } from '../src/outreach/inbox';
import { isPersonalAddress } from '../src/outreach/suppress';
import { cleanBody, cleanSubject, dollarAmounts, draftProblems, templateFirst, templateFollowUp } from '../src/outreach/writer';

const line = (over: Record<string, unknown>) => ({
  toolKey: 'asana', toolName: 'Asana', category: 'Project management', pricing: 'seat', seats: 50, seatsLow: 45, seatsHigh: 50, pricePerSeatUsd: 24.99, monthlyLowUsd: 600, monthlyUsd: 1250, monthlyHighUsd: 1500,
  source: 'detected', confidence: 'confirmed', offer: 'phase1', replaceable: true, replacement: 'OpenProject', counted: true, note: '', ...over,
});
const estimate: any = {
  headcount: 52,
  lines: [line({}), line({ toolKey: 'harvest', toolName: 'Harvest', category: 'Time tracking', source: 'assumed', confidence: 'assumed', monthlyLowUsd: 400, monthlyUsd: 500, monthlyHighUsd: 700, pricePerSeatUsd: 11 }), line({ toolKey: 'slack', toolName: 'Slack', category: 'Team chat', replaceable: false, offer: 'later' })],
  replaceableLowUsd: 600, replaceableBaseUsd: 1750, replaceableHighUsd: 2200,
};
const detections: any[] = [
  { toolKey: 'asana', toolName: 'Asana', category: 'Project management', confidence: 'confirmed' },
  { toolKey: 'slack', toolName: 'Slack', category: 'Team chat', confidence: 'confirmed' },
  { toolKey: 'harvest', toolName: 'Harvest', category: 'Time tracking', confidence: 'assumed' },
];
const facts = factsFrom({ name: 'Northlight Digital', city: 'Leeds' }, estimate, detections);

test('facts: only tools that were seen, an honest range, a staff band', () => {
  assert.deepEqual(facts.tools.map((t) => t.name), ['Asana', 'Slack']); // the assumed Harvest is never listed
  assert.equal(facts.tools[0].replaceable, true);
  assert.equal(facts.tools[1].replaceable, false);
  assert.equal(facts.basis, 'found');
  // Evidence-only low (600) is under half of the middle figure, so the middle figure is the low end.
  assert.equal(facts.rangeLowUsd, 1800);
  assert.equal(facts.rangeHighUsd, 2200);
  assert.match(facts.rangeCovers, /Asana.*time tracking.*assumed/);
  assert.equal(facts.staffBand, '50–60');
  assert.equal(staffBand(40), '40–50');
  assert.deepEqual(facts.seatExample, { name: 'Asana', pricePerSeatUsd: 25, tenHiresUsd: 250 });
  assert.equal(facts.firstName, '');
});

test('facts: nothing replaceable seen means no product may be named', () => {
  const typical = factsFrom({ name: 'Quiet Co', city: '' }, { ...estimate, lines: estimate.lines.filter((l: any) => l.toolKey !== 'asana') }, detections.filter((d) => d.toolKey !== 'asana'));
  assert.equal(typical.basis, 'typical');
  assert.equal(typical.seatExample, null);
  assert.equal(draftProblems(typical, templateFirst(typical)).length, 0);
});

test('offer range for the PDF: fee is 25% with a floor of $399', () => {
  assert.deepEqual(offerRange(estimate), { billLow: 1750, billHigh: 2200, feeLow: 438, feeHigh: 550, savingLow: 1312, savingHigh: 1650 });
  assert.equal(offerRange({ replaceableLowUsd: 900, replaceableBaseUsd: 1000, replaceableHighUsd: 1200 }).feeLow, 399);
});

test('dollar amounts are read from every way of writing them', () => {
  assert.deepEqual(dollarAmounts('likely $3,000–4,500 a month'), [3000, 4500]);
  assert.deepEqual(dollarAmounts('about $1,800 to $2,200'), [1800, 2200]);
  assert.deepEqual(dollarAmounts('$3.5k or $25 per seat'), [3500, 25]);
  assert.deepEqual(dollarAmounts('no money here, 20 minutes'), []);
});

test('the templates pass their own checks', () => {
  assert.deepEqual(draftProblems(facts, templateFirst(facts), 0), []);
  assert.deepEqual(draftProblems(facts, templateFollowUp(facts, 1), 1), []);
  assert.deepEqual(draftProblems(facts, templateFollowUp(facts, 2), 2), []);
  assert.match(templateFollowUp(facts, 2).body, /will not write again/);
});

test('a draft is rejected for an invented tool, an invented figure, a link, hype or a fake reply subject', () => {
  const good = templateFirst(facts);
  const has = (draft: { subject?: string; body: string }, text: RegExp) => assert.ok(draftProblems(facts, draft, 0).some((p) => text.test(p)), `expected a problem matching ${text}: ${draftProblems(facts, draft, 0).join(' | ')}`);
  has({ ...good, body: good.body.replace('Asana', 'Asana and HubSpot') }, /names HubSpot/);
  has({ ...good, body: good.body.replace('Asana', 'Asana and Harvest') }, /names Harvest/); // assumed, so it may not be named
  has({ ...good, body: good.body.replace('$1,800', '$5,000') }, /\$5,000.*not a figure/);
  has({ ...good, body: `${good.body}\nSee https://velox.click/pricing` }, /link/);
  has({ ...good, body: good.body.replace('I run VELOX.', 'Act now, I run VELOX.') }, /hype/);
  has({ ...good, subject: 'Re: our call' }, /pretends/);
  has({ ...good, subject: 'a very long subject line that keeps going on' }, /subject/);
  has({ ...good, body: good.body.replace('open-source equivalents', 'OpenProject') }, /OpenProject/);
  has({ ...good, body: 'Hi, too short. Ahmed, VELOX' }, /words/);
  has({ ...good, body: good.body.replace(/roughly |about |That is an estimate, not your real bill\./g, '') }, /as fact/);
  // Slack was found, so naming it is allowed. "notion" as an ordinary word is not the product.
  assert.deepEqual(draftProblems(facts, { ...good, body: good.body.replace('I run VELOX.', 'I run VELOX (you also use Slack; no notion what you pay).') }, 0), []);
});

test('model output is forced to plain text', () => {
  assert.equal(cleanBody('**Hi** there\n\n\n\nsee [our site](https://x.com/a) or www.x.com now\n\nAhmed\nVELOX'), 'Hi there\n\nsee our site or  now\n\nAhmed, VELOX');
  assert.equal(cleanSubject('Re: Fwd: "software costs"\n at Acme'), 'software costs  at Acme');
});

test('personal mailboxes are recognised; company addresses are not', () => {
  assert.equal(isPersonalAddress('jane@gmail.com'), true);
  assert.equal(isPersonalAddress('jane@hotmail.co.uk'), true);
  assert.equal(isPersonalAddress('hello@northlight.co.uk'), false);
  assert.equal(isPersonalAddress('team@mailbird-agency.com'), false);
});

test('quoted history is removed from a reply', () => {
  assert.equal(stripQuoted('Yes, send it.\n\nOn Mon, 7 Dec 2026 at 10:00, Ahmed <a@b.com> wrote:\n> Hi team,\n> ...'), 'Yes, send it.');
  assert.equal(stripQuoted('Not for us.\n> old text\nThanks'), 'Not for us.\nThanks');
});

test('which published address a first email goes to', async () => {
  const { addressScore } = await import('../src/outreach/suppress');
  assert.equal(addressScore('hello@agency.co.uk'), 3);
  assert.equal(addressScore('newbusiness@agency.co.uk'), 3);
  assert.equal(addressScore('jane.smith@agency.co.uk'), 2);
  for (const wrong of ['hr@agency.co', 'dprpodcast@agency.co.uk', 'careers@agency.com', 'press.office@agency.com', 'accounts@agency.com', 'no-reply@agency.com']) assert.equal(addressScore(wrong), 0, wrong);
});

test('certainty wording is rejected; each agency gets its own shape', async () => {
  const { shapeFor } = await import('../src/outreach/writer');
  const good = templateFirst(facts);
  assert.ok(draftProblems(facts, { ...good, body: good.body.replace('it looks like', 'clearly') }, 0).some((p) => /certainty/.test(p)));
  assert.deepEqual(shapeFor('Impression'), shapeFor('Impression'));
  assert.ok(new Set(['Impression', 'connective3', 'Embryo', 'Propellernet', 'Digitaloft', 'Distinctly'].map((n) => shapeFor(n).opening)).size >= 3);
});
