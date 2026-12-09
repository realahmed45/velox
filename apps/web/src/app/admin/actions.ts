'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { isPlanId } from '@velox/core/config';
import { prisma } from '@velox/core/db';
import { requireAdmin } from '@/lib/user';

/** Manual plan override by the owner (support cases, free months for referrals, testing). */
export async function setPlan(formData: FormData) {
  await requireAdmin();
  const userId = String(formData.get('userId') ?? '');
  const planId = formData.get('planId');
  if (!userId || !isPlanId(planId)) return;
  await prisma.user.update({
    where: { id: userId },
    data: {
      planId,
      planStatus: planId === 'free' ? 'free' : planId === 'ltd' ? 'lifetime' : 'active',
      planEndsAt: null,
      billingCycleStart: planId === 'free' ? null : new Date(),
    },
  });
  revalidatePath('/admin');
}

/**
 * Hides businesses for a removal request. Matches the exact name, or any business whose website or
 * Google Maps link contains the given text (for example the domain "smile-clinic.com").
 */
export async function hideBusinesses(formData: FormData) {
  await requireAdmin();
  const requestId = String(formData.get('requestId') ?? '');
  const match = String(formData.get('match') ?? '').trim();
  if (match.length < 3) redirect('/admin?problem=' + encodeURIComponent('Enter at least 3 characters to match.'));
  const { count } = await prisma.business.updateMany({
    where: {
      OR: [
        { name: { equals: match, mode: 'insensitive' } },
        { website: { contains: match, mode: 'insensitive' } },
        { googleMapsUrl: { contains: match, mode: 'insensitive' } },
      ],
    },
    data: { suppressed: true },
  });
  if (requestId && count > 0) await prisma.removalRequest.update({ where: { id: requestId }, data: { status: 'done', handledAt: new Date() } });
  redirect('/admin?notice=' + encodeURIComponent(count ? `Hidden ${count} business${count === 1 ? '' : 'es'} matching "${match}".` : `No business matches "${match}". Nothing was changed.`));
}

export async function closeRemoval(formData: FormData) {
  await requireAdmin();
  await prisma.removalRequest.update({ where: { id: String(formData.get('requestId')) }, data: { status: String(formData.get('status')) === 'rejected' ? 'rejected' : 'done', handledAt: new Date() } });
  revalidatePath('/admin');
}

/** Marks a referral's free month as given (the month itself is given in Creem or with a plan override). */
export async function markRewarded(formData: FormData) {
  await requireAdmin();
  await prisma.referral.updateMany({ where: { id: String(formData.get('referralId')), status: 'paid' }, data: { status: 'rewarded', rewardedAt: new Date() } });
  revalidatePath('/admin');
}

export async function retryJob(formData: FormData) {
  await requireAdmin();
  await prisma.job.updateMany({ where: { id: String(formData.get('jobId')), status: 'failed' }, data: { status: 'pending', attempts: 0, runAt: new Date(), lastError: null, doneAt: null } });
  revalidatePath('/admin');
}
