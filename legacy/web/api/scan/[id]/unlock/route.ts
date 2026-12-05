import { Business, hitRateLimit, Scan, type BusinessDoc, type ScanDoc } from '@velox/core/models';
import { captureLead, publicScanView } from '@velox/core/public';
import { z } from 'zod';
import { ApiError, body, clientIp, route } from '@/lib/api';

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(160),
});

/** Email gate (Section 7.3 step 5): creates the Lead, queues the PDF report email, returns the unlocked view. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new ApiError(404, 'Scan not found');
  const input = await body(req, schema);
  if (!(await hitRateLimit(`unlock:ip:${clientIp(req)}`, 10, 3600))) {
    throw new ApiError(429, 'Too many requests. Please try again in an hour.');
  }
  const existing = (await Scan.findById(id).select('type status').lean()) as ScanDoc | null;
  if (!existing || existing.type !== 'free') throw new ApiError(404, 'Scan not found');
  if (existing.status !== 'done') throw new ApiError(409, 'The scan has not finished yet.');

  await captureLead(id, input);

  const scan = (await Scan.findById(id).lean()) as ScanDoc;
  const business = (await Business.findById(scan.businessId).select('name city niche').lean()) as BusinessDoc | null;
  return publicScanView(scan, business);
});
