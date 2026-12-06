import { EstimatePdf, Prospect } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';
import { requireAdmin } from '@/lib/auth';
import { assertId } from '../../../_util';

/** The stored one-page estimate, for Ahmed to read before he sends it. */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  await requireAdmin();
  const prospect = await Prospect.findOne({ agencyId: assertId(id) }).select('_id').lean();
  const pdf = prospect ? await EstimatePdf.findOne({ prospectId: prospect._id }).lean() : null;
  if (!pdf) throw new ApiError(404, 'No estimate has been made for this agency yet.');
  const data = Buffer.from((pdf.pdfData as any).buffer ?? pdf.pdfData);
  return new Response(new Uint8Array(data), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${pdf.fileName}"`, 'Cache-Control': 'no-store' } });
});
