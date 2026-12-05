import { Business, Scan, type BusinessDoc, type ScanDoc } from '@velox/core/models';
import { publicScanView } from '@velox/core/public';
import { ApiError, ok, route } from '@/lib/api';

export const dynamic = 'force-dynamic';

/** Public, polled every 2s by the result page. Only free scans are visible here. */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new ApiError(404, 'Scan not found');
  const scan = (await Scan.findById(id).lean()) as ScanDoc | null;
  if (!scan || scan.type !== 'free') throw new ApiError(404, 'Scan not found');
  const business = (await Business.findById(scan.businessId).select('name city niche').lean()) as BusinessDoc | null;
  return ok(publicScanView(scan, business), { headers: { 'Cache-Control': 'no-store' } });
});
