import { Business } from '@velox/core/models';
import { enqueue } from '@velox/core/queue';
import { normalizeDomain, normalizeName } from '@velox/core/scanner/match';
import { createScan } from '@velox/core/scanner/run';
import { z } from 'zod';
import { body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { escapeRegex } from '../_util';

const schema = z.object({
  businessName: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  niche: z.string().trim().toLowerCase().min(2).max(80),
  website: z.string().trim().max(300).optional(),
  scanType: z.enum(['manual', 'audit']).default('manual'),
});

/** Admin → Scans: run a scan for any business (no rate limit). Finds or creates the Business first. */
export const POST = route(async (req) => {
  await requireAdmin();
  const input = await body(req, schema);
  const domain = normalizeDomain(input.website);
  const normalizedName = normalizeName(input.businessName);

  let business = domain ? await Business.findOne({ domain }) : null;
  if (!business) business = await Business.findOne({ normalizedName, city: new RegExp(`^${escapeRegex(input.city)}$`, 'i') });
  if (!business) {
    business = await Business.create({
      name: input.businessName,
      normalizedName,
      domain,
      website: input.website ?? '',
      city: input.city,
      niche: input.niche,
    });
  } else {
    if (!business.niche) business.niche = input.niche;
    if (!business.city) business.city = input.city;
    if (!business.domain && domain) {
      business.domain = domain;
      business.website = input.website ?? '';
    }
    await business.save();
  }

  // Scan with the niche + city the admin typed, even if an older record says otherwise.
  const scan = await createScan({ ...business.toObject(), niche: input.niche, city: input.city }, input.scanType);
  await enqueue('scan.run', { scanId: String(scan._id) });
  return { ok: true, scanId: String(scan._id) };
});
