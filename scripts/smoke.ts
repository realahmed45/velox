// npm run smoke — end-to-end check on a throwaway database. No network: no DNS, no websites, no Gemini, no Places.
//   Phase 1: models, job queue, price-data import (made-up sample files in packages/core/test/fixtures)
//   Phase 2: the research pipeline from stored facts to a decision, using the real price files in data/
//   Phase 3: drafts and their checks, the PDF estimate
//   Phase 4: queue, send rules, follow-ups, replies, bounces, unsubscribe, daily report (mail is recorded, never sent)
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.SESSION_SECRET ||= 'smoke-session-secret-smoke-session-secret';
process.env.ENCRYPTION_KEY ||= '0'.repeat(64);
delete process.env.GOOGLE_PLACES_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.RESEND_API_KEY;
process.env.SCAN_MOCK = '1'; // nothing really leaves: the mail transport only records
process.env.BUSINESS_POSTAL_ADDRESS ||= '1 Test Street, Test Town';
process.env.APP_URL = 'https://app.example.test';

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


  // ── Phase 3 ───────────────────────────────────────────────────────────────
  const { draftProspect } = await import('@velox/core/outreach/writer');
  const { queueApproved, processSendQueue, scheduleFollowUps, blockReason, sendManualReply } = await import('@velox/core/outreach/sender');
  const { processIncomingMail } = await import('@velox/core/outreach/inbox');
  const { unsubscribeByToken } = await import('@velox/core/outreach/public');
  const { computeDailyStats, sendDailyReport } = await import('@velox/core/outreach/dailyReport');
  const { nextWindowStart, zonedParts } = await import('@velox/core/outreach/time');
  const { queueDrafts } = await import('@velox/core/research/autopilot');
  const LONDON = 'Europe/London';
  const getProspect = (pid: unknown) => core.Prospect.findById(pid).lean().then((x) => x!);

  assert(tick.draftsQueued === 1 && (await queueDrafts(10)) === 0, 'autopilot queued a draft for the qualified agency, once');
  const drafted = await draftProspect(prospect._id); // no Gemini key in this test: the fixed template is used
  let np = await getProspect(prospect._id);
  assert(drafted.status === 'draft' && drafted.source === 'template' && drafted.problems.length === 0, `draft written and passes the checks (${drafted.problems.join('; ')})`);
  assert(np.draft!.body.includes('Northlight Digital') && np.draft!.body.includes('Asana') && np.draft!.body.includes('HubSpot Sales Hub'), 'the draft names the agency and the tools that were found');
  assert(!/Harvest|ClickUp|Zoho/.test(np.draft!.body) && /\$\d/.test(np.draft!.body) && /estimate/.test(np.draft!.body), 'no assumed tool is named; money is given as an estimate');
  step('writer: draft from the research facts', np.draft!.subject);

  const pdfResult = (await handlers['estimate.pdf']({ _id: null, payload: { prospectId: String(prospect._id) } } as any)) as { bytes: number };
  const pdf = (await core.EstimatePdf.findOne({ prospectId: prospect._id }).lean())!;
  assert(Buffer.from((pdf.pdfData as any).buffer ?? pdf.pdfData).subarray(0, 4).toString() === '%PDF' && pdfResult.bytes > 3000, 'one-page PDF estimate is made and stored');
  step('estimate: PDF made', `${pdfResult.bytes} bytes`);

  // ── Phase 4 ───────────────────────────────────────────────────────────────
  const approve = (pid: unknown) => core.Prospect.updateOne({ _id: pid }, { $set: { status: 'approved', 'draft.approvedAt': new Date() } });
  const addApproved = async (domain: string) => {
    const a = await core.Agency.create({ name: `Agency ${domain}`, domain, country: 'GB', city: 'Leeds', timezone: LONDON, headcountEstimate: 60, headcountConfidence: 'medium', manualDecision: 'qualified', researchedAt: new Date() });
    await core.Contact.create({ agencyId: a._id, email: `hello@${domain}`, generic: true, verifiedMx: true });
    await decide(a._id); // builds the estimate and the prospect, as research does
    await core.Prospect.updateOne({ agencyId: a._id }, { $set: { status: 'approved', draft: { subject: `software costs at ${domain}`, body: `Hi team,\n\nA test email for ${domain}.\n\nAhmed, VELOX` } } });
    return (await core.Prospect.findOne({ agencyId: a._id }).lean())!;
  };
  await approve(prospect._id);
  assert((await queueApproved()).queued === 1, 'the approved email is queued');
  const first = (await core.OutboundEmail.findOne({ prospectId: prospect._id, step: 0 }).lean())!;
  assert(first.bodyText.includes('1 Test Street') && first.bodyText.includes('unsubscribe: https://app.example.test/unsubscribe/') && first.bodyText.includes('Reply "no"'), 'the footer has the postal address and the unsubscribe link');
  assert((await queueApproved()).queued === 0 && (await core.OutboundEmail.countDocuments({ prospectId: prospect._id })) === 1, 'an email is never queued twice');

  let saturday = new Date(Date.now() + 864e5);
  while (zonedParts(saturday, LONDON).weekday !== 6) saturday = new Date(saturday.getTime() + 864e5);
  assert((await processSendQueue(saturday)).sent === 0, 'nothing is sent at the weekend');
  await core.Settings.updateOne({ key: 'global' }, { $set: { pauseAllSending: true } });
  const t1 = nextWindowStart(new Date(), LONDON);
  assert(String((await processSendQueue(t1)).note).includes('paused'), 'the pause-all switch stops sending');
  await core.Settings.updateOne({ key: 'global' }, { $set: { pauseAllSending: false } });
  assert((await processSendQueue(t1)).sent === 1, 'the email is sent inside the window');
  const sentFirst = (await core.OutboundEmail.findById(first._id).lean())!;
  np = await getProspect(prospect._id);
  assert(sentFirst.status === 'sent' && !!sentFirst.messageId && np.status === 'contacted' && String(np.emailAccountId) === String(account._id), 'sent email and prospect are recorded');
  step('sending: window, pause switch, footer', sentFirst.subject);

  const stranger = { _id: new core.Agency()._id, status: 'approved' as const, agencyId: north._id };
  assert(/last 90 days/.test((await blockReason('hello@northlight-example.co.uk', stranger, 0)) ?? ''), 'the same address is not contacted again within 90 days');
  assert(/another email went to northlight-example.co.uk/.test((await blockReason('boss@northlight-example.co.uk', stranger, 0)) ?? ''), 'the same agency domain is not emailed twice within 30 days');
  assert(/personal address/.test((await blockReason('someone@gmail.com', stranger, 0)) ?? ''), 'personal addresses are never emailed');
  assert(/no email address/.test((await blockReason('', stranger, 0)) ?? ''), 'no address, no email');

  const gap = await addApproved('gap-example.co.uk');
  await queueApproved();
  const used = (await core.EmailAccount.findById(account._id).lean())!;
  const gapMinutes = (used.nextSendAt!.getTime() - used.lastSentAt!.getTime()) / 60_000;
  assert(gapMinutes >= 8 && gapMinutes <= 15, 'after a send the account rests for 8 to 15 minutes');
  // The test clock (t1) may be days ahead of the real clock, so place the rest period on the test clock.
  await core.EmailAccount.updateOne({ _id: account._id }, { $set: { nextSendAt: new Date(t1.getTime() + 10 * 60_000) } });
  assert(String((await processSendQueue(t1)).note).includes('No account is free'), 'nothing is sent while the account rests');
  const t2 = nextWindowStart(new Date(t1.getTime() + 16 * 60_000), LONDON);
  assert((await processSendQueue(t2)).sent === 1, 'the next email goes after the gap');
  step('sending: never-send rules and the gap between sends');

  // Follow-ups: nothing after one day; follow-up 1 once 4 business days have passed.
  assert((await scheduleFollowUps(new Date(Date.now() + 864e5), { useAi: false })).scheduled === 0, 'no follow-up after one day');
  const later = new Date(Date.now() + 9 * 864e5);
  assert((await scheduleFollowUps(later, { useAi: false })).scheduled === 2, 'follow-up 1 is written for both silent prospects');
  const follow = (await core.OutboundEmail.findOne({ prospectId: prospect._id, step: 1 }).lean())!;
  assert(follow.subject === sentFirst.subject && follow.threadKey === sentFirst.messageId && String(follow.emailAccountId) === String(account._id), 'the follow-up stays in the same thread and account');
  assert(/send it/i.test(follow.bodyText) && follow.bodyText.includes('unsubscribe:'), 'follow-up 1 offers the one-page estimate and carries the footer');

  // Northlight replies "send it": interested, follow-up cancelled, PDF job queued. Nothing is answered automatically.
  const mail = (from: string, subject: string, body: string, extra = '') => `From: ${from}\r\nTo: sender1@gmail.com\r\nSubject: ${subject}\r\nMessage-ID: <${Math.random().toString(36).slice(2)}@mail.test>\r\n${extra}Content-Type: text/plain\r\n\r\n${body}\r\n`;
  const box = account.toObject() as any;
  let kind = await processIncomingMail(box, mail('Jane <hello@northlight-example.co.uk>', `Re: ${sentFirst.subject}`, 'Yes please, send it over.\n\nOn Mon, 7 Dec 2026, Ahmed wrote:\n> Hi team', `In-Reply-To: ${sentFirst.messageId}\r\nReferences: ${sentFirst.messageId}\r\n`), { useAi: false });
  const reply = (await core.InboundReply.findOne({ prospectId: prospect._id }).lean())!;
  np = await getProspect(prospect._id);
  assert(kind === 'reply' && reply.classification === 'interested' && reply.bodyText === 'Yes please, send it over.' && !reply.handled && np.status === 'interested', 'an interested reply is matched by its thread and highlighted');
  assert((await core.OutboundEmail.findById(follow._id).lean())!.status === 'cancelled', 'a reply stops the follow-ups');
  assert(!!(await core.Job.exists({ type: 'estimate.pdf', status: 'pending' })), 'the PDF estimate is prepared for review');
  assert((await core.OutboundEmail.countDocuments({ prospectId: prospect._id, status: { $in: ['scheduled', 'sent'] }, step: { $gt: 0 } })) === 0, 'no automatic answer is sent');
  await sendManualReply(String(reply._id), 'Hi Jane, here is the one-page estimate.\n\nAhmed', { attachEstimate: true });
  const answered = (await core.InboundReply.findById(reply._id).lean())!;
  assert(answered.handled && answered.responses[0].withEstimate === true && !!(await getProspect(prospect._id)).estimateSentAt, 'Ahmed replies from the dashboard with the PDF attached');
  step('replies: interested reply, follow-ups stopped, manual answer with the PDF');

  // The other prospect: follow-up goes out, then an out-of-office note, then "no".
  const tf = nextWindowStart(later, LONDON);
  assert((await processSendQueue(tf)).sent === 1 && (await getProspect(gap._id)).status === 'followed_up', 'the follow-up is sent');
  kind = await processIncomingMail(box, mail('hello@gap-example.co.uk', 'Automatic reply: software costs', 'I am away until Monday.'), { useAi: false });
  let gp = await getProspect(gap._id);
  assert(kind === 'reply' && gp.status === 'followed_up' && gp.followUpNotBefore! > new Date(Date.now() + 6 * 864e5), 'out of office: the next follow-up is pushed back 7 days');
  kind = await processIncomingMail(box, mail('hello@gap-example.co.uk', 'Re: software costs', 'Thanks, but not for us.'), { useAi: false });
  gp = await getProspect(gap._id);
  assert(gp.status === 'not_interested' && (await core.isSuppressed('anyone@gap-example.co.uk')), '"no" is permanent and covers the whole agency');
  assert(/do-not-contact/.test((await blockReason('hello@gap-example.co.uk', { _id: gap._id, status: 'approved', agencyId: gap.agencyId }, 0)) ?? ''), 'a suppressed address can never be queued again');

  // A bounce: marked, suppressed, and counted against the account.
  const bouncer = await addApproved('bounce-example.co.uk');
  await queueApproved();
  assert((await processSendQueue(nextWindowStart(new Date(tf.getTime() + 20 * 60_000), LONDON))).sent === 1, 'third email sent');
  kind = await processIncomingMail(box, mail('Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'Delivery Status Notification (Failure)', 'Address not found.\nFinal-Recipient: rfc822; hello@bounce-example.co.uk\nStatus: 5.1.1'), { useAi: false });
  assert(kind === 'bounce' && (await getProspect(bouncer._id)).status === 'bounced' && (await core.isSuppressed('hello@bounce-example.co.uk')) && !(await core.isSuppressed('other@bounce-example.co.uk')), 'a bounce suppresses that address only');
  step('replies: out of office, "no", bounce');

  // Unsubscribe link.
  assert((await unsubscribeByToken('not-a-token')) === false, 'a made-up unsubscribe link does nothing');
  assert((await unsubscribeByToken(core.makeUnsubscribeToken(String(prospect._id)))) === true, 'the unsubscribe link works');
  assert((await getProspect(prospect._id)).status === 'unsubscribed' && (await core.isSuppressed('boss@northlight-example.co.uk')), 'unsubscribe is permanent and covers the whole agency');
  assert((await decide(north._id)).skipReason === 'On the do-not-contact list', 'an unsubscribed agency can never qualify again');
  step('unsubscribe: link honoured for good');

  const day = await computeDailyStats();
  assert(day.emailsSent === 4 && day.followUpsSent === 1 && day.bounces === 1 && day.replies.interested === 1 && day.replies.not_interested === 1 && day.replies.out_of_office === 1 && day.interested.length === 1, `daily numbers (${JSON.stringify(day.replies)}, sent ${day.emailsSent})`);
  assert(day.sentByAccount[0].sent === 4 && day.sentByAccount[0].limit === 5, 'sent per account against the week-1 limit of 5');
  const report = await sendDailyReport();
  assert(report.emailed === false && !!(await core.DailyReport.exists({ date: day.date })), 'the daily report is saved (not emailed without a Resend key)');
  step('daily report', { sent: day.emailsSent, replies: day.repliesTotal, bounces: day.bounces });

  await core.disconnectDb();
  await mongo.stop();
  fs.rmSync(dbPath, { recursive: true, force: true });
  console.log('\nALL PHASE 1 TO 4 CHECKS PASSED');
}
main().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
