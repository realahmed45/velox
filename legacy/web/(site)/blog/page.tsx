import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, listPosts } from '@/components/site/blog';

export const metadata: Metadata = {
  title: 'Blog',
  description: 'Plain-language guides on how AI assistants choose which local businesses to recommend, and what you can do about it.',
  alternates: { canonical: '/blog' },
};

export default function BlogIndex() {
  const posts = listPosts();
  return (
    <section className="section">
      <div className="container-site">
        <p className="eyebrow mb-4">Blog</p>
        <h1 className="h1 max-w-3xl">How AI recommends local businesses.</h1>
        <p className="lead mt-5 max-w-2xl">Plain-language guides. No hype.</p>
        <div className="mt-12 grid gap-5 md:grid-cols-2">
          {posts.map((p) => (
            <article key={p.slug} className="card flex flex-col">
              <time dateTime={p.date} className="text-xs font-bold uppercase tracking-wider text-bone-dim">{formatDate(p.date)}</time>
              <h2 className="mt-3 text-2xl">
                <Link href={`/blog/${p.slug}`} className="hover:text-gold">{p.title}</Link>
              </h2>
              <p className="mt-3 flex-1 text-sm leading-relaxed text-bone-muted">{p.description}</p>
              <Link href={`/blog/${p.slug}`} className="mt-5 text-sm font-bold uppercase tracking-wider text-gold hover:text-gold-light">
                Read the guide
              </Link>
            </article>
          ))}
          {posts.length === 0 && <p className="text-bone-muted">New guides are on the way.</p>}
        </div>
      </div>
    </section>
  );
}
