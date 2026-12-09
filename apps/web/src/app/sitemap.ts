import type { MetadataRoute } from 'next';
import { publicQueries } from '@velox/core/leads';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const fixed = ['', '/vs/outscraper', '/vs/apify', '/terms', '/privacy', '/remove-my-business', '/bot'].map((p) => ({ url: `${base}${p}` }));
  const leads = (await publicQueries().catch(() => [])).map((q) => ({ url: `${base}/leads/${q.slug}`, lastModified: q.fetchedAt }));
  return [...fixed, ...leads];
}
