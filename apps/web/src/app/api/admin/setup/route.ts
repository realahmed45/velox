import { runSetupChecks } from '@velox/core/setup';
import { route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Runs the live setup checks. Makes small real requests to every connected service. */
export const POST = route(async () => {
  await requireAdmin();
  return { checks: await runSetupChecks(), ranAt: new Date().toISOString() };
});
