import { connectDb } from '@velox/core/db';
import { unsubscribeByToken } from '@velox/core/public';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CONTACT_EMAIL } from '@/components/site/content';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Unsubscribe',
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let state: 'done' | 'invalid' | 'error' = 'invalid';
  try {
    await connectDb();
    state = (await unsubscribeByToken(decodeURIComponent(token))) ? 'done' : 'invalid';
  } catch (err) {
    console.error('[unsubscribe] failed:', err instanceof Error ? err.message : err);
    state = 'error';
  }

  return (
    <section className="section">
      <div className="container-site">
        <div className="card mx-auto max-w-xl text-center">
          {state === 'done' && (
            <>
              <p className="eyebrow mb-4">Unsubscribed</p>
              <h1 className="text-3xl">You will not hear from us again.</h1>
              <p className="mt-4 text-bone-muted">Your address has been removed from our outreach list permanently. No further action is needed.</p>
            </>
          )}
          {state === 'invalid' && (
            <>
              <p className="eyebrow mb-4">Link not recognised</p>
              <h1 className="text-3xl">This unsubscribe link is not valid.</h1>
              <p className="mt-4 text-bone-muted">
                It may have been cut off when it was copied. Email <a href={`mailto:${CONTACT_EMAIL}?subject=Unsubscribe`} className="text-gold underline">{CONTACT_EMAIL}</a> with the word &ldquo;unsubscribe&rdquo; and we will remove you by hand.
              </p>
            </>
          )}
          {state === 'error' && (
            <>
              <p className="eyebrow mb-4">Something went wrong</p>
              <h1 className="text-3xl">We could not process this right now.</h1>
              <p className="mt-4 text-bone-muted">
                Please refresh the page, or email <a href={`mailto:${CONTACT_EMAIL}?subject=Unsubscribe`} className="text-gold underline">{CONTACT_EMAIL}</a> and we will remove you by hand.
              </p>
            </>
          )}
          <Link href="/" className="btn-outline mt-8">
            Back to VELOX
          </Link>
        </div>
      </div>
    </section>
  );
}
