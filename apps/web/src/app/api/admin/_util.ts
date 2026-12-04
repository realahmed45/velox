import { ApiError } from '@/lib/api';

/** Validates a Mongo ObjectId route param; anything else is a 404. */
export function assertId(id: string | undefined): string {
  if (!id || !/^[a-f0-9]{24}$/.test(id)) throw new ApiError(404, 'Not found');
  return id;
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
