import { Agency, getSettings, Settings } from '@velox/core/models';
import { decide } from '@velox/core/research/decide';
import { enqueue } from '@velox/core/queue';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const hour = z.number().int().min(0).max(24);
const schema = z
  .object({
    autopilot: z.boolean(),
    pauseAllSending: z.boolean(),
    sendWindowStartHour: hour,
    sendWindowEndHour: hour,
    placesMaxResults: z.number().int().min(1).max(60),
    researchPerDay: z.number().int().min(0).max(500),
    placesSearchesPerDay: z.number().int().min(0).max(50),
    skipInternalTools: z.boolean(),
    autoApprove: z.boolean(),
  })
  .partial()
  .strict();

export const GET = route(async () => {
  await requireAdmin();
  return { settings: await getSettings() };
});

export const PATCH = route(async (req) => {
  await requireAdmin();
  const patch = await body(req, schema);
  if (!Object.keys(patch).length) throw new ApiError(400, 'Nothing to update');
  const current = await getSettings();
  const start = patch.sendWindowStartHour ?? current.sendWindowStartHour ?? 9;
  const end = patch.sendWindowEndHour ?? current.sendWindowEndHour ?? 17;
  if (end <= start) throw new ApiError(400, 'The send window must end after it starts');
  await Settings.updateOne({ key: 'global' }, { $set: patch }, { upsert: true });
  // Changing this rule re-decides every researched agency at once (no pages are re-read).
  if (patch.skipInternalTools !== undefined && patch.skipInternalTools !== (current.skipInternalTools !== false)) {
    const affected = await Agency.find({ internalToolsSignal: { $gt: '' }, researchedAt: { $ne: null } }).select('_id').lean();
    for (const a of affected) await decide(a._id);
  }
  // Turning autopilot on starts work straight away instead of waiting for the next 10-minute tick.
  if (patch.autopilot === true) await enqueue('autopilot.tick', {}, { unique: true, maxAttempts: 1 });
  return { ok: true, settings: await getSettings() };
});
