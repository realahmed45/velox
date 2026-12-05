import { isValidTimezone } from '@velox/core/outreach/time';
import { z } from 'zod';

export const campaignSchema = z.object({
  name: z.string().trim().min(2).max(120),
  niche: z.string().trim().toLowerCase().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  country: z.string().trim().max(80).default(''),
  timezone: z.string().trim().refine(isValidTimezone, 'Unknown timezone. Use an IANA name such as Europe/London'),
  dailyLimit: z.number().int().min(1).max(120),
  active: z.boolean().default(true),
});

export const campaignPatchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  niche: z.string().trim().toLowerCase().min(2).max(80),
  city: z.string().trim().min(2).max(80),
  country: z.string().trim().max(80),
  timezone: z.string().trim().refine(isValidTimezone, 'Unknown timezone. Use an IANA name such as Europe/London'),
  dailyLimit: z.number().int().min(1).max(120),
  active: z.boolean(),
}).partial();
