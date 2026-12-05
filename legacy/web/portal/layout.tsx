import type { Metadata } from 'next';
import Link from 'next/link';
import LogoutButton from '@/components/portal/LogoutButton';
import { getPortalSession } from '@/lib/auth';

export const metadata: Metadata = {
  title: { default: 'Client portal', template: '%s | VELOX portal' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await getPortalSession();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-ink-600 bg-ink-800">
        <div className="container-site flex h-16 items-center justify-between gap-4">
          <Link href={session ? '/portal' : '/'} className="flex items-baseline gap-3">
            <span className="text-xl font-extrabold tracking-[0.3em] text-gold">VELOX</span>
            <span className="hidden text-xs font-bold uppercase tracking-wider text-bone-dim sm:inline">Client portal</span>
          </Link>
          {session ? (
            <div className="flex min-w-0 items-center gap-4">
              <span className="hidden truncate text-xs text-bone-dim sm:inline">{session.email}</span>
              <LogoutButton />
            </div>
          ) : null}
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-ink-600 py-6">
        <div className="container-site flex flex-col gap-2 text-xs text-bone-dim sm:flex-row sm:justify-between">
          <span>VELOX · AI visibility for local businesses</span>
          <span>
            <Link href="/privacy" className="hover:text-gold">Privacy</Link> · <Link href="/terms" className="hover:text-gold">Terms</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
