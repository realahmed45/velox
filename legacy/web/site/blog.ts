import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';

export interface PostMeta {
  slug: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
}

/** apps/web/content/blog, whether the process started in apps/web or the repo root. */
function blogDir(): string {
  const candidates = [path.join(process.cwd(), 'content', 'blog'), path.join(process.cwd(), 'apps', 'web', 'content', 'blog')];
  return candidates.find((d) => fs.existsSync(d)) ?? candidates[0];
}

function toMeta(slug: string, data: Record<string, unknown>): PostMeta {
  const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date ?? '');
  return { slug, title: String(data.title ?? slug), description: String(data.description ?? ''), date };
}

export function listPosts(): PostMeta[] {
  const dir = blogDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.mdx'))
    .map((f) => toMeta(f.replace(/\.mdx$/, ''), matter(fs.readFileSync(path.join(dir, f), 'utf8')).data))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function getPost(slug: string): { meta: PostMeta; content: string } | null {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const file = path.join(blogDir(), `${slug}.mdx`);
  if (!fs.existsSync(file)) return null;
  const { data, content } = matter(fs.readFileSync(file, 'utf8'));
  return { meta: toMeta(slug, data), content };
}

export const formatDate = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
