import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui/basics';
import { googleEnabled, signIn } from '@/lib/auth';
import { currentUser } from '@/lib/user';

export const metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
  Verification: 'That sign-in link was already used or has expired. Enter your email to get a new one.',
  Configuration: 'Sign-in is not set up correctly on the server. Please try again later.',
  AccessDenied: 'Sign-in was refused.',
  EmailSend: 'We could not send the sign-in email. Please try again in a minute.',
};

async function emailSignIn(formData: FormData) {
  'use server';
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect('/login?error=BadEmail');
  try {
    // redirect: false, so we can show our own "check your email" page afterwards.
    await signIn('resend', { email, redirect: false, redirectTo: '/search' });
  } catch (err) {
    console.error('[auth] sending the sign-in link failed:', err instanceof Error ? err.message : err);
    redirect('/login?error=EmailSend');
  }
  redirect('/login/check-email');
}

async function googleSignIn() {
  'use server';
  await signIn('google', { redirectTo: '/search' });
}

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect('/search');
  const { error } = await searchParams;
  const message = error ? (ERRORS[error] ?? (error === 'BadEmail' ? 'Enter a valid email address.' : 'Sign-in failed. Please try again.')) : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-secondary/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <Link href="/" className="mb-2 text-sm font-bold tracking-[0.25em] text-primary">
            VELOX
          </Link>
          <CardTitle className="text-xl">Sign in or create an account</CardTitle>
          <CardDescription>Free plan, no card needed. We email you a link; there is no password.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {message && (
            <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
              {message}
            </p>
          )}
          <form action={emailSignIn} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com" required />
            </div>
            <Button type="submit" className="w-full">
              Email me a sign-in link
            </Button>
          </form>
          {googleEnabled && (
            <form action={googleSignIn}>
              <Button type="submit" variant="outline" className="w-full">
                Continue with Google
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
