import { Prospect, Suppression } from '@velox/core/models';
import { cancelPending } from '@velox/core/outreach/sender';
import { z } from 'zod';
import { body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  wholeDomain: z.boolean().default(false),
});

/** Manually add an address (optionally its whole domain) to the never-email list. */
export const POST = route(async (req) => {
  await requireAdmin();
  const { email, wholeDomain } = await body(req, schema);
  const domain = email.split('@')[1];
  await Suppression.updateOne(
    { email },
    { $setOnInsert: { email, reason: 'manual' }, ...(wholeDomain ? { $set: { domain } } : {}) },
    { upsert: true },
  );
  // Stop anything already scheduled for matching prospects.
  const prospects = await Prospect.find(wholeDomain ? { email: new RegExp(`@${domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } : { email })
    .select('_id status')
    .lean();
  for (const p of prospects) {
    await cancelPending(p._id, 'suppressed manually');
    if (p.status !== 'converted') await Prospect.updateOne({ _id: p._id }, { $set: { status: 'unsubscribed' } });
  }
  return { ok: true, prospectsStopped: prospects.length };
});
