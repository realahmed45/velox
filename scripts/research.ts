// npm run research -- [--import data/agencies_uk_starter.csv] [--limit 10] [--domain example.co.uk]
// Runs the research engine from the command line, without the worker. Prints one block per agency.
import fs from 'node:fs';
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

async function main() {
  const { connectDb, disconnectDb } = await import('@velox/core/db');
  const { Agency, CostEstimate, Tool, ToolDetection } = await import('@velox/core/models');
  const { importAgenciesCsv } = await import('@velox/core/research/leads');
  const { researchAgency } = await import('@velox/core/research/research');
  const { closeBrowser } = await import('@velox/core/research/website');
  await connectDb();
  if (!(await Tool.countDocuments({}))) throw new Error('The price data is not loaded. Run: npm run import-data');

  const file = arg('import');
  if (file) {
    const report = await importAgenciesCsv(fs.readFileSync(file, 'utf8'), { country: 'GB' });
    console.log(`Imported ${report.added} agencies from ${file} (${report.duplicates} already known)`);
    for (const p of report.problems) console.log('  !', p);
  }

  const domain = arg('domain');
  const limit = Number(arg('limit') ?? 10);
  // --retry: agencies whose website could not be read last time.
  const retry = process.argv.includes('--retry') ? { $or: [{ status: 'failed' }, { researchedAt: { $ne: null }, 'research.pages.0': { $exists: false } }] } : null;
  const agencies = await Agency.find(domain ? { domain } : (retry ?? { status: { $in: ['new', 'failed'] } })).sort({ createdAt: 1 }).limit(limit).lean();
  console.log(`Researching ${agencies.length} agenc${agencies.length === 1 ? 'y' : 'ies'}…\n`);

  for (const a of agencies) {
    try {
      const r = await researchAgency(a._id);
      const [detections, estimate, after] = await Promise.all([ToolDetection.find({ agencyId: a._id }).lean(), CostEstimate.findOne({ agencyId: a._id }).lean(), Agency.findById(a._id).lean()]);
      console.log(`■ ${a.name} (${a.domain}): ${r.status.toUpperCase()} in ${r.seconds}s`);
      if (r.skipReason) console.log(`  reason: ${r.skipReason}`);
      console.log(`  staff: ${r.headcount ?? 'not found'}${after?.headcountSource ? `. ${after.headcountSource.slice(0, 140)}` : ''}`);
      console.log(`  pages read: ${after?.research?.pages.map((p) => p.kind).join(', ') || 'none'} (${after?.research?.engine})`);
      for (const d of detections) console.log(`  - ${d.toolName} [${d.confidence}]: ${d.evidence.map((e) => e.detail.slice(0, 110)).join(' | ')}`);
      if (estimate) {
        console.log(`  bill: $${estimate.monthlyLowUsd}–$${estimate.monthlyHighUsd}/month (base $${estimate.monthlyBaseUsd}); replaceable base $${estimate.replaceableBaseUsd}; VELOX fee $${estimate.veloxFeeUsd}; saving $${estimate.savingMonthlyUsd}/month`);
      }
      for (const f of after?.flags ?? []) console.log(`  note: ${f.slice(0, 160)}`);
    } catch (err) {
      console.log(`■ ${a.name} (${a.domain}): FAILED: ${(err as Error).message}`);
    }
    console.log('');
  }
  await closeBrowser();
  await disconnectDb();
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
