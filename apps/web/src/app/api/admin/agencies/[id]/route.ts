import { Agency } from '@velox/core/models';
import { enqueue } from '@velox/core/queue';
import { decide } from '@velox/core/research/decide';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z
  .object({
    headcount: z.number().int().min(1).max(5000).nullable(),
    sizeBand: z.string().max(40),
    decision: z.enum(['qualified', 'skipped', 'auto']),
    notes: z.string().max(2000),
  })
  .partial()
  .strict();

/** Corrections made by hand: headcount, size band, or overruling the automatic decision. The estimate is rebuilt at once. */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const patch = await body(req, schema);
  const agency = await Agency.findById(assertId(id)).lean();
  if (!agency) throw new ApiError(404, 'Not found');
  const set: Record<string, unknown> = {};
  if (patch.headcount !== undefined) {
    if (patch.headcount === null) Object.assign(set, { headcountEstimate: null, headcountSource: '', headcountConfidence: '' });
    else Object.assign(set, { headcountEstimate: patch.headcount, headcountSource: 'Entered by hand', headcountConfidence: 'high' });
  }
  if (patch.sizeBand !== undefined) set.sizeBand = patch.sizeBand;
  if (patch.notes !== undefined) set.notes = patch.notes;
  if (patch.decision) set.manualDecision = patch.decision === 'auto' ? '' : patch.decision;
  if (!Object.keys(set).length) throw new ApiError(400, 'Nothing to update');
  await Agency.updateOne({ _id: agency._id }, { $set: set });
  const outcome = agency.status === 'new' || agency.status === 'researching' ? null : await decide(agency._id);
  return { ok: true, outcome };
});

/** Research this agency again. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  const agency = await Agency.findById(assertId(id)).select('_id status').lean();
  if (!agency) throw new ApiError(404, 'Not found');
  await enqueue('research.agency', { agencyId: String(agency._id) }, { unique: true, maxAttempts: 2 });
  await Agency.updateOne({ _id: agency._id }, { $set: { status: 'researching', researchError: null } });
  return { ok: true };
});
