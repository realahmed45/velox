import { ScanQuery } from '@velox/core/models';
import { z } from 'zod';
import { body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const templateSchema = z
  .string()
  .trim()
  .min(10)
  .max(300)
  .refine((t) => t.includes('{niche}') && t.includes('{city}'), 'The template must contain both {niche} and {city}');

const schema = z.object({
  niche: z.string().trim().toLowerCase().min(1).max(80),
  template: templateSchema,
  active: z.boolean().default(true),
});

export const POST = route(async (req) => {
  await requireAdmin();
  const input = await body(req, schema);
  const doc = await ScanQuery.create(input);
  return { ok: true, id: String(doc._id) };
});
