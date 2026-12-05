import { FOUNDING_OFFER } from '@velox/core/config/pricing';
import Link from 'next/link';
import { Footer, WhatsAppButton } from '@/components/site/Footer';
import { Header } from '@/components/site/Header';

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-gold focus:px-4 focus:py-2 focus:text-ink">
        Skip to content
      </a>
      {FOUNDING_OFFER.enabled && (
        <div className="bg-gold px-4 py-2 text-center text-xs font-bold text-ink sm:text-sm">
          {FOUNDING_OFFER.text}{' '}
          <Link href="/pricing" className="underline underline-offset-2">
            See pricing
          </Link>
        </div>
      )}
      <Header />
      <main id="main">{children}</main>
      <Footer />
      <WhatsAppButton />
    </>
  );
}
