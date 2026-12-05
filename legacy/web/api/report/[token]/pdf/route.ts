import { readReportToken } from '@velox/core/crypto';
import { Report } from '@velox/core/models';
import { ApiError, route } from '@/lib/api';

export const dynamic = 'force-dynamic';

/** PDF copy of a personal report page. The signed token in the link is the only credential. */
export const GET = route<{ token: string }>(async (_req, { token }) => {
  const notFound = new ApiError(404, 'Report not found');
  const scanId = readReportToken(decodeURIComponent(token));
  if (!scanId) throw notFound;
  const report = await Report.findOne({ scanId, kind: 'free_scan' }).sort({ createdAt: -1 }).select('+pdfData').lean();
  // Lean documents return a BSON Binary for Buffer fields.
  const raw = report?.pdfData as unknown;
  const inner = (raw as { buffer?: unknown } | null)?.buffer;
  const bytes = Buffer.isBuffer(raw) ? raw : inner instanceof Uint8Array ? Buffer.from(inner) : null;
  if (!bytes?.length) throw notFound;
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="velox-ai-visibility-report.pdf"',
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
});
