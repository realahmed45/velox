'use server';

import { redirect } from 'next/navigation';
import { inviteMember, removeMember, saveBranding } from '@velox/core/account';
import { requireUser } from '@/lib/user';

const back = (kind: 'notice' | 'problem', text: string) => redirect(`/workspace?${kind}=${encodeURIComponent(text)}`);

export async function invite(formData: FormData) {
  const user = await requireUser();
  try {
    await inviteMember(user.id, String(formData.get('email') ?? ''));
  } catch (err) {
    back('problem', err instanceof Error ? err.message : 'The invite failed.');
  }
  back('notice', 'Added. They get access the next time they sign in with that email.');
}

export async function remove(formData: FormData) {
  const user = await requireUser();
  await removeMember(user.id, {
    userId: formData.get('userId') ? String(formData.get('userId')) : undefined,
    inviteId: formData.get('inviteId') ? String(formData.get('inviteId')) : undefined,
  });
  back('notice', 'Removed.');
}

export async function branding(formData: FormData) {
  const user = await requireUser();
  const logoUrl = String(formData.get('logoUrl') ?? '').trim();
  if (logoUrl && !/^https:\/\//i.test(logoUrl)) back('problem', 'The logo address must start with https://');
  try {
    await saveBranding(user.id, String(formData.get('name') ?? ''), logoUrl);
  } catch (err) {
    back('problem', err instanceof Error ? err.message : 'Saving failed.');
  }
  back('notice', 'Saved.');
}
