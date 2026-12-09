import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { prisma } from '@velox/core/db';
import { isAdminEmail } from '@velox/core/env';
import { auth } from './auth';

/** The signed-in user from the database, or null. */
export async function currentUser() {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  return prisma.user.findUnique({ where: { id } });
}

/** For pages that need a login: sends visitors to /login. */
export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}

/** For /admin: anyone but the owner gets a plain 404. */
export async function requireAdmin() {
  const user = await currentUser();
  if (!user || !isAdminEmail(user.email)) notFound();
  return user;
}
