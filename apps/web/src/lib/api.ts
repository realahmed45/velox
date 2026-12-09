import 'server-only';
import { NextResponse } from 'next/server';
import { userForApiKey } from '@velox/core/integrations';
import { enforcePlan } from '@velox/core/usage';

/** Checks "Authorization: Bearer vx_…" and that the key's owner is on a plan with API access. */
export async function apiUser(req: Request) {
  const header = req.headers.get('authorization') ?? '';
  const user = await userForApiKey(header.startsWith('Bearer ') ? header.slice(7).trim() : null);
  if (!user) return { error: NextResponse.json({ error: 'Invalid or missing API key.' }, { status: 401 }) };
  const allowed = await enforcePlan(user.id, 'export:api');
  if (!allowed.ok) return { error: NextResponse.json({ error: 'API access is part of the Agency plan.' }, { status: 403 }) };
  return { user };
}
