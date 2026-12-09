import { PrismaClient } from '@prisma/client';

// One client per process. In Next.js dev the module is reloaded often, so the client is kept on globalThis.
const globalForPrisma = globalThis as unknown as { veloxPrisma?: PrismaClient };

export const prisma: PrismaClient = globalForPrisma.veloxPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.veloxPrisma = prisma;

export type { Prisma, User, Search, Job, UsageCounter, WebhookEvent, Business } from '@prisma/client';
