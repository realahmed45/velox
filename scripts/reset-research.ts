// npm run reset-research — puts every agency back to "new" and clears its findings, so research can be run again
// from scratch. Agencies already in outreach (a prospect beyond "qualified") are left alone.
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

async function main() {
  const { connectDb, disconnectDb } = await import('@velox/core/db');
  const { Agency, Contact, CostEstimate, Job, Prospect, ToolDetection } = await import('@velox/core/models');
  await connectDb();
  const inOutreach = await Prospect.find({ status: { $nin: ['qualified', 'skipped'] } }).distinct('agencyId');
  const ids = await Agency.find({ _id: { $nin: inOutreach } }).distinct('_id');
  await Promise.all([
    ToolDetection.deleteMany({ agencyId: { $in: ids } }),
    CostEstimate.deleteMany({ agencyId: { $in: ids } }),
    Contact.deleteMany({ agencyId: { $in: ids } }),
    Prospect.deleteMany({ agencyId: { $in: ids } }),
    Job.deleteMany({ type: 'research.agency' }),
  ]);
  // Headcounts typed in by hand are kept.
  await Agency.updateMany({ _id: { $in: ids }, headcountSource: { $ne: 'Entered by hand' } }, { $set: { headcountEstimate: null, headcountSource: '', headcountConfidence: '' } });
  const res = await Agency.updateMany(
    { _id: { $in: ids } },
    { $set: { status: 'new', skipReason: '', manualDecision: '', holdingGroup: '', internalToolsSignal: '', sellsDevelopment: false, keyPeople: [], flags: [], research: null, researchedAt: null, researchError: null } },
  );
  console.log(`Reset ${res.modifiedCount} agencies to "new".`);
  await disconnectDb();
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
