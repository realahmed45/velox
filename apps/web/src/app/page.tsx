import Link from 'next/link';
import { PlanTable } from '@/components/PlanTable';
import { buttonVariants } from '@/components/ui/button';

// Simple public page for now. The full landing page (search box in the hero, FAQ, checkout) is Phase 6.
export default function Home() {
  return (
    <>
      <header className="border-b">
        <div className="container flex h-14 items-center justify-between">
          <span className="text-sm font-bold tracking-[0.25em] text-primary">VELOX</span>
          <Link href="/login" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Sign in
          </Link>
        </div>
      </header>
      <main>
        <section className="container max-w-3xl py-20 text-center">
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Find local business leads in seconds</h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground">
            Type a niche and a city. Get a table of local businesses with contact details and the flags that matter for
            sales: no website, runs ads, slow site, no WhatsApp button, low rating.
          </p>
          <Link href="/login" className={buttonVariants({ size: 'lg' }) + ' mt-8'}>
            Start free
          </Link>
          <p className="mt-3 text-sm text-muted-foreground">Flat monthly price. No per-lead credits.</p>
        </section>
        <section className="container pb-20">
          <PlanTable />
        </section>
      </main>
    </>
  );
}
