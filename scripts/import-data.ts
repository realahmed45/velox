// npm run import-data — loads data/agencies_tools.csv and data/opensource_replacements.csv into MongoDB.
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

async function main() {
  const { connectDb, disconnectDb } = await import('@velox/core/db');
  const { importData, findDataDir } = await import('@velox/core/data/import');
  await connectDb();
  console.log(`Reading ${findDataDir()}`);
  const result = await importData();
  for (const r of [result.tools, result.replacements]) {
    if (!r.found) {
      console.log(`✖ ${r.file}: file not found`);
      continue;
    }
    console.log(`${r.imported ? '✔' : '✖'} ${r.file}: imported ${r.imported} of ${r.rows} rows`);
    console.log('   columns used:', Object.entries(r.columnsUsed).map(([f, c]) => `${f} ← "${c}"`).join(', ') || 'none');
    if (r.missing.length) console.log('   no column found for:', r.missing.join(', '));
    for (const p of r.problems) console.log('   !', p);
  }
  await disconnectDb();
  if (!result.tools.imported || !result.replacements.imported) process.exitCode = 1;
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
