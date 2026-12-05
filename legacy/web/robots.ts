import type { MetadataRoute } from 'next';

const base = (process.env.APP_URL ?? 'https://velox.click').replace(/\/+$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/portal', '/api', '/unsubscribe', '/scan/', '/report/'] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
