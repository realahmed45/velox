import { clientMarkTaskDone } from '@velox/core/delivery/kit';
import { ApiError, route } from '@/lib/api';
import { requireClient } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** The client confirms they applied the ready-made material for one of their own tasks. */
export const POST = route<{ id: string }>(async (_req, { id }) => {
  const session = await requireClient();
  if (!/^[a-f0-9]{24}$/.test(id)) throw new ApiError(404, 'Task not found');
  if (!(await clientMarkTaskDone(session.clientId, id))) throw new ApiError(404, 'Task not found');
  return { ok: true };
});
