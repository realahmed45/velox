import { Agency, Client } from '@velox/core/models';
import { suppress } from '@velox/core/outreach/suppress';
import { decide } from '@velox/core/research/decide';
import { normalizeDomain } from '@velox/core/domain';
import { Suppression } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({ kind: z.enum(['address', 'domain', 'client']), value: z.string().trim().min(3).max(200), name: z.string().trim().max(120).optional() });

/** Add an address or a whole domain to the do-not-contact list, or record an existing client. */
export const POST = route(async (req) => {
  await requireAdmin();
  const { kind, value, name } = await body(req, schema);
  let domain = '';
  if (kind === 'address') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) throw new ApiError(400, 'That is not an email address.');
    await suppress(value, 'manual');
  } else {
    domain = normalizeDomain(value);
    if (!domain || !domain.includes('.')) throw new ApiError(400, 'That is not a website or domain.');
    if (kind === 'domain') await Suppression.updateOne({ email: `*@${domain}` }, { $set: { domain }, $setOnInsert: { email: `*@${domain}`, reason: 'manual' } }, { upsert: true });
    else await Client.updateOne({ domain }, { $set: { name: name || domain }, $setOnInsert: { domain } }, { upsert: true });
    // An agency already in the system is re-decided at once, so it leaves the outreach list.
    const agency = await Agency.findOne({ domain, researchedAt: { $ne: null } }).select('_id').lean();
    if (agency) await decide(agency._id);
  }
  return { ok: true };
});
