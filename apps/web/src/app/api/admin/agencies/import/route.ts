import { importAgenciesCsv } from '@velox/core/research/leads';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ csv: z.string().min(5).max(2_000_000), country: z.string().max(40).optional(), city: z.string().max(60).optional() });

/** Imports a list of agencies collected by hand (Clutch, DesignRush, Sortlist …). */
export const POST = route(async (req) => {
  await requireAdmin();
  const { csv, country, city } = await body(req, schema);
  const report = await importAgenciesCsv(csv, { country, city });
  if (!report.added && !report.duplicates) throw new ApiError(400, report.problems[0] ?? 'Nothing could be imported from this file.');
  return { ok: true, report };
});
