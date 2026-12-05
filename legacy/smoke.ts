// End-to-end smoke test with NO external services: in-memory MongoDB + mock AI engines.
// Usage: npm run smoke   (writes sample PDFs to ./tmp-smoke/)
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.SCAN_MOCK = '1';
process.env.SESSION_SECRET ??= 'smoke-test-session-secret-0123456789';
process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);
process.env.BUSINESS_POSTAL_ADDRESS ??= '1 Test Street, Test City';
process.env.APP_URL ??= 'http://localhost:3000';
process.env.RESEND_API_KEY = '';

async function main() {
  // Keep the throwaway database inside the repo folder (the system temp drive may be full).
  const dbPath = path.resolve('tmp-smoke', `db-${Date.now()}`);
  fs.mkdirSync(dbPath, { recursive: true });
  const mongo = await MongoMemoryServer.create({ instance: { dbPath, storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = mongo.getUri('velox_smoke');
  const core = await import('@velox/core');
  const { handlers } = await import('../apps/worker/src/handlers');
  await core.connectDb();
  const out = path.resolve('tmp-smoke');
  fs.mkdirSync(out, { recursive: true });
  const step = (name: string, detail: unknown = '') => console.log(`✔ ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
  const assert = (cond: unknown, msg: string) => {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  };
  const runJobs = async () => {
    for (let job = await core.claimNextJob('smoke'); job; job = await core.claimNextJob('smoke')) {
      try {
        await core.completeJob(job._id, await handlers[job.type as core.JobType](job));
      } catch (err) {
        await core.failJob({ ...job, maxAttempts: 1 }, err);
        throw new Error(`Job ${job.type} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
  };

  // 1. Queue
  await core.enqueue('test.echo', { message: 'hello' });
  await runJobs();
  assert((await core.Job.findOne({ type: 'test.echo' }).lean())?.status === 'done', 'test job ran');
  step('queue: test job ran');

  // 2. Free scan → lead → PDF report
  const { scanId } = await core.startFreeScan({ businessName: 'Northgate Dentist', city: 'Manchester', niche: 'dentist', website: 'https://northgate-example.com', ip: '1.2.3.4' });
  await runJobs();
  const scan = await core.Scan.findById(scanId).lean();
  assert(scan?.status === 'done', `free scan done (status ${scan?.status}, ${scan?.error})`);
  assert(scan!.results.length === 15, `3 queries x 5 engines = 15 results (got ${scan!.results.length})`);
  step('free scan', { score: scan!.score, mentions: scan!.mentions, total: scan!.total, competitors: scan!.competitors.slice(0, 3).map((c) => c.name) });
  const view = core.publicScanView(scan as core.ScanDoc, await core.Business.findById(scan!.businessId).lean());
  assert(view.competitors!.length <= 3 && !('results' in view), 'locked view hides detail');
  await core.captureLead(scanId, { name: 'Test Owner', email: 'owner@northgate-example.com' });
  const { renderScanReport } = await import('../apps/worker/src/pdf/scanReport');
  const biz = (await core.Business.findById(scan!.businessId).lean()) as core.BusinessDoc;
  fs.writeFileSync(path.join(out, 'free-scan-report.pdf'), await renderScanReport({ scan: scan as core.ScanDoc, business: biz, kind: 'free' }));
  fs.writeFileSync(path.join(out, 'audit-report.pdf'), await renderScanReport({ scan: scan as core.ScanDoc, business: biz, kind: 'audit' }));
  await runJobs(); // report.freeScan (email skipped: no RESEND key)
  assert(await core.Lead.exists({ email: 'owner@northgate-example.com' }), 'lead created');
  step('lead captured + PDFs rendered');

  // 3. Rate limit: 3 per IP per day
  await core.startFreeScan({ businessName: 'B', city: 'Leeds', niche: 'dentist', ip: '1.2.3.4' });
  await core.startFreeScan({ businessName: 'C', city: 'Leeds', niche: 'dentist', ip: '1.2.3.4' });
  let limited = false;
  await core.startFreeScan({ businessName: 'D', city: 'Leeds', niche: 'dentist', ip: '1.2.3.4' }).catch((e) => (limited = e instanceof core.RateLimitError));
  assert(limited, '4th scan from the same IP is rate limited');
  await runJobs();
  step('free scan rate limit enforced');

  // 4. Outreach: campaign → prospects → city scan → qualify → queue emails
  const campaign = await core.Campaign.create({ name: 'Leeds dentists', niche: 'dentist', city: 'Leeds', country: 'UK', timezone: 'Europe/London', dailyLimit: 30 });
  const mk = async (name: string, email: string) => {
    const b = await core.Business.create({ name, normalizedName: core.normalizeName(name), domain: email.split('@')[1], website: `https://${email.split('@')[1]}`, city: 'Leeds', niche: 'dentist', emails: email ? [{ address: email, source: 'website', verifiedMx: true }] : [] });
    return core.Prospect.create({ businessId: b._id, campaignId: campaign._id, email, status: 'new' });
  };
  const invisible = await mk('Zed Family Dental', 'jane@zed-family-example.com');
  await mk('Riverside Dentist', 'info@riverside-example.com'); // mock engines recommend "Riverside Dentist" → visible
  const noEmail = await core.Prospect.create({ businessId: (await core.Business.create({ name: 'Quiet Dental', normalizedName: 'quiet dental', city: 'Leeds', niche: 'dentist' }))._id, campaignId: campaign._id, status: 'new' });
  const suppressed = await mk('Hidden Dental', 'x@hidden-example.com');
  await core.suppress('x@hidden-example.com', 'manual');
  const res = await core.scanCampaign(String(campaign._id));
  step('city scan', res);
  const st = async (id: unknown) => (await core.Prospect.findById(id).lean())!;
  assert((await st(invisible._id)).status === 'qualified', 'invisible business with email is qualified');
  assert((await st(noEmail._id)).skipReason === 'no email', 'no-email prospect skipped');
  assert((await st(suppressed._id)).skipReason === 'suppressed', 'suppressed prospect skipped');
  const visible = await core.Prospect.findOne({ email: 'info@riverside-example.com' }).lean();
  assert(visible?.status === 'skipped' && visible.skipReason === 'already visible', `visible business skipped (got ${visible?.status}/${visible?.skipReason}, score ${visible?.score})`);
  assert((await core.AnswerCache.countDocuments()) > 0, 'answers cached');

  // Personal report page for the qualified prospect (what "Send report" links to)
  {
  const reportScanId = String((await st(invisible._id)).scanId);
  const token = core.makeReportToken(reportScanId);
  assert((await core.reportView(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A'))) === null, 'tampered report link rejected');
  const view = await core.reportView(token);
  assert(view && view.email === (await st(invisible._id)).email && view.fixes.length === 3 && view.results.length > 0 && !view.hasPdf, 'report page data');
  const draft = core.reportReplyDraft({ businessName: view!.business.name, scanId: reportScanId, queryCount: view!.queryCount, engineCount: view!.engines.length });
  assert(draft.includes(core.reportUrl(reportScanId)), 'reply draft contains the report link');
  await core.ensureReportPdf(reportScanId);
  await core.ensureReportPdf(reportScanId);
  assert((await core.Job.countDocuments({ type: 'report.prospect' })) === 1, 'report PDF queued once');
  await runJobs();
  const prospectPdf = await core.Report.findOne({ scanId: reportScanId, kind: 'free_scan' }).select('+pdfData').lean();
  assert(prospectPdf?.pdfData, 'report PDF saved');
  fs.writeFileSync(path.join(out, 'prospect-report.pdf'), Buffer.from((prospectPdf!.pdfData as any).buffer ?? prospectPdf!.pdfData));
  assert((await core.reportView(token))!.hasPdf, 'report page offers the PDF');
  step('personal report page', { score: view!.score, competitors: view!.competitors.length, fixes: view!.fixes.map((f) => f.title) });
  }

  await core.EmailAccount.create({ address: 'sender1@gmail.com', appPasswordEncrypted: core.encryptSecret('abcd efgh ijkl mnop'), startedAt: new Date() });
  const queued = await core.queueCampaign(String(campaign._id));
  step('outreach queue', queued);
  const email = await core.OutboundEmail.findOne({ prospectId: invisible._id }).lean();
  assert(email && email.status === 'scheduled', 'first email scheduled');
  assert(/unsubscribe: http:\/\/localhost:3000\/unsubscribe\//.test(email!.bodyText) && email!.bodyText.includes('1 Test Street'), 'footer has postal address + unsubscribe link');
  assert(core.isWithinSendWindow(email!.scheduledFor, 'Europe/London'), 'scheduled inside the send window');
  console.log('\n--- sample outreach email ---\nSubject:', email!.subject, '\n' + email!.bodyText, '\n-----------------------------\n');

  // 5. Kill switch + unsubscribe
  await core.Settings.updateOne({ key: 'global' }, { $set: { pauseAllSending: true } }, { upsert: true });
  const paused = await core.processSendQueue(new Date(email!.scheduledFor.getTime() + 60_000));
  assert(paused.sent === 0 && /paused/i.test(paused.note ?? ''), 'kill switch blocks sending');
  const token = email!.bodyText.match(/unsubscribe\/(\S+)/)![1];
  assert(await core.unsubscribeByToken(token), 'unsubscribe token accepted');
  assert(!(await core.unsubscribeByToken('bad.token')), 'bad token rejected');
  assert((await st(invisible._id)).status === 'unsubscribed', 'prospect unsubscribed');
  assert((await core.OutboundEmail.findById(email!._id).lean())!.status === 'cancelled', 'pending email cancelled');
  assert(await core.isSuppressed('jane@zed-family-example.com'), 'address suppressed');
  step('kill switch + one-click unsubscribe');

  // 5b. Full outreach lifecycle with the mock mail transport: send → spacing → follow-up → reply → report → bounce
  {
    await core.Settings.updateOne({ key: 'global' }, { $set: { pauseAllSending: false } });
    const account = (await core.EmailAccount.findOne({ address: 'sender1@gmail.com' }).lean())!;
    const add = async (name: string, address: string) => {
      const b = await core.Business.create({ name, normalizedName: core.normalizeName(name), domain: address.split('@')[1], website: 'https://' + address.split('@')[1], city: 'Leeds', niche: 'dentist', emails: [{ address, source: 'website', verifiedMx: true }] });
      return core.Prospect.create({ businessId: b._id, campaignId: campaign._id, email: address, status: 'new' });
    };
    const p1 = await add('Yarrow Dental Rooms', 'hello@yarrow-example.com');
    const p2 = await add('Quince Street Dental', 'team@quince-example.com');
    await core.scanCampaign(String(campaign._id));
    assert((await st(p1._id)).status === 'qualified' && (await st(p2._id)).status === 'qualified', 'new prospects qualified');
    await core.queueCampaign(String(campaign._id));
    const inWindow = (from: Date) => {
      let t = new Date(from);
      while (!core.isWithinSendWindow(t, 'Europe/London')) t = new Date(t.getTime() + 30 * 60_000);
      return t;
    };
    const first = (await core.OutboundEmail.findOne({ prospectId: p1._id, step: 0 }).lean())!;
    const second = (await core.OutboundEmail.findOne({ prospectId: p2._id, step: 0 }).lean())!;
    const t1 = inWindow(new Date(Math.max(first.scheduledFor.getTime(), second.scheduledFor.getTime()) + 60_000));
    const r1 = await core.processSendQueue(t1);
    assert(r1.sent === 1, 'one email per account per run (sent ' + r1.sent + ')');
    const busy = (await core.EmailAccount.findById(account._id).lean())!;
    const gapMin = (busy.nextSendAt!.getTime() - busy.lastSentAt!.getTime()) / 60_000;
    assert(gapMin >= 8 && gapMin <= 15, 'next send is 8-15 minutes later (' + gapMin.toFixed(1) + ')');
    const r1b = await core.processSendQueue(new Date(busy.lastSentAt!.getTime() + 60_000));
    assert(r1b.sent === 0 && /No account is free/.test(r1b.note ?? ''), 'spacing: same account cannot send again a minute later');
    await core.EmailAccount.updateOne({ _id: account._id }, { $set: { nextSendAt: null } });
    const r2 = await core.processSendQueue(inWindow(new Date(t1.getTime() + 20 * 60_000)));
    assert(r2.sent === 1, 'second email sent after the gap');
    const sent1 = (await core.OutboundEmail.findById(first._id).lean())!;
    assert(sent1.status === 'sent' && sent1.messageId && (await st(p1._id)).status === 'contacted', 'first email marked sent, prospect contacted');

    // follow-up 1 after 3 business days, in the same thread, from the same account
    await core.EmailAccount.updateOne({ _id: account._id }, { $set: { nextSendAt: null } });
    assert((await core.scheduleFollowUps(new Date())).scheduled === 0, 'no follow-up before 3 business days');
    const t2 = inWindow(new Date(Date.now() + 6 * 864e5));
    const fu = await core.scheduleFollowUps(t2);
    assert(fu.scheduled === 2, 'follow-ups scheduled (' + fu.scheduled + ')');
    const fu1 = (await core.OutboundEmail.findOne({ prospectId: p1._id, step: 1 }).lean())!;
    assert(fu1.subject === sent1.subject && !/^re:/i.test(fu1.subject) && fu1.bodyText.includes('unsubscribe') && String(fu1.emailAccountId) === String(account._id), 'follow-up keeps subject, footer and account');

    // p1 replies "yes" → sequence stops, status interested, one-click report reply
    const replyRaw = ['From: Yarrow Dental <hello@yarrow-example.com>', 'To: sender1@gmail.com', 'Subject: Re: ' + sent1.subject, 'Message-ID: <reply-1@yarrow-example.com>', 'In-Reply-To: ' + sent1.messageId, 'References: ' + sent1.messageId, 'Date: ' + new Date().toUTCString(), 'Content-Type: text/plain; charset=utf-8', '', 'Yes please, send the report over.', '', 'On Mon, Ahmed wrote:', '> I asked a few AI assistants'].join('\r\n');
    assert((await core.processIncomingMail(account, replyRaw)) === 'reply', 'reply recognised');
    assert((await core.processIncomingMail(account, replyRaw)) === 'ignored', 'same reply is not stored twice');
    const inbound = (await core.InboundReply.findOne({ prospectId: p1._id }).lean())!;
    assert(inbound.classification === 'interested' && inbound.bodyText === 'Yes please, send the report over.', 'reply classified, quoted text stripped (' + inbound.classification + ')');
    assert((await st(p1._id)).status === 'interested' && (await core.OutboundEmail.findById(fu1._id).lean())!.status === 'cancelled', 'reply stops the follow-ups');
    const p1scan = String((await st(p1._id)).scanId);
    await core.sendManualReply(String(inbound._id), core.reportReplyDraft({ businessName: 'Yarrow Dental Rooms', scanId: p1scan, queryCount: 2, engineCount: 3 }));
    const after = (await core.InboundReply.findById(inbound._id).lean())!;
    assert(after.handled && after.responses.length === 1 && after.responses[0].bodyText.includes('/report/' + p1scan), 'report reply sent in the thread');

    // p2: follow-up goes out, then the address bounces → suppressed, sequence stops
    const r3 = await core.processSendQueue(t2);
    assert(r3.sent === 1 && (await st(p2._id)).status === 'followed_up', 'follow-up sent to the prospect who did not reply');
    const bounceRaw = ['From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'To: sender1@gmail.com', 'Subject: Delivery Status Notification (Failure)', 'Message-ID: <bounce-1@googlemail.com>', 'X-Failed-Recipients: team@quince-example.com', 'Date: ' + new Date().toUTCString(), 'Content-Type: text/plain; charset=utf-8', '', 'Address not found. Your message was not delivered to team@quince-example.com.', 'The response was: 550 5.1.1 The email account that you tried to reach does not exist.'].join('\r\n');
    assert((await core.processIncomingMail(account, bounceRaw)) === 'bounce', 'bounce recognised');
    assert((await st(p2._id)).status === 'bounced' && (await core.isSuppressed('team@quince-example.com')), 'bounced address suppressed');
    assert((await core.scheduleFollowUps(new Date(Date.now() + 30 * 864e5))).scheduled === 0, 'no more follow-ups for replied or bounced prospects');
    const unrelated = ['From: someone@else-example.com', 'To: sender1@gmail.com', 'Subject: hello', 'Message-ID: <x@else-example.com>', '', 'Unrelated mail'].join('\r\n');
    assert((await core.processIncomingMail(account, unrelated)) === 'ignored', 'unrelated mail is left alone');
    step('outreach lifecycle: send, spacing, follow-up, reply, report reply, bounce');

    // Admin overview: campaign stage + today's recommendations
    const prog = await core.campaignProgress();
    const leeds = prog.campaigns.find((c) => c.id === String(campaign._id))!;
    assert(leeds.emailed >= 2 && leeds.day && leeds.expectedDays! >= leeds.day && leeds.handledBy === 'manual', 'campaign progress (' + JSON.stringify({ stage: leeds.stage, day: leeds.day, of: leeds.expectedDays, emailed: leeds.emailed }) + ')');
    const recs = await core.todayRecommendations();
    assert(recs.some((r) => /Autopilot is off/.test(r.title)) && recs.some((r) => /new campaign/.test(r.title)), 'recommendations mention autopilot and new campaigns');
    await core.Settings.updateOne({ key: 'global' }, { $set: { autopilot: true } });
    assert((await core.campaignProgress()).campaigns[0].handledBy === 'autopilot', 'autopilot shown as running the campaign');
    await core.Settings.updateOne({ key: 'global' }, { $set: { autopilot: false } });
    step('admin overview', { stage: leeds.stageLabel, day: leeds.day + ' of about ' + leeds.expectedDays, recommendations: recs.map((r) => r.title) });
  }

  // 6. Payments → client → onboarding → audit scan → reports
  const summary = await core.handleCreemEvent({ eventType: 'checkout.completed', object: { id: 'ch_1', metadata: { plan: 'starter' }, customer: { id: 'cust_1', email: 'client@acme-example.com', name: 'Acme Owner' }, subscription: { id: 'sub_1' }, product: { id: 'prod_unknown' } } });
  step('creem webhook', summary);
  const client = await core.Client.findOne({ email: 'client@acme-example.com' }).lean();
  assert(client?.plan === 'starter' && client.status === 'onboarding', 'client created');
  const tasks = await core.Task.countDocuments({ clientId: client!._id });
  assert(tasks === core.templatesForPlan('starter').length, `starter tasks created (${tasks})`);
  await core.handleCreemEvent({ eventType: 'subscription.paid', object: { id: 'sub_1', metadata: { plan: 'starter' }, customer: { id: 'cust_1', email: 'client@acme-example.com' }, product: { id: 'prod_unknown' } } });
  assert((await core.Client.countDocuments({ email: 'client@acme-example.com' })) === 1 && (await core.Task.countDocuments({ clientId: client!._id })) === tasks, 'repeat webhook is idempotent');
  const link = await core.createMagicLink('client@acme-example.com');
  const tokenParam = new URL(link!).searchParams.get('token')!;
  assert(!(await core.consumeMagicLink('client@acme-example.com', 'wrong')), 'wrong magic token rejected');
  assert((await core.consumeMagicLink('client@acme-example.com', tokenParam))?.clientId === String(client!._id), 'magic link logs in');
  assert(!(await core.consumeMagicLink('client@acme-example.com', tokenParam)), 'magic link is single use');
  await core.submitOnboarding(String(client!._id), { businessName: 'Acme Dental', niche: 'dentist', locations: [{ city: 'Bristol' }], services: ['Check-ups', 'Whitening'], websiteUrl: 'https://acme-example.com', googleProfileAccess: true, customerQuestions: ['How much does teeth whitening cost in Bristol?', 'Which dentist in Bristol is best for nervous patients?', 'Is there an emergency dentist in Bristol open on Sunday?'], knownCompetitors: [] });
  await runJobs();
  const audit = await core.Scan.findOne({ type: 'audit' }).lean();
  assert(audit?.status === 'done' && audit.queries.length === 30 && audit.queries[0].includes('whitening'), `audit scan: 30 queries, client questions first (${audit?.queries.length})`);
  step('onboarding → audit scan', { score: audit!.score, results: audit!.results.length });

  // Automatic delivery: the kit is written after the baseline scan and the client can tick tasks off
  {
    const kitTasks = await core.Task.find({ clientId: client!._id, 'kit.0': { $exists: true } }).lean();
    const keys = kitTasks.map((t) => t.templateKey).sort();
    for (const k of ['google-business-profile', 'bing-places', 'apple-business-connect', 'nap-consistency', 'website-schema', 'faq-section', 'about-expertise-page', 'llms-txt', 'review-automation']) assert(keys.includes(k), 'kit written for ' + k + ' (got ' + keys.join(',') + ')');
    const schema = kitTasks.find((t) => t.templateKey === 'website-schema')!.kit[0].content;
    const blocks = schema.split('<script type="application/ld+json">').slice(1).map((part) => JSON.parse(part.split('</script>')[0]));
    assert(blocks.length === 2 && blocks[0]['@type'] === 'Dentist' && blocks[0].name === 'Acme Dental' && blocks[1]['@type'] === 'FAQPage' && blocks[1].mainEntity.length >= 3, 'schema code is valid JSON-LD');
    assert(kitTasks.find((t) => t.templateKey === 'llms-txt')!.kit[0].content.startsWith('# Acme Dental'), 'llms.txt written');
    assert(kitTasks.every((t) => t.status === 'in_progress' || t.status === 'done'), 'kit tasks moved to in progress');
    const gbp = kitTasks.find((t) => t.templateKey === 'google-business-profile')!;
    assert(!(await core.clientMarkTaskDone('000000000000000000000000', String(gbp._id))), 'another client cannot tick this task');
    assert(await core.clientMarkTaskDone(String(client!._id), String(gbp._id)), 'client ticks the task off');
    assert((await core.Task.findById(gbp._id).lean())!.status === 'done', 'task is done');
    fs.writeFileSync(path.join(out, 'client-kit.txt'), kitTasks.map((t) => ['=== ' + t.title + ' ===', ...t.kit.map((k) => ['--- ' + k.label + ' (' + k.where + ')', k.content, ''].join(String.fromCharCode(10)))].join(String.fromCharCode(10))).join(String.fromCharCode(10, 10)));
    step('automatic delivery kit', { tasksWithKit: keys.length });
  }
  await core.Task.updateOne({ clientId: client!._id, templateKey: 'google-business-profile' }, { $set: { status: 'done', completedAt: new Date(), proofUrl: 'https://example.com/proof' } });
  await core.enqueue('report.monthly', { clientId: String(client!._id) });
  await runJobs();
  const report = await core.Report.findOne({ clientId: client!._id, kind: 'monthly' }).select('+pdfData').lean();
  // Lean documents return a BSON Binary for Buffer fields.
  const rawPdf = report?.pdfData as unknown as { buffer?: Uint8Array } | Buffer | undefined;
  const pdfBytes = Buffer.isBuffer(rawPdf) ? rawPdf : Buffer.from(rawPdf?.buffer ?? []);
  assert(pdfBytes.length > 2000 && pdfBytes.subarray(0, 4).toString() === '%PDF', 'monthly report PDF stored');
  fs.writeFileSync(path.join(out, 'monthly-report.pdf'), pdfBytes);
  step('monthly report generated', { bytes: pdfBytes.length });
  await core.handleCreemEvent({ eventType: 'subscription.canceled', object: { id: 'sub_1', status: 'canceled', customer: { id: 'cust_1' } } });
  assert((await core.Client.findById(client!._id).lean())!.status === 'cancelled', 'cancellation handled');

  // 7. Daily stats
  const stats = await core.computeDailyStats();
  step('daily stats', { leadsFound: stats.leadsFound, scanned: stats.scanned, qualified: stats.qualified, freeScans: stats.freeScans, newClients: stats.newClients, spend: stats.scanSpendUsd });

  await core.disconnectDb();
  await mongo.stop();
  fs.rmSync(dbPath, { recursive: true, force: true });
  console.log(`\nALL SMOKE CHECKS PASSED. Sample PDFs: ${out}`);
}

main().catch((err) => {
  console.error('\nSMOKE TEST FAILED:', err);
  process.exit(1);
});
