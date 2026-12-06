import { Campaign } from '@velox/core/models';
import { marketByCode } from '@velox/core/research/markets';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({
  country: z.string().length(2),
  cities: z.array(z.string().min(1).max(60)).min(1).max(40),
  queries: z.array(z.string().min(3).max(60)).min(1).max(4).optional(),
  name: z.string().max(80).optional(),
});

export const POST = route(async (req) => {
  await requireAdmin();
  const input = await body(req, schema);
  const market = marketByCode(input.country);
  if (!market) throw new ApiError(400, 'Unknown country');
  const cities = [...new Set(input.cities.map((c) => c.trim()).filter(Boolean))];
  const campaign = await Campaign.create({
    name: input.name?.trim() || `${market.name}: ${cities.slice(0, 3).join(', ')}${cities.length > 3 ? ` + ${cities.length - 3} more` : ''}`,
    country: market.code,
    cities,
    queries: input.queries?.length ? input.queries : ['marketing agency', 'digital agency'],
  });
  return { ok: true, id: String(campaign._id) };
});
