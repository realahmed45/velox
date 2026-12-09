'use server';

import { revalidatePath } from 'next/cache';
import { isPlanId } from '@velox/core/config';
import { prisma } from '@velox/core/db';
import { requireAdmin } from '@/lib/user';

/** Manual plan override by the owner (for support cases and testing). */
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
