import { getSettings, Settings } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';

const hour = z.number().int().min(0).max(24);
const schema = z
  .object({
    autopilot: z.boolean(),
    pauseAllSending: z.boolean(),
    maxDailyScanSpendUsd: z.number().min(0).max(1000).nullable(),
    qualifyMaxScore: z.number().int().min(0).max(100),
    sendWindowStartHour: hour,
    sendWindowEndHour: hour,
    freeScanPerIpPerDay: z.number().int().min(1).max(100),
    freeScanSitewidePerHour: z.number().int().min(1).max(1000),
    placesMaxResults: z.number().int().min(1).max(60),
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
  return { ok: true, settings: await getSettings() };
});
