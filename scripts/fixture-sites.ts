// A tiny local web server with made-up business websites, for tests (used with PLACES_MOCK=1).
// Run on its own: npx tsx scripts/fixture-sites.ts 4100
import http from 'node:http';

const page = (body: string, head = '') => `<!doctype html><html><head><title>Sample</title>${head}</head><body>${body}</body></html>`;
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1">';

/** What the sample site number n contains. The tests rely on these shapes. */
export function sampleSite(n: number, path: string): { status: number; html: string } {
  if (path.endsWith('/contact')) return { status: 200, html: page(`<p>Write to us: <a href="mailto:contact${n}@sample-site.test">email</a></p>`, VIEWPORT) };
  switch (n % 7) {
    case 0: // everything
      return {
        status: 200,
        html: page(
          `<a href="mailto:owner${n}@sample-site.test">Email</a> <a href="https://wa.me/9715000000${String(n).padStart(2, '0')}">WhatsApp</a>
           <a href="https://www.facebook.com/sample${n}">Facebook</a> <a href="https://www.instagram.com/sample${n}">Instagram</a>`,
          `${VIEWPORT}<link href="/wp-content/themes/a.css" rel="stylesheet"><script>fbq('init','1')</script>`,
        ),
      };
    case 1: // email written out to avoid robots, not mobile friendly
      return { status: 200, html: page(`<p>info [at] sample${n} [dot] test</p>`) };
    case 2: // email only on the contact page
      return { status: 200, html: page(`<a href="/site/${n}/contact">Contact us</a>`, VIEWPORT) };
    case 3: // broken site
      return { status: 500, html: 'error' };
    default: // a site with nothing useful
      return { status: 200, html: page('<p>Welcome</p>', VIEWPORT) };
  }
}

export function startFixtureSites(port = 0): Promise<{ base: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('User-agent: *\nDisallow: /private\n');
    }
    const match = url.pathname.match(/^\/site\/(\d+)/);
    if (!match) {
      res.writeHead(404);
      return res.end('not found');
    }
    const { status, html } = sampleSite(Number(match[1]), url.pathname);
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address() as { port: number };
      resolve({ base: `http://127.0.0.1:${address.port}`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

if (process.argv[1]?.endsWith('fixture-sites.ts')) {
  startFixtureSites(Number(process.argv[2] ?? 4100)).then(({ base }) => console.log(`Sample sites on ${base}`));
}
