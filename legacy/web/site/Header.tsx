import Link from 'next/link';
import { NAV_LINKS } from './content';

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <Link href="/" className={`text-xl font-extrabold tracking-[0.35em] text-gold ${className}`} aria-label="VELOX home">
      VELOX
    </Link>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-ink-600 bg-ink/95 backdrop-blur">
      <div className="container-site flex h-16 items-center justify-between gap-4">
        <Wordmark />
        <nav aria-label="Main" className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="text-sm font-semibold text-bone-muted transition-colors hover:text-gold">
              {l.label}
            </Link>
          ))}
          <Link href="/portal" className="text-sm font-semibold text-bone-muted transition-colors hover:text-gold">
            Client login
          </Link>
          <Link href="/scan" className="btn-gold btn-sm">
            Free AI scan
          </Link>
        </nav>

        {/* Mobile menu: no JavaScript needed */}
        <details className="group relative md:hidden">
          <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center border border-ink-500 text-bone [&::-webkit-details-marker]:hidden" aria-label="Open menu">
            <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
              <path d="M0 1h18M0 7h18M0 13h18" stroke="currentColor" strokeWidth="2" />
            </svg>
          </summary>
          <nav aria-label="Mobile" className="absolute right-0 top-12 w-60 border border-ink-500 bg-ink-800 p-2">
            {[...NAV_LINKS, { href: '/portal', label: 'Client login' }].map((l) => (
              <Link key={l.href} href={l.href} className="block px-4 py-3 text-sm font-semibold text-bone hover:bg-ink-700 hover:text-gold">
                {l.label}
              </Link>
            ))}
            <Link href="/scan" className="btn-gold mt-2 w-full">
              Free AI scan
            </Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
