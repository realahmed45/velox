import { sendMagicLink } from '@velox/core/delivery/clients';
import { hitRateLimit } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, clientIp, route } from '@/lib/api';

export const dynamic = 'force-dynamic';

const schema = z.object({ email: z.string().trim().toLowerCase().email().max(200) });
const MESSAGE = 'If that email has a VELOX account, a login link is on its way. It expires in 15 minutes.';

export const POST = route(async (req) => {
  const { email } = await body(req, schema);
  if (!(await hitRateLimit(`portal-login:ip:${clientIp(req)}`, 5, 900))) throw new ApiError(429, 'Too many attempts. Please wait 15 minutes and try again.');
  // Per-email limit is silent, so the response never reveals whether an account exists.
  if (await hitRateLimit(`portal-login:email:${email}`, 3, 900)) {
    try {
      await sendMagicLink(email);
    } catch (err) {
      console.error('[portal login] could not send magic link:', err instanceof Error ? err.message : err);
    }
  }
  return { ok: true, message: MESSAGE };
});
