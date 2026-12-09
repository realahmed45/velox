'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { sha256 } from '@velox/core/crypto';
import { startAnonymousSearch } from '@velox/core/usage';

/** The search box on the public page: no login, 10 results, a few tries a day per visitor. */
export async function trySearch(formData: FormData) {
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown';
  // Only a salted hash of the address is stored, to count tries.
  const ipHash = sha256(`${ip}:${process.env.AUTH_SECRET ?? ''}`).slice(0, 32);
  const result = await startAnonymousSearch(ipHash, { niche: String(formData.get('niche') ?? ''), city: String(formData.get('city') ?? '') });
  if (!result.ok) redirect(`/?problem=${encodeURIComponent(result.message)}#try`);
  redirect(`/try/${result.searchId}`);
}
