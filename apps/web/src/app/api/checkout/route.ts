import { CREEM_PRODUCT_ENV } from '@velox/core/config/pricing';
import { createCheckout, productIdFor } from '@velox/core/delivery/creem';
import { env } from '@velox/core/env';
import { hitRateLimit, Scan } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, clientIp, route } from '@/lib/api';

export const dynamic = 'force-dynamic';

const schema = z.object({
  plan: z.enum(['audit', 'starter', 'growth']),
  email: z.string().trim().email().max(200).optional(),
  scanId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
});

export const POST = route(async (req) => {
  const input = await body(req, schema);
  if (!(await hitRateLimit(`checkout:${clientIp(req)}`, 20, 3600))) throw new ApiError(429, 'Too many checkout attempts. Please try again later.');
  if (!env('CREEM_API_KEY') || !productIdFor(input.plan)) {
    console.error(`[checkout] Creem not configured (CREEM_API_KEY or ${CREEM_PRODUCT_ENV[input.plan]} missing)`);
    throw new ApiError(503, 'Online checkout is not available yet. Please contact us and we will set you up directly.');
  }
  let businessId: string | undefined;
  if (input.scanId) {
    const scan = await Scan.findById(input.scanId).select('businessId').lean();
    if (scan?.businessId) businessId = String(scan.businessId);
  }
  const url = await createCheckout({ plan: input.plan, email: input.email, scanId: businessId ? input.scanId : undefined, businessId });
  return { url };
});
