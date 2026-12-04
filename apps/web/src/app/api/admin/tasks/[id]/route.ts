import { Task } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z
  .object({
    status: z.enum(['todo', 'in_progress', 'done', 'blocked']),
    proofUrl: z.union([z.literal(''), z.string().trim().url().max(1000)]),
    notes: z.string().max(5000),
  })
  .partial();

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const patch = await body(req, schema);
  const task = await Task.findById(assertId(id));
  if (!task) throw new ApiError(404, 'Task not found');
  if (patch.proofUrl !== undefined) task.proofUrl = patch.proofUrl || null;
  if (patch.notes !== undefined) task.notes = patch.notes;
  if (patch.status && patch.status !== task.status) {
    task.completedAt = patch.status === 'done' ? new Date() : null;
    task.status = patch.status;
  }
  await task.save();
  return { ok: true };
});
