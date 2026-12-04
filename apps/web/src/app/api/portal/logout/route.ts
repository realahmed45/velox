import { endSession } from '@/lib/auth';
import { route } from '@/lib/api';

export const dynamic = 'force-dynamic';

export const POST = route(async () => {
  await endSession('portal');
  return { ok: true };
});
