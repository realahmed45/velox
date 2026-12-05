import { ScanQuery } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z
  .object({
    niche: z.string().trim().toLowerCase().min(1).max(80),
    template: z
      .string()
      .trim()
      .min(10)
      .max(300)
      .refine((t) => t.includes('{niche}') && t.includes('{city}'), 'The template must contain both {niche} and {city}'),
    active: z.boolean(),
  })
  .partial();

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const patch = await body(req, schema);
  const res = await ScanQuery.updateOne({ _id: assertId(id) }, { $set: patch });
  if (!res.matchedCount) throw new ApiError(404, 'Template not found');
  return { ok: true };
});

export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  const res = await ScanQuery.deleteOne({ _id: assertId(id) });
  if (!res.deletedCount) throw new ApiError(404, 'Template not found');
  return { ok: true };
});
