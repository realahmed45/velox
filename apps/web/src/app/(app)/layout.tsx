import Link from 'next/link';
import { isAdminEmail } from '@velox/core/env';
import { effectivePlan } from '@velox/core/usage';
import { Badge } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { signOut } from '@/lib/auth';
import { requireUser } from '@/lib/user';

async function logout() {
  'use server';
  await signOut({ redirectTo: '/' });
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const plan = effectivePlan(user);
  return (
    <>
      <header className="border-b">
        <div className="container flex h-14 items-center gap-6">
          <Link href="/search" className="text-sm font-bold tracking-[0.25em] text-primary">
            VELOX
          </Link>
          <nav className="flex flex-1 items-center gap-5 text-sm">
            <Link href="/search" className="hover:text-primary">
              Search
            </Link>
            <Link href="/billing" className="hover:text-primary">
              Billing
            </Link>
            {isAdminEmail(user.email) && (
              <Link href="/admin" className="hover:text-primary">
                Admin
              </Link>
            )}
          </nav>
          <Badge variant={plan.id === 'free' ? 'secondary' : 'default'}>{plan.name}</Badge>
          <span className="hidden text-sm text-muted-foreground sm:inline">{user.email}</span>
          <form action={logout}>
            <Button type="submit" variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main className="container py-8">{children}</main>
    </>
  );
}
