import { InboundReply } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const { handled } = await body(req, z.object({ handled: z.boolean() }));
  const res = await InboundReply.updateOne({ _id: assertId(id) }, { $set: { handled } });
  if (!res.matchedCount) throw new ApiError(404, 'Reply not found');
  return { ok: true };
});
