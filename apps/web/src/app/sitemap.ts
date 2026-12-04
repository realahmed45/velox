import { NICHE_PAGES } from '@velox/core/config';
import type { MetadataRoute } from 'next';
import { listPosts } from '@/components/site/blog';

const base = (process.env.APP_URL ?? 'https://velox.click').replace(/\/+$/, '');

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const page = (path: string, priority: number, changeFrequency: 'weekly' | 'monthly' | 'yearly' = 'monthly') => ({
    url: `${base}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  });
  return [
    page('', 1, 'weekly'),
    page('/scan', 0.9),
    page('/pricing', 0.9),
    page('/how-it-works', 0.8),
    ...Object.keys(NICHE_PAGES).map((slug) => page(`/for/${slug}`, 0.8)),
    page('/blog', 0.7, 'weekly'),
    ...listPosts().map((p) => ({
      url: `${base}/blog/${p.slug}`,
      lastModified: p.date ? new Date(`${p.date}T00:00:00Z`) : now,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
    page('/privacy', 0.2, 'yearly'),
    page('/terms', 0.2, 'yearly'),
  ];
}
