import { activateClient } from '@velox/core/delivery/clients';
import { z } from 'zod';
import { body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().max(120).optional(),
  plan: z.enum(['audit', 'starter', 'growth']),
});

/** "Add client manually": same activation path as a Creem payment (portal user, tasks, welcome email). */
export const POST = route(async (req) => {
  await requireAdmin();
  const input = await body(req, schema);
  const { client, created } = await activateClient({ email: input.email, name: input.name || undefined, plan: input.plan });
  return { ok: true, id: String(client._id), created };
});
