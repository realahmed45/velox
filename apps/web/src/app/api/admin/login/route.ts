import { hitRateLimit } from '@velox/core/models';
import { z } from 'zod';
import { ApiError, body, clientIp, route } from '@/lib/api';
import { checkAdminLogin, startAdminSession } from '@/lib/auth';

const schema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

export const POST = route(async (req) => {
  const { email, password } = await body(req, schema);
  if (!(await hitRateLimit(`adminlogin:${clientIp(req)}`, 10, 900))) {
    throw new ApiError(429, 'Too many login attempts. Try again in 15 minutes.');
  }
  if (!(await checkAdminLogin(email, password))) throw new ApiError(401, 'Wrong email or password');
  await startAdminSession(email.trim().toLowerCase());
  return { ok: true };
});
