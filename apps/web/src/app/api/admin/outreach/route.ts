import { EmailAccount, Prospect } from '@velox/core/models';
import { enqueue } from '@velox/core/queue';
import { queueDrafts } from '@velox/core/research/autopilot';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ action: z.enum(['draft', 'queue']), count: z.number().int().min(1).max(100).optional() });

/** The Today page buttons: "Write drafts" and "Queue emails". */
export const POST = route(async (req) => {
  await requireAdmin();
  const { action, count } = await body(req, schema);
  if (action === 'draft') {
    // A button press also retries drafts that failed earlier.
    await Prospect.updateMany({ status: 'qualified', draftError: { $gt: '' } }, { $set: { draftError: '' } });
    const queued = await queueDrafts(count ?? 20);
    if (!queued) throw new ApiError(400, 'No qualified agency is waiting for a draft.');
    return { ok: true, message: `Writing ${queued} draft${queued === 1 ? '' : 's'}` };
  }
  const approved = await Prospect.countDocuments({ status: 'approved' });
  if (!approved) throw new ApiError(400, 'No approved drafts. Open a prospect with a draft, read it and press Approve.');
  if (!(await EmailAccount.exists({ status: 'active' }))) throw new ApiError(400, 'No active email account. Add one on the Email accounts page first.');
  await enqueue('outreach.queue', {}, { unique: true, maxAttempts: 1 });
  return { ok: true, message: `Queueing ${approved} approved email${approved === 1 ? '' : 's'}. They go out inside the send window, a few per account per day.` };
});
