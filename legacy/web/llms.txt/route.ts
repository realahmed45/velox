import { NICHE_PAGES } from '@velox/core/config';
import { FOUNDING_OFFER, formatPrice, NO_CONTRACT_TEXT, PLAN_ORDER, PLANS } from '@velox/core/config/pricing';

export const dynamic = 'force-static';

const base = (process.env.APP_URL ?? 'https://velox.click').replace(/\/+$/, '');
const email = process.env.CONTACT_EMAIL ?? 'hello@velox.click';

export function GET() {
  const plans = PLAN_ORDER.map((id) => {
    const p = PLANS[id];
    return `- ${p.name} (${formatPrice(p)}): ${p.features.join('; ')}.`;
  }).join('\n');
  const niches = Object.entries(NICHE_PAGES)
    .map(([slug, n]) => `- [AI visibility for ${n.plural}](${base}/for/${slug})`)
    .join('\n');

  const text = `# VELOX

> VELOX is an AI visibility agency. We help local businesses get recommended by AI assistants such as ChatGPT, Gemini, Claude, Perplexity, Grok, Microsoft Copilot and Meta AI.

When someone asks an AI assistant a question like "best dentist in Manchester", the answer names a handful of businesses. VELOX measures whether a business is in those answers, fixes the signals AI tools rely on, and tracks the result every week.

## What we do

- Scan: we ask AI tools the questions customers ask and record which businesses are recommended. The visibility score (0-100) is the share of answers that mention the business.
- Fix: Google, Bing and Apple business profiles; website schema and FAQ structure; directory and citation building; review generation from real customers; AI-optimised content.
- Track: weekly re-scans, a client portal and monthly reports.

We track ChatGPT, Gemini, Claude, Perplexity and Grok automatically, and spot-check Copilot and Meta AI.

We do not guarantee a #1 position: AI answers change. We do not use fake reviews, fake listings or spam.

## Who it is for

Local businesses that customers choose by recommendation: dentists, clinics, law firms, real estate agents and similar services.

## Pricing

${plans}

${FOUNDING_OFFER.enabled ? `${FOUNDING_OFFER.text} ` : ''}${NO_CONTRACT_TEXT}

## Key pages

- [Home](${base}/)
- [Free AI visibility scan](${base}/scan)
- [How it works](${base}/how-it-works)
- [Pricing](${base}/pricing)
- [Blog](${base}/blog)
${niches}
- [Privacy policy](${base}/privacy)
- [Terms of service](${base}/terms)

## Contact

- Email: ${email}
- Website: ${base}
`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
