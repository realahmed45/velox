import { SCAN_CONFIG } from '@velox/core/config';
import { Business, getSettings, Prospect } from '@velox/core/models';
import { hasMx } from '@velox/core/outreach/crawler';
import { isSuppressed, suppress } from '@velox/core/outreach/leads';
import { cancelPending } from '@velox/core/outreach/sender';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../_util';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('skip') }),
  z.object({ action: z.literal('suppress') }),
  z.object({ action: z.literal('email'), email: z.string().trim().toLowerCase().email().max(200) }),
]);

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const input = await body(req, schema);
  const prospect = await Prospect.findById(assertId(id));
  if (!prospect) throw new ApiError(404, 'Prospect not found');

  if (input.action === 'skip') {
    await cancelPending(prospect._id, 'skipped manually');
    prospect.status = 'skipped';
    prospect.skipReason = 'manual';
    await prospect.save();
    return { ok: true };
  }

  if (input.action === 'suppress') {
    const business = await Business.findById(prospect.businessId).lean();
    const addresses = new Set([prospect.email, ...(business?.emails ?? []).map((e) => e.address)].filter(Boolean));
    if (!addresses.size) throw new ApiError(400, 'This prospect has no email address to suppress');
    for (const address of addresses) await suppress(address, 'manual');
    await cancelPending(prospect._id, 'suppressed manually');
    if (prospect.status !== 'converted') prospect.status = 'unsubscribed';
    await prospect.save();
    return { ok: true };
  }

  // Manual email: only an address the admin has found on the business's own website.
  const email = input.email;
  if (await isSuppressed(email)) throw new ApiError(400, 'That address is on the suppression list');
  const verifiedMx = await hasMx(email.split('@')[1]);
  if (!verifiedMx) throw new ApiError(400, 'That domain has no mail server (MX record), so the address cannot receive email');
  await Business.updateOne({ _id: prospect.businessId }, { $pull: { emails: { address: email } } });
  await Business.updateOne(
    { _id: prospect.businessId },
    { $push: { emails: { $each: [{ address: email, source: 'manual', verifiedMx }], $position: 0 } } },
  );
  prospect.email = email;
  if (prospect.status === 'skipped' && prospect.skipReason === 'no email') {
    const settings = await getSettings();
    if ((prospect.score ?? 100) <= (settings.qualifyMaxScore ?? SCAN_CONFIG.qualifyMaxScore)) {
      prospect.status = 'qualified';
      prospect.skipReason = undefined;
    }
  }
  await prospect.save();
  return { ok: true, status: prospect.status };
});
