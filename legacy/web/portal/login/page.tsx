import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import LoginForm from '@/components/portal/LoginForm';
import { getPortalSession } from '@/lib/auth';

export const metadata: Metadata = { title: 'Log in' };
export const dynamic = 'force-dynamic';

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getPortalSession()) redirect('/portal');
  const { error } = await searchParams;
  return (
    <div className="container-site py-16 sm:py-24">
      <div className="card mx-auto w-full max-w-md p-8">
        <p className="eyebrow">Client portal</p>
        <h1 className="mt-3 text-3xl">Log in</h1>
        <p className="mt-3 text-sm text-bone-muted">Enter the email you signed up with. We will send you a one-time login link. No password needed.</p>
        {error ? (
          <p role="alert" className="mt-5 border border-warn p-3 text-sm text-warn">
            That login link has expired or was already used. Request a fresh one below.
          </p>
        ) : null}
        <div className="mt-6">
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
