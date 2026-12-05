import { Suppression } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

/**
 * Only manual entries can be removed. Unsubscribes and bounces are permanent (spec Section 13),
 * and client entries are managed by the client's status.
 */
export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  const doc = await Suppression.findById(assertId(id)).lean();
  if (!doc) throw new ApiError(404, 'Entry not found');
  if (doc.reason !== 'manual') throw new ApiError(400, `Entries added by "${doc.reason}" are permanent and cannot be removed here`);
  await Suppression.deleteOne({ _id: doc._id });
  return { ok: true };
});
