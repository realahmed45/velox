import 'server-only';
import type { User } from '@velox/core/db';
import { prisma } from '@velox/core/db';

/** A search the user may open: their own, or one made in their workspace. Null otherwise. */
export async function searchFor(user: Pick<User, 'id' | 'workspaceId'>, searchId: string) {
  const search = await prisma.search.findUnique({ where: { id: searchId } });
  if (!search) return null;
  if (search.userId === user.id) return search;
  if (user.workspaceId && search.workspaceId === user.workspaceId) return search;
  return null;
}

/** Where clause for "my searches": own ones plus the workspace's. */
export function mySearches(user: Pick<User, 'id' | 'workspaceId'>) {
  return user.workspaceId ? { OR: [{ userId: user.id }, { workspaceId: user.workspaceId }] } : { userId: user.id };
}
