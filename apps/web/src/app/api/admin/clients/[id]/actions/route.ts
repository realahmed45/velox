import { Business, Client } from '@velox/core/models';
import { enqueue } from '@velox/core/queue';
import { createScan } from '@velox/core/scanner/run';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../../_util';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('monthly') }),
  z.object({ action: z.literal('audit') }),
  z.object({ action: z.literal('kit') }),
  z.object({ action: z.literal('scan'), scanType: z.enum(['weekly', 'audit']).default('weekly') }),
]);

export const POST = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const input = await body(req, schema);
  const client = await Client.findById(assertId(id)).lean();
  if (!client) throw new ApiError(404, 'Client not found');
  const clientId = String(client._id);

  if (input.action === 'monthly') {
    await enqueue('report.monthly', { clientId }, { unique: true });
    return { ok: true, queued: 'report.monthly' };
  }
  if (input.action === 'kit') {
    if (!client.onboardingCompletedAt) throw new ApiError(400, 'The client has not completed onboarding yet, so there is nothing to write the kit from.');
    await enqueue('delivery.kit', { clientId }, { unique: true });
    return { ok: true, queued: 'delivery.kit' };
  }
  if (input.action === 'audit') {
    await enqueue('report.audit', { clientId }, { unique: true });
    return { ok: true, queued: 'report.audit' };
  }

  const business = client.businessId ? await Business.findById(client.businessId).lean() : null;
  if (!business) throw new ApiError(400, 'This client has no business yet. They need to complete onboarding first.');
  if (!business.niche || !business.city) throw new ApiError(400, 'The business needs a niche and a city before it can be scanned.');
  const scan = await createScan(business, input.scanType, { ownQueries: client.targetQueries ?? [] });
  await enqueue('scan.run', { scanId: String(scan._id), clientId });
  return { ok: true, scanId: String(scan._id) };
});
