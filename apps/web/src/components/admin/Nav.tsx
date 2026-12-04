'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

const ITEMS = [
  { href: '/admin', label: 'Today' },
  { href: '/admin/inbox', label: 'Inbox' },
  { href: '/admin/prospects', label: 'Prospects' },
  { href: '/admin/campaigns', label: 'Campaigns' },
  { href: '/admin/leads', label: 'Leads' },
  { href: '/admin/clients', label: 'Clients' },
  { href: '/admin/scans', label: 'Scans' },
  { href: '/admin/accounts', label: 'Email accounts' },
  { href: '/admin/reports', label: 'Reports' },
  { href: '/admin/settings', label: 'Settings' },
  { href: '/admin/setup', label: 'Setup check' },
];

export function AdminNav({ email, unhandled }: { email: string; unhandled: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === '/admin' ? pathname === '/admin' : pathname.startsWith(href));

  return (
    <aside className="border-b border-ink-600 bg-ink-800 lg:sticky lg:top-0 lg:h-screen lg:w-56 lg:shrink-0 lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between px-5 py-4">
        <Link href="/admin" className="text-lg font-extrabold tracking-[0.3em] text-gold">
          VELOX
        </Link>
        <button type="button" className="btn-outline btn-sm lg:hidden" onClick={() => setOpen(!open)} aria-expanded={open}>
          Menu
        </button>
      </div>
      <nav className={`${open ? 'block' : 'hidden'} pb-4 lg:block`}>
        {ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setOpen(false)}
            className={`flex items-center justify-between border-l-2 px-5 py-2.5 text-sm font-semibold transition-colors ${
              isActive(item.href) ? 'border-gold bg-ink-700 text-gold' : 'border-transparent text-bone-muted hover:text-bone'
            }`}
          >
            {item.label}
            {item.href === '/admin/inbox' && unhandled > 0 && <span className="badge-gold">{unhandled}</span>}
          </Link>
        ))}
        <div className="mt-4 border-t border-ink-600 px-5 pt-4">
          <p className="truncate text-xs text-bone-dim">{email}</p>
          <button
            type="button"
            className="mt-2 text-xs font-bold uppercase tracking-wider text-bone-muted hover:text-gold"
            onClick={async () => {
              await api('/api/admin/logout', { method: 'POST', body: {} }).catch(() => {});
              router.push('/admin/login');
            }}
          >
            Log out
          </button>
        </div>
      </nav>
    </aside>
  );
}
