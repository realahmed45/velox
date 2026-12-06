import { sendManualReply } from '@velox/core/outreach/sender';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../../_util';

/** Ahmed's own reply: same account, same thread. Nothing here is written by AI. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const { text, attachEstimate } = await body(req, z.object({ text: z.string().trim().min(2).max(10_000), attachEstimate: z.boolean().optional() }));
  try {
    return await sendManualReply(assertId(id), text, { attachEstimate });
  } catch (err) {
    throw new ApiError(400, err instanceof Error ? err.message : 'The reply could not be sent');
  }
});
