'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getPlan, type ExportKind } from '@velox/core/config';
import { createApiKey, disconnectGoogle, revokeApiKey, saveWebhookUrl, type WebhookKind } from '@velox/core/integrations';
import { enforcePlan } from '@velox/core/usage';
import { requireUser } from '@/lib/user';

const back = (kind: 'notice' | 'problem', text: string) => redirect(`/integrations?${kind}=${encodeURIComponent(text)}`);

async function gate(userId: string, kind: ExportKind) {
  const allowed = await enforcePlan(userId, `export:${kind}`);
  if (!allowed.ok) back('problem', `${allowed.message}${allowed.upgradeTo ? ` It is included in ${getPlan(allowed.upgradeTo).name}.` : ''}`);
}

export async function saveWebhook(formData: FormData) {
  const user = await requireUser();
  const kind = (formData.get('kind') === 'ghl' ? 'ghl' : 'webhook') as WebhookKind;
  await gate(user.id, kind);
  try {
    await saveWebhookUrl(user.id, kind, String(formData.get('url') ?? ''));
  } catch (err) {
    back('problem', err instanceof Error ? err.message : 'That address could not be saved.');
  }
  back('notice', 'Saved.');
}

export async function newApiKey() {
  const user = await requireUser();
  await gate(user.id, 'api');
  const key = await createApiKey(user.id);
  // The key is shown once, on the next page load, through a short-lived cookie that only the server reads.
  (await cookies()).set('vx_new_key', key, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60, path: '/integrations' });
  redirect('/integrations?key=new');
}

export async function removeApiKey() {
  const user = await requireUser();
  await revokeApiKey(user.id);
  back('notice', 'The API key was deleted. Requests with it no longer work.');
}

export async function removeGoogle() {
  const user = await requireUser();
  await disconnectGoogle(user.id);
  back('notice', 'Google Sheets disconnected.');
}
