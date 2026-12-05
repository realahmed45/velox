import { startFreeScan, verifyTurnstile } from '@velox/core/public';
import { z } from 'zod';
import { ApiError, body, clientIp, route } from '@/lib/api';

const schema = z.object({
  businessName: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  niche: z.string().trim().min(2).max(60),
  website: z.string().trim().max(200).optional().or(z.literal('')),
  turnstileToken: z.string().max(4000).optional(),
});

/** Starts a free scan (Section 7.3): Turnstile check → rate limits → Business + Scan + queued job. */
export const POST = route(async (req) => {
  const input = await body(req, schema);
  const ip = clientIp(req);
  if (!(await verifyTurnstile(input.turnstileToken, ip))) {
    throw new ApiError(400, 'The security check failed. Please refresh the page and try again.');
  }
  return startFreeScan({ businessName: input.businessName, city: input.city, niche: input.niche, website: input.website || undefined, ip });
});
