// npm run drafts -- [--limit 10] [--qualify 10] [--redo]
// Writes first-email drafts for qualified agencies and prints each one with the result of the checks.
//   --qualify n   first qualifies by hand up to n researched agencies that have an estimate, a published address
//                 and a team inside the size range (for trying the writer before any agency qualifies by itself)
//   --redo        also rewrites drafts that already exist (never ones that are approved or sent)
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

import { TARGET } from '@velox/core/config';
import { connectDb, disconnectDb } from '@velox/core/db';
import { Agency, Contact, CostEstimate, Prospect } from '@velox/core/models';
import { aiAvailable, draftProspect } from '@velox/core/outreach/writer';
import { decide } from '@velox/core/research/decide';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : (process.argv[i + 1] ?? '');
};

async function main() {
  await connectDb();
  const limit = Number(arg('limit')) || 10;
  const qualify = Number(arg('qualify')) || 0;
  console.log(aiAvailable() ? 'Writer: Gemini' : 'Writer: fixed template (GEMINI_API_KEY or GEMINI_WRITER_MODEL is not set)');

  if (qualify) {
    const withEstimate = await CostEstimate.find({}).sort({ replaceableBaseUsd: -1 }).select('agencyId').lean();
    let done = 0;
    for (const e of withEstimate) {
      if (done >= qualify) break;
      const agency = await Agency.findById(e.agencyId).lean();
      if (!agency || agency.status === 'qualified' || !agency.headcountEstimate) continue;
      if (agency.headcountEstimate < TARGET.skipBelowStaff || agency.headcountEstimate > TARGET.skipAboveStaff || agency.holdingGroup) continue;
      if (!(await Contact.exists({ agencyId: agency._id, verifiedMx: true }))) continue;
      await Agency.updateOne({ _id: agency._id }, { $set: { manualDecision: 'qualified' } });
      const outcome = await decide(agency._id);
      if (outcome.status === 'qualified') {
        done++;
        console.log(`Qualified by hand: ${agency.name} (${outcome.skipReason})`);
      }
    }
  }

  const statuses = arg('redo') !== undefined ? ['qualified', 'draft'] : ['qualified'];
  const prospects = await Prospect.find({ status: { $in: statuses } }).sort({ createdAt: 1 }).limit(limit).lean();
  if (!prospects.length) console.log('No qualified agency is waiting for a draft.');
  let clean = 0;
  for (const p of prospects) {
    const agency = await Agency.findById(p.agencyId).select('name').lean();
    try {
      if (p.status === 'draft') {
        // Redo: also choose the address again (the rules for that may have changed).
        await Prospect.updateOne({ _id: p._id }, { $set: { status: 'qualified' } });
        await decide(p.agencyId);
      }
      const result = await draftProspect(p._id);
      const fresh = await Prospect.findById(p._id).lean();
      console.log(`\n════ ${agency?.name} → ${fresh?.email || 'NO ADDRESS'} (${result.source}, ${fresh?.draft?.body.split(/\s+/).length} words)`);
      console.log(`Subject: ${fresh?.draft?.subject}\n\n${fresh?.draft?.body}`);
      if (result.problems.length) console.log(`\n!! Checks failed: it ${result.problems.join('; ')}`);
      else clean++;
    } catch (err) {
      console.log(`\n════ ${agency?.name}: FAILED: ${(err as Error).message}`);
    }
  }
  console.log(`\n${clean} of ${prospects.length} drafts passed every check.`);
  await disconnectDb();
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
