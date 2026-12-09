// Things that happen around an account: referral codes, workspace members and invites.
import { randomToken } from './crypto';
import { prisma } from './db';
import { effectivePlan } from './usage';

/** Runs once when a user is created: gives them a referral code, records who invited them, joins pending invites. */
export async function onUserCreated(userId: string, referredByCode?: string | null): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return;
  const data: { refCode?: string; referredById?: string } = {};
  if (!user.refCode) data.refCode = randomToken(6).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  if (referredByCode && !user.referredById) {
    const referrer = await prisma.user.findUnique({ where: { refCode: referredByCode } });
    if (referrer && referrer.id !== userId) {
      data.referredById = referrer.id;
      await prisma.referral.upsert({
        where: { referredUserId: userId },
        create: { referrerId: referrer.id, referredUserId: userId },
        update: {},
      });
    }
  }
  if (Object.keys(data).length) await prisma.user.update({ where: { id: userId }, data });
  await acceptInvites(userId);
}

/** The referral code of a user, created on first use for accounts made before codes existed. */
export async function refCodeOf(userId: string): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.refCode) return user.refCode;
  await onUserCreated(userId);
  return (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).refCode!;
}

/** Puts the user into a workspace that invited their email (if they are not in one already). */
export async function acceptInvites(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.workspaceId) return;
  const invite = await prisma.workspaceInvite.findFirst({ where: { email: user.email.toLowerCase() }, orderBy: { createdAt: 'asc' } });
  if (!invite) return;
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { workspaceId: invite.workspaceId, role: 'member' } }),
    prisma.workspaceInvite.delete({ where: { id: invite.id } }),
  ]);
}

/** The owner's workspace, created the first time it is needed. */
export async function ensureWorkspace(ownerId: string) {
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: ownerId } });
  if (owner.workspaceId && owner.role === 'owner') {
    const existing = await prisma.workspace.findUnique({ where: { id: owner.workspaceId } });
    if (existing && existing.ownerId === ownerId) return existing;
  }
  if (owner.role === 'member') throw new Error('You are a member of another workspace.');
  const workspace = await prisma.workspace.create({ data: { name: owner.name || owner.email.split('@')[0], ownerId } });
  await prisma.user.update({ where: { id: ownerId }, data: { workspaceId: workspace.id, role: 'owner' } });
  return workspace;
}

export async function workspaceOverview(ownerId: string) {
  const workspace = await ensureWorkspace(ownerId);
  const [members, invites, owner] = await Promise.all([
    prisma.user.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'asc' }, select: { id: true, email: true, role: true } }),
    prisma.workspaceInvite.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'asc' } }),
    prisma.user.findUniqueOrThrow({ where: { id: ownerId } }),
  ]);
  const plan = effectivePlan(owner);
  return { workspace, members, invites, plan, seatsUsed: members.length + invites.length, seats: plan.seats };
}

/** Invites an email to the owner's workspace. Seats come from the owner's plan. */
export async function inviteMember(ownerId: string, rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email address.');
  const { workspace, seats, seatsUsed, members } = await workspaceOverview(ownerId);
  if (members.some((m) => m.email === email)) throw new Error('That person is already in your workspace.');
  if (seatsUsed >= seats) throw new Error(`Your plan has ${seats} seat${seats === 1 ? '' : 's'} and all are in use.`);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing?.workspaceId) throw new Error('That person already belongs to a workspace.');
  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { workspaceId: workspace.id, role: 'member' } });
  } else {
    await prisma.workspaceInvite.upsert({
      where: { workspaceId_email: { workspaceId: workspace.id, email } },
      create: { workspaceId: workspace.id, email },
      update: {},
    });
  }
}

export async function removeMember(ownerId: string, target: { userId?: string; inviteId?: string }): Promise<void> {
  const workspace = await ensureWorkspace(ownerId);
  if (target.inviteId) await prisma.workspaceInvite.deleteMany({ where: { id: target.inviteId, workspaceId: workspace.id } });
  if (target.userId && target.userId !== ownerId) {
    await prisma.user.updateMany({ where: { id: target.userId, workspaceId: workspace.id, role: 'member' }, data: { workspaceId: null, role: 'owner' } });
  }
}

export async function saveBranding(ownerId: string, name: string, logoUrl: string): Promise<void> {
  const workspace = await ensureWorkspace(ownerId);
  await prisma.workspace.update({
    where: { id: workspace.id },
    data: { branding: { name: name.trim().slice(0, 80), logoUrl: logoUrl.trim().slice(0, 300) } },
  });
}
