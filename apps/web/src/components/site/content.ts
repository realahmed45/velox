// Shared, static copy for the public site (pure data: safe in server and client components).
import { NO_CONTRACT_TEXT } from '@velox/core/config/pricing';

export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://velox.click').replace(/\/+$/, '');
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? 'hello@velox.click';
export const WHATSAPP_NUMBER = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? '').replace(/[^0-9]/g, '');
export const CAL_URL = process.env.NEXT_PUBLIC_CAL_BOOKING_URL ?? '';

export const AI_TOOLS = ['ChatGPT', 'Gemini', 'Claude', 'Perplexity', 'Grok', 'Copilot', 'Meta AI'];
export const TRACKING_NOTE = 'We track ChatGPT, Gemini, Claude, Perplexity and Grok automatically, and spot-check Copilot and Meta AI.';

export const NAV_LINKS = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/blog', label: 'Blog' },
];

export interface FaqItem {
  q: string;
  a: string;
}

export const HOME_FAQS: FaqItem[] = [
  {
    q: 'Can you guarantee #1?',
    a: 'No one honestly can. AI answers change. We guarantee transparent work and weekly measurement, and most businesses see their score rise within 60 days.',
  },
  {
    q: 'How is this different from SEO?',
    a: 'SEO is about ranking a page in a list of links. AI visibility is about being one of the few businesses an assistant names when someone asks who to choose. The two overlap, because AI tools read the web, but assistants lean on different signals: complete and consistent business profiles, reviews, mentions on trusted lists and directories, and website content that answers questions clearly. We work on those signals and measure the result in the AI answers themselves.',
  },
  {
    q: 'Which businesses is this for?',
    a: 'Local businesses that customers choose by asking for a recommendation: dentists, clinics, law firms, real estate agents and similar services. If people ask "who is the best … in my city?", this is for you.',
  },
  {
    q: 'Do I need to change my website?',
    a: 'Usually only a little. Most of the website work is structural: schema markup, a clear FAQ section, an about page with real credentials, and service pages that put key information in text rather than images. We tell you exactly what to change, and nothing is published without your approval.',
  },
  {
    q: 'How do I cancel?',
    a: `${NO_CONTRACT_TEXT} Use the "Manage billing" link in your client portal, or email us and we will cancel it for you. You keep access until the end of the period you have paid for.`,
  },
];

export const PRICING_FAQS: FaqItem[] = [
  {
    q: 'What does the free scan include?',
    a: 'We ask several AI tools the questions your customers ask, then show your visibility score and the top competitors AI recommends instead of you. Enter your email on the result page and we send the full report.',
  },
  {
    q: 'What do I get with the audit?',
    a: 'A much deeper version of the scan: 30 buyer questions across every AI tool we track, a competitor breakdown, a prioritised fix list as a PDF, and a 15-minute walkthrough video recorded for your business. It is a one-time payment, with no subscription.',
  },
  {
    q: 'Is there a contract or setup fee?',
    a: `No setup fee. ${NO_CONTRACT_TEXT}`,
  },
  {
    q: 'How long until I see a change?',
    a: 'AI tools update at different speeds, so it varies. We re-scan every week so you can see the trend for yourself, and most businesses see their score rise within 60 days. We do not promise a specific position.',
  },
  {
    q: 'How do payments work?',
    a: 'Payments are handled by Creem, our payment provider and merchant of record. You pay by card on their secure checkout page, and you can manage or cancel your subscription from your client portal.',
  },
  HOME_FAQS[0],
  HOME_FAQS[4],
];
