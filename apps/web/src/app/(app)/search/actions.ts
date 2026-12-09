'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { PlanId } from '@velox/core/config';
import { startSearch } from '@velox/core/usage';
import { requireUser } from '@/lib/user';

export type SearchState =
  | null
  | { kind: 'queued'; niche: string; city: string }
  | { kind: 'blocked'; message: string; upgradeTo: PlanId | null }
  | { kind: 'error'; message: string };

const Input = z.object({
  niche: z.string().trim().min(2, 'Enter a niche, for example "dentists".').max(80),
  city: z.string().trim().min(2, 'Enter a city, for example "Dubai".').max(80),
});

export async function runSearch(_prev: SearchState, formData: FormData): Promise<SearchState> {
  const user = await requireUser();
  const parsed = Input.safeParse({ niche: formData.get('niche'), city: formData.get('city') });
  if (!parsed.success) return { kind: 'error', message: parsed.error.issues[0].message };

  try {
    // startSearch is the server-side gate: it checks the plan and counts the search in one transaction.
    const result = await startSearch(user.id, parsed.data);
    revalidatePath('/search');
    if (!result.ok) return { kind: 'blocked', message: result.message, upgradeTo: result.upgradeTo };
    return { kind: 'queued', ...parsed.data };
  } catch (err) {
    console.error('[search] could not start:', err instanceof Error ? err.message : err);
    return { kind: 'error', message: 'The search could not be started. Please try again.' };
  }
}
