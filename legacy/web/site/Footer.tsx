import Link from 'next/link';
import { NICHE_PAGES } from '@velox/core/config';
import { CONTACT_EMAIL, TRACKING_NOTE, WHATSAPP_NUMBER } from './content';
import { Wordmark } from './Header';

export function Footer() {
  return (
    <footer className="border-t border-ink-600 bg-ink-800">
      <div className="container-site grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Wordmark />
          <p className="mt-4 text-sm leading-relaxed text-bone-muted">AI visibility for local businesses. We help you get recommended when customers ask AI who to choose.</p>
        </div>
        <div>
          <h2 className="eyebrow mb-4">Service</h2>
          <ul className="space-y-2 text-sm text-bone-muted">
            <li><Link href="/scan" className="hover:text-gold">Free AI scan</Link></li>
            <li><Link href="/how-it-works" className="hover:text-gold">How it works</Link></li>
            <li><Link href="/pricing" className="hover:text-gold">Pricing</Link></li>
            <li><Link href="/blog" className="hover:text-gold">Blog</Link></li>
            <li><Link href="/portal" className="hover:text-gold">Client login</Link></li>
          </ul>
        </div>
        <div>
          <h2 className="eyebrow mb-4">Who we help</h2>
          <ul className="space-y-2 text-sm text-bone-muted">
            {Object.entries(NICHE_PAGES).map(([slug, n]) => (
              <li key={slug}><Link href={`/for/${slug}`} className="hover:text-gold">{n.title}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="eyebrow mb-4">Contact</h2>
          <ul className="space-y-2 text-sm text-bone-muted">
            <li><a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-gold">{CONTACT_EMAIL}</a></li>
            {WHATSAPP_NUMBER && (
              <li>
                <a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm mt-2">
                  Chat on WhatsApp
                </a>
              </li>
            )}
          </ul>
        </div>
      </div>
      <div className="border-t border-ink-600">
        <div className="container-site flex flex-col gap-3 py-6 text-xs text-bone-dim sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} VELOX. {TRACKING_NOTE}</p>
          <p className="flex shrink-0 gap-5">
            <Link href="/privacy" className="hover:text-gold">Privacy</Link>
            <Link href="/terms" className="hover:text-gold">Terms</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}

export function WhatsAppButton() {
  if (!WHATSAPP_NUMBER) return null;
  return (
    <a
      href={`https://wa.me/${WHATSAPP_NUMBER}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-black/40 transition-transform hover:scale-105"
    >
      <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 3a9 9 0 0 0-7.800 13.500L3 21l4.600-1.200A9 9 0 1 0 12 3Zm-3.500 8.250a1.250 1.250 0 1 1 0 2.500 1.250 1.250 0 0 1 0-2.500Zm3.500 0a1.250 1.250 0 1 1 0 2.500 1.250 1.250 0 0 1 0-2.500Zm3.500 0a1.250 1.250 0 1 1 0 2.500 1.250 1.250 0 0 1 0-2.500Z" fillRule="evenodd" />
      </svg>
    </a>
  );
}
