// Sign-in with Auth.js: an email magic link (sent through Resend) and, when configured, Google.
import 'server-only';
import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';
import Resend from 'next-auth/providers/resend';
import { PrismaAdapter } from '@auth/prisma-adapter';
import { cookies } from 'next/headers';
import { acceptInvites, onUserCreated } from '@velox/core/account';
import { prisma } from '@velox/core/db';

export const googleEnabled = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
const FROM = process.env.RESEND_FROM || 'VELOX <login@velox.click>';

async function sendMagicLink({ identifier: email, url }: { identifier: string; url: string }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // Local development without Resend: the link is printed in the terminal instead of emailed.
    if (process.env.NODE_ENV === 'production' && process.env.AUTH_DEV_LINKS !== '1') {
      throw new Error('RESEND_API_KEY is not set, so sign-in emails cannot be sent.');
    }
    console.log(`[auth] sign-in link for ${email}: ${url}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: email,
      subject: 'Your VELOX sign-in link',
      text: `Open this link to sign in to VELOX:\n\n${url}\n\nIt works once and expires in 24 hours. If you did not ask for it, ignore this email.`,
      html: `<p>Open this link to sign in to VELOX:</p><p><a href="${url}">Sign in to VELOX</a></p><p>It works once and expires in 24 hours. If you did not ask for it, ignore this email.</p>`,
    }),
  });
  if (!res.ok) throw new Error(`Resend refused the sign-in email (${res.status}).`);
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // Signed cookie sessions: no session table, and the plan is always read fresh from the database.
  session: { strategy: 'jwt' },
  trustHost: true,
  pages: { signIn: '/login', verifyRequest: '/login/check-email', error: '/login' },
  providers: [
    Resend({ apiKey: process.env.RESEND_API_KEY ?? 'not-set', from: FROM, sendVerificationRequest: sendMagicLink }),
    ...(googleEnabled ? [Google({ allowDangerousEmailAccountLinking: true })] : []),
  ],
  events: {
    // A new account: give it a referral code, note who invited it (cookie set by /r/<code>), join invites.
    async createUser({ user }) {
      if (!user.id) return;
      let ref: string | null = null;
      try {
        ref = (await cookies()).get('vx_ref')?.value ?? null;
      } catch {
        /* no request cookies available */
      }
      await onUserCreated(user.id, ref).catch((err) => console.error('[auth] onUserCreated failed:', err?.message));
    },
    async signIn({ user }) {
      if (user.id) await acceptInvites(user.id).catch(() => {});
    },
  },
  callbacks: {
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
