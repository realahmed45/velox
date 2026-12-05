import { billingPortalLink } from '@velox/core/delivery/creem';
import { env } from '@velox/core/env';
import { Client } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';
import { requireClient } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const POST = route(async () => {
  const session = await requireClient();
  const client = await Client.findById(session.clientId).select('creemCustomerId').lean();
  if (!client?.creemCustomerId || !env('CREEM_API_KEY')) throw new ApiError(404, 'Billing is not available for this account. Please contact us.');
  return { url: await billingPortalLink(client.creemCustomerId) };
});
