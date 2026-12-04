import { Scan } from '@velox/core/models';
import { addManualResult } from '@velox/core/scanner/run';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../../_util';

const schema = z.object({
  engine: z.enum(['copilot', 'meta_ai']),
  query: z.string().trim().min(3).max(500),
  answerText: z.string().trim().min(10).max(30_000),
});

/** "Manual check": store a pasted Copilot / Meta AI answer as a normal result and re-score the scan. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const input = await body(req, schema);
  const scan = await Scan.findById(assertId(id)).select('status').lean();
  if (!scan) throw new ApiError(404, 'Scan not found');
  if (scan.status === 'queued' || scan.status === 'running') throw new ApiError(409, 'Wait for the scan to finish before adding a manual check');
  try {
    const updated = await addManualResult(id, input.engine, input.query, input.answerText);
    return { ok: true, score: updated.score };
  } catch (err) {
    throw new ApiError(502, `Could not process the answer: ${err instanceof Error ? err.message.slice(0, 200) : 'unknown error'}`);
  }
});
