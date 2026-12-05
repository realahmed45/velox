import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MDXRemote } from 'next-mdx-remote/rsc';
import { formatDate, getPost, listPosts } from '@/components/site/blog';
import { SITE_URL } from '@/components/site/content';
import { JsonLd } from '@/components/site/JsonLd';
import { ScanForm } from '@/components/site/ScanForm';

export const dynamicParams = false;

export function generateStaticParams() {
  return listPosts().map((p) => ({ slug: p.slug }));
}

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return {};
  return {
    title: post.meta.title,
    description: post.meta.description,
    alternates: { canonical: `/blog/${post.meta.slug}` },
    openGraph: { type: 'article', title: post.meta.title, description: post.meta.description, publishedTime: post.meta.date },
  };
}

export default async function BlogPost({ params }: { params: Params }) {
  const post = getPost((await params).slug);
  if (!post) notFound();
  const { meta, content } = post;
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: meta.title,
          description: meta.description,
          datePublished: meta.date,
          mainEntityOfPage: `${SITE_URL}/blog/${meta.slug}`,
          author: { '@type': 'Organization', name: 'VELOX', url: SITE_URL },
          publisher: { '@type': 'Organization', name: 'VELOX', logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.png` } },
        }}
      />
      <article className="section">
        <div className="container-site">
          <Link href="/blog" className="text-sm font-bold uppercase tracking-wider text-gold hover:text-gold-light">← All guides</Link>
          <div className="prose-velox mt-8">
            <time dateTime={meta.date} className="text-xs font-bold uppercase tracking-wider text-bone-dim">{formatDate(meta.date)}</time>
            <h1 className="mt-3">{meta.title}</h1>
            <MDXRemote source={content} />
          </div>
        </div>
      </article>
      <section className="border-t border-gold bg-ink-800">
        <div className="container-site py-16">
          <h2 className="h2 max-w-2xl">See what AI says about your business.</h2>
          <div className="mt-8">
            <ScanForm layout="row" />
          </div>
        </div>
      </section>
    </>
  );
}
