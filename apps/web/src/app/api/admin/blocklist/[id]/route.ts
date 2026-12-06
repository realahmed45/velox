import { Client, Suppression } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

/** Remove an entry that was added by hand, or a client. Unsubscribes and bounces can never be removed. */
export const DELETE = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  const entry = await Suppression.findById(assertId(id)).lean();
  if (entry) {
    if (entry.reason !== 'manual') throw new ApiError(400, 'This address unsubscribed or bounced. It stays on the list for good.');
    await Suppression.deleteOne({ _id: entry._id });
    return { ok: true };
  }
  const res = await Client.deleteOne({ _id: id });
  if (!res.deletedCount) throw new ApiError(404, 'Not found');
  return { ok: true };
});
