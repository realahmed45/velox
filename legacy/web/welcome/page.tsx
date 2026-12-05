import { PLANS, type PlanId } from '@velox/core/config/pricing';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Payment received', robots: { index: false, follow: false } };

export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan } = await searchParams;
  const planName = plan && plan in PLANS && plan !== 'free' ? PLANS[plan as PlanId].name : null;
  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-ink-600">
        <div className="container-site flex h-16 items-center">
          <Link href="/" className="text-xl font-extrabold tracking-[0.3em] text-gold">
            VELOX
          </Link>
        </div>
      </header>
      <div className="container-site flex flex-1 items-center py-16">
        <div className="card-gold mx-auto w-full max-w-xl p-8 sm:p-10">
          <p className="eyebrow">Payment received</p>
          <h1 className="mt-3 text-3xl sm:text-4xl">Thank you. You are in.</h1>
          <p className="mt-4 text-bone-muted">
            {planName ? (
              <>
                Your <strong className="text-bone">{planName}</strong> is confirmed.{' '}
              </>
            ) : null}
            Check your email for your portal link. It usually arrives within a minute or two.
          </p>
          <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-bone-muted">
            <li>Open the welcome email and click the portal link.</li>
            <li>Fill in the 5-minute onboarding form.</li>
            <li>We start your baseline scan as soon as the form is in.</li>
          </ol>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link href="/portal/login" className="btn-gold">
              Go to portal login
            </Link>
            <Link href="/" className="btn-outline">
              Back to site
            </Link>
          </div>
          <p className="mt-6 text-xs text-bone-dim">
            No email after 10 minutes? Check spam, then request a fresh link on the portal login page using the email you paid with.
          </p>
        </div>
      </div>
    </main>
  );
}
