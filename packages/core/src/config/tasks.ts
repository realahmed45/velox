import type { PaidPlanId } from './pricing';

export type TaskCategory = 'foundation' | 'website' | 'citations' | 'reviews' | 'content';

export interface TaskTemplate {
  key: string;
  title: string;
  description: string;
  category: TaskCategory;
  dueOffsetDays: number;
  howTo: string;
  plans: PaidPlanId[];
  recurring?: boolean;
}

export const DELIVERY_RULES =
  'HARD RULES: no fake reviews, no reviews written for customers, no spam posts on Reddit or forums, no fake listings. Only real, accurate information the client has confirmed.';

const SUBS: PaidPlanId[] = ['starter', 'growth'];
const ALL: PaidPlanId[] = ['audit', 'starter', 'growth'];

export const TASK_TEMPLATES: TaskTemplate[] = [
  {
    key: 'baseline-audit',
    title: 'Baseline audit scan + Copilot / Meta AI spot-check',
    description: 'Run the 30-question × 5-engine baseline scan and add manual Copilot and Meta AI spot-checks.',
    category: 'foundation',
    dueOffsetDays: 2,
    howTo:
      'Admin → Scans → run an "audit" scan for this client (it starts automatically once onboarding is submitted). Then ask the top 3 questions in Microsoft Copilot and Meta AI, and paste each answer into the scan with "Manual check".',
    plans: ALL,
  },
  {
    key: 'audit-fix-list',
    title: 'Written prioritised fix list (PDF)',
    description: 'Review the audit scan and send the prioritised fix list PDF to the client.',
    category: 'foundation',
    dueOffsetDays: 3,
    howTo: 'Admin → Clients → this client → Reports → "Generate audit report". Read it before it goes out and add client-specific notes if needed.',
    plans: ['audit'],
  },
  {
    key: 'audit-walkthrough',
    title: 'Recorded 15-minute walkthrough video',
    description: 'Record a walkthrough of the audit results and paste the video link on the client page.',
    category: 'foundation',
    dueOffsetDays: 4,
    howTo: 'Record with Loom (or similar): score, which AI tools mention them, who is recommended instead, the top 5 fixes. Save the link in the client record so it shows in their portal.',
    plans: ['audit'],
  },
  {
    key: 'google-business-profile',
    title: 'Google Business Profile: complete every field',
    description: 'Categories, services, hours, description, photos, Q&A, attributes. Everything filled in and accurate.',
    category: 'foundation',
    dueOffsetDays: 7,
    howTo: 'Needs manager access (client adds the admin email as a manager). Pick the most specific primary category, add all services with descriptions, upload 10+ real photos, seed the Q&A with the client\'s real FAQs.',
    plans: SUBS,
  },
  {
    key: 'bing-places',
    title: 'Bing Places for Business: claim + complete',
    description: 'Copilot and ChatGPT search draw on Bing, so this listing matters for AI answers.',
    category: 'foundation',
    dueOffsetDays: 10,
    howTo: 'bingplaces.com → import from Google Business Profile where possible, then verify. Check categories, hours, photos and website URL match Google exactly.',
    plans: SUBS,
  },
  {
    key: 'apple-business-connect',
    title: 'Apple Business Connect: claim + complete',
    description: 'Claim the Apple Maps place card and complete it.',
    category: 'foundation',
    dueOffsetDays: 12,
    howTo: 'businessconnect.apple.com → claim the location, verify, then complete hours, categories, photos and the action links.',
    plans: SUBS,
  },
  {
    key: 'nap-consistency',
    title: 'Name / address / phone consistency across the top 15 directories',
    description: 'Same name, address and phone on the 15 most important directories for this niche and country.',
    category: 'citations',
    dueOffsetDays: 21,
    howTo: 'List the top 15 directories for the niche + country (general: Yelp, Facebook, Yell/YP, Foursquare; plus niche ones). Fix or create each listing with the exact same NAP as Google. Record every URL in the task notes.',
    plans: SUBS,
  },
  {
    key: 'website-schema',
    title: 'Website schema markup',
    description: 'LocalBusiness (niche subtype), Service, FAQPage, and Review / AggregateRating where valid.',
    category: 'website',
    dueOffsetDays: 21,
    howTo: 'Add JSON-LD: LocalBusiness subtype (e.g. Dentist, LegalService), Service per core service, FAQPage for the FAQ section. Only add AggregateRating for first-party reviews shown on the page. Validate with the Rich Results Test and Schema.org validator.',
    plans: SUBS,
  },
  {
    key: 'faq-section',
    title: 'FAQ section answering the top 10 customer questions',
    description: 'Plain-language answers to the questions customers really ask (from onboarding).',
    category: 'website',
    dueOffsetDays: 24,
    howTo: 'Use the client\'s 5–10 onboarding questions plus the scan questions. One clear paragraph per answer, with prices / times / locations where the client confirms them. Get client approval before publishing.',
    plans: SUBS,
  },
  {
    key: 'about-expertise-page',
    title: 'About / expertise page',
    description: 'Credentials, team, years in business, locations: the trust signals AI looks for.',
    category: 'website',
    dueOffsetDays: 28,
    howTo: 'Write or improve the About page: named people with qualifications and registration numbers, years in business, memberships, awards, every location with address. Facts only, confirmed by the client.',
    plans: SUBS,
  },
  {
    key: 'llms-txt',
    title: 'llms.txt + clean, crawlable service pages',
    description: 'Add llms.txt and make sure no important information lives only in images.',
    category: 'website',
    dueOffsetDays: 28,
    howTo: 'Publish /llms.txt summarising the business, services, locations and key pages. Check each service page has real text (not text-in-images), a clear H1, and is not blocked by robots.txt.',
    plans: SUBS,
  },
  {
    key: 'review-automation',
    title: 'Review request automation',
    description: 'After-visit email / WhatsApp message asking real customers for a review.',
    category: 'reviews',
    dueOffsetDays: 30,
    howTo: 'Set up a short after-visit message with the direct Google review link. Sent only to real customers after a real visit. Never offer incentives and never write reviews for anyone.',
    plans: SUBS,
  },
  {
    key: 'monthly-report',
    title: 'Monthly report',
    description: 'Review and send the monthly visibility report.',
    category: 'foundation',
    dueOffsetDays: 30,
    howTo: 'The report is generated automatically on the monthly anniversary. Check the numbers and task proof links, then confirm it was emailed.',
    plans: SUBS,
    recurring: true,
  },
  {
    key: 'content-pages',
    title: '2 AI-optimised content pages this month',
    description: 'e.g. "How much does teeth whitening cost in {city}?" — pages that answer real buyer questions.',
    category: 'content',
    dueOffsetDays: 30,
    howTo: 'Pick 2 questions from the scan where competitors are cited. Write a clear, factual page for each (direct answer first, then detail, prices, FAQ schema). Client approves facts before publishing.',
    plans: ['growth'],
    recurring: true,
  },
  {
    key: 'niche-listings',
    title: 'Get listed on 3–5 niche "best of" lists, local guides and directories',
    description: 'Real citations on the pages AI tools already cite for this niche and city.',
    category: 'citations',
    dueOffsetDays: 30,
    howTo: 'Open the latest scan → citations. Find the list / guide / directory pages AI cited, and apply or pitch for inclusion with accurate details. Genuine listings only; record each URL as proof.',
    plans: ['growth'],
    recurring: true,
  },
  {
    key: 'review-monitoring',
    title: 'Monitor and respond to new reviews',
    description: 'Reply to new reviews professionally, in the client\'s voice.',
    category: 'reviews',
    dueOffsetDays: 30,
    howTo: 'Check Google, Bing and niche platforms weekly. Draft replies for client approval where sensitive. Never post or solicit fake reviews.',
    plans: ['growth'],
    recurring: true,
  },
];

export const templatesForPlan = (plan: PaidPlanId) => TASK_TEMPLATES.filter((t) => t.plans.includes(plan));
