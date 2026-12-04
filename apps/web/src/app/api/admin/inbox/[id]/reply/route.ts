import { InboundReply } from '@velox/core/models';
import { sendManualReply } from '@velox/core/outreach/sender';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../../_util';

export const POST = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const { text } = await body(req, z.object({ text: z.string().trim().min(2).max(10_000) }));
  if (!(await InboundReply.exists({ _id: assertId(id) }))) throw new ApiError(404, 'Reply not found');
  try {
    await sendManualReply(id, text);
  } catch (err) {
    throw new ApiError(502, `Could not send the reply: ${err instanceof Error ? err.message.slice(0, 200) : 'unknown error'}`);
  }
  return { ok: true };
});
