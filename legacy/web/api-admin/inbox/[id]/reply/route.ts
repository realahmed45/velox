import { InboundReply, Prospect } from '@velox/core/models';
import { ensureReportPdf } from '@velox/core/public';
import { sendManualReply } from '@velox/core/outreach/sender';
import { z } from 'zod';
import { ApiError, body, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../../_util';

export const POST = route<{ id: string }>(async (req, { id }) => {
  await requireAdmin();
  const input = await body(req, z.object({ text: z.string().trim().min(2).max(10_000), withReport: z.boolean().optional() }));
  const { withReport } = input;
  const reply = await InboundReply.findById(assertId(id)).select('prospectId').lean();
  if (!reply) throw new ApiError(404, 'Reply not found');
  if (withReport) {
    // Make the PDF copy before the prospect opens the link.
    const prospect = reply.prospectId ? await Prospect.findById(reply.prospectId).select('scanId').lean() : null;
    if (!prospect?.scanId) throw new ApiError(400, 'This prospect has no scan yet, so there is no report to send.');
    await ensureReportPdf(String(prospect.scanId));
  }
  try {
    await sendManualReply(id, input.text);
  } catch (err) {
    throw new ApiError(502, `Could not send the reply: ${err instanceof Error ? err.message.slice(0, 200) : 'unknown error'}`);
  }
  return { ok: true };
});
