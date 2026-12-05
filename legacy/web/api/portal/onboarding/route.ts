import { submitOnboarding } from '@velox/core/delivery/clients';
import { hitRateLimit } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireClient } from '@/lib/auth';

export const dynamic = 'force-dynamic';

const short = (max: number) => z.string().trim().max(max);
const list = (max: number, len: number) =>
  z.array(short(len)).max(max * 2).transform((xs) => xs.filter(Boolean).slice(0, max));

const schema = z.object({
  businessName: short(150).min(2, 'Enter your business name'),
  contactName: short(120).optional(),
  niche: short(80).min(2, 'Enter your service type'),
  locations: z
    .array(z.object({ city: short(100), address: short(250).optional() }))
    .max(3)
    .transform((ls) => ls.filter((l) => l.city))
    .refine((ls) => ls.length >= 1, 'Add at least one location with a city'),
  services: list(20, 120),
  websiteUrl: short(300)
    .min(4, 'Enter your website address')
    .refine((v) => /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v), 'Enter a valid website address'),
  cmsType: short(40).optional(),
  googleProfileAccess: z.boolean(),
  customerQuestions: list(10, 300).refine((qs) => qs.length >= 3, 'Add at least 3 questions your customers ask'),
  knownCompetitors: list(10, 150),
  approvalContact: short(200).optional(),
  notes: short(3000).optional(),
});

export const POST = route(async (req) => {
  const session = await requireClient();
  if (!(await hitRateLimit(`onboarding:${session.clientId}`, 10, 3600))) throw new ApiError(429, 'Too many submissions. Please try again later.');
  const input = await body(req, schema);
  await submitOnboarding(session.clientId, input); // always the session's own client
  return { ok: true };
});
