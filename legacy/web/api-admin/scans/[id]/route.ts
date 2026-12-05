import { Scan } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

/** Lightweight status for polling. */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  const scan = await Scan.findById(assertId(id)).select('status progress score mentions total error').lean();
  if (!scan) throw new ApiError(404, 'Scan not found');
  return { status: scan.status, progress: scan.progress, score: scan.score, mentions: scan.mentions, total: scan.total, error: scan.error ?? null };
});
