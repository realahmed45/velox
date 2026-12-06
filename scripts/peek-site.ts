// npm run peek -- example.co.uk — shows what the research engine sees on one website (nothing is saved).
import { loadRootEnv } from '@velox/core/loadEnv';
loadRootEnv();

async function main() {
  const { captureSite, closeBrowser, planPages } = await import('@velox/core/research/website');
  const { normalizeDomain } = await import('@velox/core/domain');
  const site = process.argv[2];
  if (!site) throw new Error('Usage: npm run peek -- example.co.uk');
  const capture = await captureSite(site.startsWith('http') ? site : `https://${site}`);
  console.log(`engine: ${capture.engine}; open roles: ${capture.openRoles}; careers elsewhere: ${capture.externalCareers.join(', ') || 'no'}`);
  for (const p of capture.pages) {
    console.log(`\n${p.kind}: ${p.url} (status ${p.status})`);
    console.log(`  text ${p.text.length} chars, ${p.links.length} links, ${p.requests.length} third-party requests, ${p.iframes.length} frames, ${p.people.length} people, emails: ${p.emails.join(', ') || 'none'}`);
    console.log(`  starts: ${p.text.slice(0, 160).replace(/\s+/g, ' ')}`);
    if (p.people.length) console.log(`  people: ${p.people.slice(0, 5).map((x) => `${x.name} (${x.role})`).join('; ')}`);
  }
  if (capture.pages[0]) console.log('\nplanned pages:', planPages(capture.pages[0], normalizeDomain(site)).pages.map((p) => `${p.kind} ${p.url}`).join(' | ') || 'none');
  for (const e of capture.errors) console.log('note:', e);
  await closeBrowser();
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
