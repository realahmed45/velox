import { Report } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';
import { getAdminSession, getPortalSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export const GET = route<{ id: string }>(async (_req, { id }) => {
  const notFound = new ApiError(404, 'Report not found');
  if (!/^[a-f0-9]{24}$/.test(id)) throw notFound;
  const [admin, portal] = await Promise.all([getAdminSession(), getPortalSession()]);
  if (!admin && !portal?.clientId) throw notFound;

  const report = await Report.findById(id).select('+pdfData').lean();
  if (!report) throw notFound;
  // Clients may only read their own reports. 404 (not 403) so existence is never revealed.
  if (!admin && String(report.clientId ?? '') !== portal!.clientId) throw notFound;

  // Lean documents return a BSON Binary for Buffer fields.
  const raw = report.pdfData as unknown;
  const inner = (raw as { buffer?: unknown } | null)?.buffer;
  const bytes = Buffer.isBuffer(raw) ? raw : inner instanceof Uint8Array ? Buffer.from(inner) : null;
  if (!bytes?.length) throw notFound;

  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="velox-report-${id}.pdf"`,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
});
