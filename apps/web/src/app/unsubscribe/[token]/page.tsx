import { readUnsubscribeToken } from '@velox/core/crypto';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Unsubscribe', robots: { index: false, follow: false } };

const CONTACT = process.env.CONTACT_EMAIL || process.env.ADMIN_EMAIL || '';

export default async function UnsubscribePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ state?: string }> }) {
  const { token } = await params;
  const { state } = await searchParams;
  const valid = !!readUnsubscribeToken(decodeURIComponent(token));
  const view = state === 'done' ? 'done' : state === 'error' ? 'error' : valid ? 'ask' : 'invalid';
  const byHand = CONTACT ? (
    <>
      email{' '}
      <a href={`mailto:${CONTACT}?subject=Unsubscribe`} className="text-gold underline">
        {CONTACT}
      </a>{' '}
      with the word &ldquo;unsubscribe&rdquo;
    </>
  ) : (
    <>reply &ldquo;no&rdquo; to the email you received</>
  );

  return (
    <main className="flex min-h-screen items-center justify-center p-5">
      <div className="card w-full max-w-xl text-center">
        <p className="mb-6 text-lg font-extrabold tracking-[0.3em] text-gold">VELOX</p>
        {view === 'ask' && (
          <>
            <h1 className="text-2xl">Stop emails from VELOX?</h1>
            <p className="mt-4 text-bone-muted">One click and we will not email you or your company again.</p>
            <form method="post" action={`/api/unsubscribe/${encodeURIComponent(token)}`} className="mt-8">
              <button type="submit" className="btn-gold">
                Unsubscribe
              </button>
            </form>
          </>
        )}
        {view === 'done' && (
          <>
            <h1 className="text-2xl">You will not hear from us again.</h1>
            <p className="mt-4 text-bone-muted">Your address and your company have been removed from our outreach list for good. Nothing else is needed.</p>
          </>
        )}
        {view === 'invalid' && (
          <>
            <h1 className="text-2xl">This unsubscribe link is not valid.</h1>
            <p className="mt-4 text-bone-muted">It may have been cut off when it was copied. To be removed by hand, {byHand}.</p>
          </>
        )}
        {view === 'error' && (
          <>
            <h1 className="text-2xl">We could not process this right now.</h1>
            <p className="mt-4 text-bone-muted">Please try again, or {byHand} and we will remove you by hand.</p>
          </>
        )}
        <p className="mt-8 text-xs text-bone-dim">
          <a href="/privacy" className="underline">
            Privacy
          </a>
        </p>
      </div>
    </main>
  );
}
