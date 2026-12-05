import { importReplacements, importTools } from '@velox/core/data/import';
import { Settings } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ file: z.enum(['tools', 'replacements']), csv: z.string().min(10).max(2_000_000) });

/** Imports one CSV pasted or uploaded from the dashboard (the same importer the worker uses for data/*.csv). */
export const POST = route(async (req) => {
  await requireAdmin();
  const { file, csv } = await body(req, schema);
  const report = file === 'tools' ? await importTools(csv) : await importReplacements(csv);
  if (!report.imported) throw new ApiError(400, report.problems[0] ?? 'Nothing could be imported from this file.');
  await Settings.updateOne({ key: 'global' }, { $set: { dataImportedAt: new Date(), dataImportSummary: `${report.imported} ${file} (uploaded)` } }, { upsert: true });
  return { ok: true, report };
});
