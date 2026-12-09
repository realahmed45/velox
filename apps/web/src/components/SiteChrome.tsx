import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';

/** Header and footer of the public pages. */
export function SiteHeader() {
  return (
    <header className="border-b">
      <div className="container flex h-14 items-center justify-between">
        <Link href="/" className="text-sm font-bold tracking-[0.25em] text-primary">
          VELOX
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/#pricing" className="hidden hover:text-primary sm:inline">
            Pricing
          </Link>
          <Link href="/login" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            Sign in
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="container flex flex-wrap items-center justify-between gap-3 py-8 text-xs text-muted-foreground">
        <span>VELOX · velox.click</span>
        <nav className="flex flex-wrap gap-4">
          <Link href="/vs/outscraper" className="hover:text-primary">
            VELOX vs Outscraper
          </Link>
          <Link href="/vs/apify" className="hover:text-primary">
            VELOX vs Apify
          </Link>
          <Link href="/remove-my-business" className="hover:text-primary">
            Remove my business
          </Link>
          <Link href="/bot" className="hover:text-primary">
            Our crawler
          </Link>
          <Link href="/terms" className="hover:text-primary">
            Terms
          </Link>
          <Link href="/privacy" className="hover:text-primary">
            Privacy
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export function Prose({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="container max-w-3xl space-y-4 py-12 text-[15px] leading-relaxed [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_a]:text-primary [&_a]:underline">
        <h1 className="text-3xl font-bold">{title}</h1>
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
