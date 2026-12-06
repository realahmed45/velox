// npm run smoke — end-to-end check on a throwaway database. No network: no DNS, no websites, no Gemini, no Places.
//   Phase 1: models, job queue, price-data import (made-up sample files in packages/core/test/fixtures)
//   Phase 2: the research pipeline from stored facts to a decision, using the real price files in data/
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.SESSION_SECRET ||= 'smoke-session-secret-smoke-session-secret';
process.env.ENCRYPTION_KEY ||= '0'.repeat(64);
delete process.env.GOOGLE_PLACES_API_KEY;

async function main() {
  const dbPath = path.resolve('tmp-smoke', `db-${Date.now()}`);
  fs.mkdirSync(dbPath, { recursive: true });
  const mongo = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = mongo.getUri('velox_smoke');
  const core = await import('@velox/core');
  const { handlers } = await import('../apps/worker/src/handlers');
  const { importAgenciesCsv } = await import('@velox/core/research/leads');
  const { decide } = await import('@velox/core/research/decide');
  const { autopilotTick, queueResearch } = await import('@velox/core/research/autopilot');
  const { marketStats, recommendMarket } = await import('@velox/core/research/stats');
  await core.connectDb();
  const step = (name: string, detail: unknown = '') => console.log(`✔ ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
  const assert = (cond: unknown, msg: string) => {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  };
  const fixture = (name: string) => fs.readFileSync(path.resolve('packages/core/test/fixtures', name), 'utf8');

  // ── Phase 1 ───────────────────────────────────────────────────────────────
  await core.enqueue('test.echo', { message: 'hello' });
  const job = (await core.claimNextJob('smoke'))!;
  await core.completeJob(job._id, await handlers['test.echo'](job));
  assert((await core.Job.findById(job._id).lean())?.status === 'done', 'test job ran');
  step('queue: test job ran');

  const res = await core.importData({ toolsCsv: fixture('tools.sample.csv'), replacementsCsv: fixture('replacements.sample.csv') });
  assert(res.tools.imported === 3 && res.replacements.imported === 2, 'sample rows imported');
  const pm = (await core.Tool.findOne({ key: 'sample-pm-tool' }).lean())!;
  assert(pm.pricePerSeatUsd === 12.5 && pm.pricing === 'seat' && pm.group === 'project' && pm.detectionScriptHosts.length === 2 && pm.raw.price_checked === '2026-12-04', 'tool fields mapped');
  assert(pm.offer === 'later' && !pm.replaceable, 'a tool outside the Phase 1 offer is not marked replaceable');
  const crm = (await core.Tool.findOne({ key: 'sample-crm-sales-edition' }).lean())!;
  assert(crm.pricePerSeatUsd === 1090 && crm.signatures.txt[0] === 'sample-crm-developer-verification', 'quoted cells and thousands separators');
  const acc = (await core.Tool.findOne({ key: 'sample-accounting' }).lean())!;
  assert(acc.flatMonthlyUsd === 65 && acc.pricePerSeatUsd === null && acc.pricing === 'flat', 'flat price');
  assert((await core.Replacement.findOne({ key: 'outline' }).lean())!.allowedForClients === false, 'forbidden licence is marked not for clients');
  step('price data: sample files imported');

  const account = await core.EmailAccount.create({ address: 'sender1@gmail.com', appPasswordEncrypted: core.encryptSecret('abcd efgh ijkl mnop') });
  assert(core.decryptSecret(account.appPasswordEncrypted) === 'abcd efgh ijkl mnop' && !account.appPasswordEncrypted.includes('abcd'), 'app password encrypted at rest');
  step('models: email account secret encrypted');

  // ── Phase 2 ───────────────────────────────────────────────────────────────
  const real = (name: string) => fs.readFileSync(path.resolve('data', name), 'utf8');
  const realImport = await core.importData({ toolsCsv: real('agencies_tools.csv'), replacementsCsv: real('opensource_replacements.csv') });
  assert(realImport.tools.imported === 36 && realImport.replacements.imported === 38, 'real price files: 36 tools and 38 replacements');
  assert((await core.Tool.countDocuments({ offer: 'phase1' })) === 19, '19 tools are in the Phase 1 offer');
  for (const name of ['n8n', 'Outline', 'Windmill', 'AFFiNE', 'Invoice Ninja v5']) {
    assert((await core.Replacement.findOne({ name }).lean())?.allowedForClients === false, `${name} is never hosted for clients`);
  }
  step('price data: real files imported', realImport.tools.imported + ' tools, ' + realImport.replacements.imported + ' replacements');

  // A list pasted by hand: one per domain, country and time zone filled in.
  const list = 'Agency,Website,City,Country,Employees\nNorthlight Digital,https://www.northlight-example.co.uk/,Leeds,UK,50 - 249\nNorthlight copy,northlight-example.co.uk,Leeds,UK,\nTiny Studio,tiny-example.co.uk,Bristol,UK,2 - 9\nBig Network,big-example.com,London,UK,\nQuiet Agency,quiet-example.co.uk,Manchester,UK,\nNo site,facebook.com/nosite,London,UK,';
  const imported = await importAgenciesCsv(list);
  assert(imported.added === 4 && imported.duplicates === 1 && imported.problems.length === 1, 'CSV list: 4 added, 1 duplicate, 1 without a real website');
  const north = (await core.Agency.findOne({ domain: 'northlight-example.co.uk' }).lean())!;
  assert(north.country === 'GB' && north.timezone === 'Europe/London' && north.sizeBand === '50 - 249' && north.source === 'csv', 'agency fields from the CSV');
  step('leads: CSV list imported and deduplicated by domain');

  // Northlight: 70 staff, three tools found → qualified, with a prospect and a contact.
  const id = (domain: string) => core.Agency.findOne({ domain }).lean().then((a) => a!._id);
  const detect = (agencyId: unknown, toolKey: string, toolName: string, confidence: 'confirmed' | 'likely', priced = true) =>
    core.ToolDetection.create({ agencyId, toolKey, toolName, category: '', confidence, priced, evidence: [{ type: 'dns_txt', detail: 'smoke test' }] });
  await core.Agency.updateOne({ _id: north._id }, { $set: { headcountEstimate: 70, headcountSource: 'The website says: “a team of 70”', headcountConfidence: 'medium', researchedAt: new Date() } });
  await detect(north._id, 'asana', 'Asana', 'confirmed');
  await detect(north._id, 'hubspot-sales-hub', 'HubSpot Sales Hub', 'likely');
  await detect(north._id, 'slack', 'Slack', 'confirmed');
  await detect(north._id, 'zoho', 'Zoho', 'confirmed', false);
  await core.Contact.create({ agencyId: north._id, email: 'hello@northlight-example.co.uk', generic: true, verifiedMx: true, sourceUrl: 'https://northlight-example.co.uk/contact' });
  let outcome = await decide(north._id);
  const est = (await core.CostEstimate.findOne({ agencyId: north._id }).lean())!;
  // Asana 70 × 24.99 = 1749, HubSpot Sales 8 × 90 = 720, Harvest (assumed) 60 × 9 = 540 → replaceable 3009; Slack is not in the offer.
  assert(outcome.status === 'qualified' && est.replaceableBaseUsd === 3009, `Northlight qualifies on a replaceable bill of 3009 (got ${est.replaceableBaseUsd})`);
  assert(est.veloxFeeUsd === 752 && est.savingMonthlyUsd === 2257 && est.savingYearlyUsd === 2257 * 12, 'fee is 25% and the saving follows');
  assert(est.lines.find((l) => l.toolKey === 'harvest')?.source === 'assumed' && !est.lines.some((l) => l.toolKey === 'clickup'), 'time tracker assumed; no second project tool added');
  assert(est.lines.find((l) => l.toolKey === 'slack')?.replaceable === false && !est.lines.some((l) => l.toolKey === 'zoho'), 'Slack is "later"; a tool without a price has no line');
  assert(est.monthlyLowUsd < est.monthlyBaseUsd && est.monthlyBaseUsd < est.monthlyHighUsd, 'low < middle < high');
  const prospect = (await core.Prospect.findOne({ agencyId: north._id }).lean())!;
  assert(prospect.status === 'qualified' && prospect.email === 'hello@northlight-example.co.uk', 'a prospect is created with the published address');
  step('research: qualified agency', { replaceable: est.replaceableBaseUsd, fee: est.veloxFeeUsd, savingPerYear: est.savingYearlyUsd });

  // Every skip rule gives its own reason.
  const reasonFor = async (domain: string, set: Record<string, unknown>) => {
    await core.Agency.updateOne({ domain }, { $set: { researchedAt: new Date(), ...set } });
    return decide(await id(domain));
  };
  outcome = await reasonFor('tiny-example.co.uk', { headcountEstimate: 12, headcountConfidence: 'medium' });
  assert(outcome.status === 'skipped' && outcome.skipReason.startsWith('Too small'), 'under 30 staff is skipped');
  outcome = await reasonFor('big-example.com', { headcountEstimate: 60, headcountConfidence: 'medium', holdingGroup: 'WPP' });
  assert(outcome.status === 'skipped' && outcome.skipReason.includes('WPP'), 'part of a holding group is skipped');
  outcome = await reasonFor('quiet-example.co.uk', {});
  assert(outcome.status === 'researched' && outcome.skipReason.includes('Team size not found'), 'no headcount: waits for one instead of guessing');
  outcome = await reasonFor('quiet-example.co.uk', { headcountEstimate: 40, headcountConfidence: 'medium' });
  assert(outcome.status === 'skipped' && outcome.skipReason.includes('under the $1,500'), 'bill too small is skipped (40 staff, nothing found: $1,040)');
  outcome = await reasonFor('quiet-example.co.uk', { manualDecision: 'qualified' });
  assert(outcome.status === 'qualified', 'Ahmed can qualify an agency by hand');
  await core.Client.create({ name: 'Quiet Agency', domain: 'quiet-example.co.uk' });
  outcome = await decide(await id('quiet-example.co.uk'));
  assert(outcome.status === 'skipped' && outcome.skipReason === 'Already a client', 'a client is never qualified, even by hand');
  assert((await core.Prospect.findOne({ agencyId: await id('quiet-example.co.uk') }).lean())?.status === 'skipped', 'its prospect is withdrawn');
  step('research: skip rules (size, group, bill, client) and the manual override');

  // Campaigns and autopilot (no Places key in this test: it must say so, not fail).
  const campaign = await core.Campaign.create({ name: 'UK test', country: 'GB', cities: ['London', 'Leeds'] });
  await core.Agency.create({ name: 'Waiting One', domain: 'waiting-one-example.co.uk', country: 'GB', city: 'London', campaignId: campaign._id });
  assert((await autopilotTick()).autopilot === 'off', 'autopilot does nothing while switched off');
  await core.Settings.updateOne({ key: 'global' }, { $set: { autopilot: true } }, { upsert: true });
  const tick = await autopilotTick();
  assert(tick.researchQueued === 1 && String(tick.search).includes('Places key missing'), 'autopilot queues research and reports the missing Places key');
  assert((await queueResearch(10)) === 0, 'an agency is never queued twice');
  step('autopilot: queues waiting agencies, respects the daily limit', tick);

  const stats = await marketStats();
  const gb = stats.find((s) => s.code === 'GB')!;
  assert(gb.found === 5 && gb.qualified === 1 && gb.cities.find((c) => c.city === 'Leeds')?.qualified === 1 && gb.avgReplaceableUsd === 3009, 'statistics per country and city');
  assert(recommendMarket(stats).code === 'GB', 'UK is suggested until other countries are measured');
  step('statistics: per country and per city', { found: gb.found, qualified: gb.qualified });

  await core.disconnectDb();
  await mongo.stop();
  fs.rmSync(dbPath, { recursive: true, force: true });
  console.log('\nPHASE 1 AND 2 CHECKS PASSED');
}
main().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
