// npm run smoke — Phase 1 check on a throwaway database: models, job queue and the price-data import.
// Uses the made-up sample files in packages/core/test/fixtures, never the real data folder.
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.SESSION_SECRET ||= 'smoke-session-secret-smoke-session-secret';
process.env.ENCRYPTION_KEY ||= '0'.repeat(64);

async function main() {
  const dbPath = path.resolve('tmp-smoke', `db-${Date.now()}`);
  fs.mkdirSync(dbPath, { recursive: true });
  const mongo = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = mongo.getUri('velox_smoke');
  const core = await import('@velox/core');
  const { handlers } = await import('../apps/worker/src/handlers');
  await core.connectDb();
  const step = (name: string, detail: unknown = '') => console.log(`✔ ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
  const assert = (cond: unknown, msg: string) => {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  };
  const fixture = (name: string) => fs.readFileSync(path.resolve('packages/core/test/fixtures', name), 'utf8');

  // 1. Queue
  await core.enqueue('test.echo', { message: 'hello' });
  const job = (await core.claimNextJob('smoke'))!;
  await core.completeJob(job._id, await handlers['test.echo'](job));
  assert((await core.Job.findById(job._id).lean())?.status === 'done', 'test job ran');
  step('queue: test job ran');

  // 2. Price data import
  const res = await core.importData({ toolsCsv: fixture('tools.sample.csv'), replacementsCsv: fixture('replacements.sample.csv') });
  assert(res.tools.imported === 3 && res.replacements.imported === 2, 'sample rows imported');
  const pm = (await core.Tool.findOne({ key: 'sample-pm-tool' }).lean())!;
  assert(pm.pricePerSeatUsd === 12.5 && pm.replaceable && pm.replacement === 'OpenProject' && pm.detectionScriptHosts.length === 2 && pm.raw.price_checked === '2026-12-04', 'tool fields mapped');
  const crm = (await core.Tool.findOne({ key: 'sample-crm-sales-edition' }).lean())!;
  assert(crm.pricePerSeatUsd === 1090 && crm.detectionDnsTxt[0] === 'sample-crm-developer-verification', 'quoted cells and thousands separators');
  const acc = (await core.Tool.findOne({ key: 'sample-accounting' }).lean())!;
  assert(acc.flatMonthlyUsd === 65 && acc.pricePerSeatUsd === null && !acc.replaceable, 'flat price, not replaceable');
  assert((await core.Replacement.findOne({ key: 'outline' }).lean())!.allowedForClients === false, 'forbidden licence is marked not for clients');
  assert((await core.Replacement.findOne({ key: 'openproject' }).lean())!.allowedForClients === true, 'allowed project');
  // Re-import with one row removed: the CSV is the source of truth.
  await core.importTools(fixture('tools.sample.csv').split('\n').slice(0, 3).join('\n'));
  assert((await core.Tool.countDocuments()) === 2, 'rows removed from the CSV are removed from the database');
  assert((await core.getSettings()).dataImportedAt, 'import time recorded');
  const bad = await core.importTools('foo,bar\n1,2');
  assert(bad.imported === 0 && bad.problems.length === 1, 'a file without a name column is rejected with a reason');
  step('price data import', { columns: res.tools.columnsUsed });

  // 3. Models: one record of each, with the uniqueness rules that matter
  const agency = await core.Agency.create({ name: 'Northlight Digital', domain: 'northlight-example.co.uk', website: 'https://northlight-example.co.uk', city: 'Leeds', country: 'UK', source: 'manual' });
  let duplicate = false;
  await core.Agency.create({ name: 'Northlight (copy)', domain: 'northlight-example.co.uk' }).catch((e) => (duplicate = e?.code === 11000));
  assert(duplicate, 'agencies are deduplicated by domain');
  await core.Agency.create({ name: 'No Website One' });
  await core.Agency.create({ name: 'No Website Two' });
  const contact = await core.Contact.create({ agencyId: agency._id, firstName: 'Sam', email: 'Hello@Northlight-Example.co.uk', sourceUrl: 'https://northlight-example.co.uk/contact', generic: true });
  assert(contact.email === 'hello@northlight-example.co.uk', 'emails stored lower-case');
  await core.ToolDetection.create({ agencyId: agency._id, toolKey: 'sample-pm-tool', toolName: 'Sample PM Tool', category: 'Project management', confidence: 'confirmed', evidence: [{ type: 'dns_txt', detail: 'sample-pm-verification=abc' }] });
  await core.CostEstimate.create({ agencyId: agency._id, headcount: 50, lines: [{ toolKey: 'sample-pm-tool', toolName: 'Sample PM Tool', category: 'Project management', seats: 50, pricePerSeatUsd: 12.5, monthlyUsd: 625, source: 'detected', confidence: 'confirmed', replaceable: true, replacement: 'OpenProject' }], monthlyBaseUsd: 625, replaceableBaseUsd: 625, veloxFeeUsd: core.veloxFee(625), savingMonthlyUsd: 625 - core.veloxFee(625) });
  const prospect = await core.Prospect.create({ agencyId: agency._id, contactId: contact._id, email: contact.email });
  const account = await core.EmailAccount.create({ address: 'sender1@gmail.com', appPasswordEncrypted: core.encryptSecret('abcd efgh ijkl mnop') });
  assert(core.decryptSecret(account.appPasswordEncrypted) === 'abcd efgh ijkl mnop' && !account.appPasswordEncrypted.includes('abcd'), 'app password encrypted at rest');
  await core.OutboundEmail.create({ prospectId: prospect._id, toAddress: contact.email, toDomain: agency.domain, subject: 'software costs at Northlight', bodyText: 'test', scheduledFor: new Date() });
  await core.InboundReply.create({ prospectId: prospect._id, emailAccountId: account._id, fromAddress: contact.email, classification: 'interested' });
  await core.Suppression.create({ email: 'stop@example.com', reason: 'unsubscribe' });
  await core.Client.create({ name: 'Existing Client', domain: 'client-example.com' });
  step('models: agency, contact, detection, estimate, prospect, account, emails, suppression, client');

  await core.disconnectDb();
  await mongo.stop();
  fs.rmSync(dbPath, { recursive: true, force: true });
  console.log('\nPHASE 1 CHECKS PASSED');
}
main().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
