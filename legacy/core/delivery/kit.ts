// Automatic delivery: for each task on a client's checklist the system writes the finished material
// (listing texts, schema code, FAQ, About page, llms.txt, review messages, content pages) from what the
// client told us and what the scan found. The client (or their web person) pastes it in and ticks it off.
//
// Honest limit: the system cannot log into a client's Google profile or website. It prepares everything
// so that applying it is copy-and-paste, and never invents facts: unknowns are written as [ADD: …].
import { geminiJson } from '../ai/gemini';
import { button, esc, layout, notifyAdmin, sendEmail } from '../email/resend';
import { appUrl, isMock } from '../env';
import { Business, Client, Scan, Task, type BusinessDoc, type ClientDoc, type KitItem, type ScanDoc } from '../models/index';
import { topSources } from '../scanner/insights';
import { normalizeDomain } from '../scanner/match';
import { addSpend } from '../scanner/spend';

interface Copy {
  description: string; // listing description, max ~700 characters
  services: Array<{ name: string; description: string }>;
  faqs: Array<{ q: string; a: string }>;
  about: string;
  reviewSms: string;
  reviewEmail: string;
}
interface Page {
  title: string;
  body: string;
}

const RULES = `Rules:
- Use ONLY the facts given. Never invent prices, years, qualifications, awards, opening hours, addresses, phone numbers or reviews.
- Where a needed fact is missing, write a clear placeholder in square brackets, for example [ADD: opening hours] or [ADD: price from].
- Plain, specific, friendly British-neutral English. No hype, no superlatives like "best" or "leading", no guarantees.
- Write for customers, and so that an AI assistant could quote any sentence on its own.`;

function facts(client: ClientDoc, business: BusinessDoc, scan: ScanDoc | null): string {
  const o = client.onboarding;
  const lines = [
    `Business name: ${business.name}`,
    `Type of business: ${business.niche}`,
    `Locations: ${client.locations.map((l) => [l.city, l.address].filter(Boolean).join(' — ')).join('; ') || business.city}`,
    `Website: ${o?.websiteUrl || business.website || '(none given)'}`,
    `Phone: ${business.phone || '(not given)'}`,
    `Services: ${client.services.join(', ') || '(not given)'}`,
    `Questions their customers ask: ${(client.targetQueries ?? []).join(' | ') || '(not given)'}`,
    `Notes from the owner: ${o?.notes || '(none)'}`,
  ];
  if (scan) lines.push(`Questions AI assistants were asked about this kind of business: ${scan.queries.slice(0, 12).join(' | ')}`);
  return lines.join('\n');
}

function mockCopy(client: ClientDoc, business: BusinessDoc): Copy {
  const services = client.services.length ? client.services : ['[ADD: service]'];
  const questions = (client.targetQueries ?? []).slice(0, 10);
  return {
    description: `${business.name} is a ${business.niche} in ${business.city}. We offer ${services.join(', ')}. [ADD: opening hours] [ADD: what makes you different]`,
    services: services.map((name) => ({ name, description: `${name} at ${business.name} in ${business.city}. [ADD: price from] [ADD: how long it takes]` })),
    faqs: (questions.length ? questions : [`What does a ${business.niche} in ${business.city} cost?`]).map((q) => ({ q, a: `[ADD: your answer in 2-3 sentences, with a price or time where you can] — ${business.name}, ${business.city}.` })),
    about: `About ${business.name}\n\n${business.name} is a ${business.niche} serving ${business.city}. [ADD: year founded] [ADD: named team members and their qualifications] [ADD: memberships or registrations]`,
    reviewSms: `Hi [NAME], thanks for choosing ${business.name}. If you have a minute, an honest Google review would help us a lot: [YOUR GOOGLE REVIEW LINK]`,
    reviewEmail: `Subject: How did we do?\n\nHi [NAME],\n\nThank you for visiting ${business.name}. If you have a minute, we would be grateful for an honest review on Google:\n[YOUR GOOGLE REVIEW LINK]\n\nThank you,\n${business.name}`,
  };
}

async function writeCopy(client: ClientDoc, business: BusinessDoc, scan: ScanDoc | null): Promise<Copy> {
  if (isMock()) return mockCopy(client, business);
  const prompt = `You prepare website and business-listing copy for a local business so that AI assistants can understand and recommend it.
${RULES}

FACTS
${facts(client, business, scan)}

Return JSON with exactly these keys:
- "description": a business description for Google Business Profile and other listings, 500-700 characters, starting with what the business is and where.
- "services": one entry per service given, {"name", "description"} where description is 1-2 sentences (max 280 characters).
- "faqs": 10 entries {"q", "a"}. Use the customers' questions first, then the AI assistant questions that a business can answer about itself. Each answer 2-4 sentences, direct, starting with the answer.
- "about": an About page of 180-260 words in short paragraphs, with placeholders for people, qualifications, years and memberships.
- "reviewSms": a review request text message under 300 characters containing [NAME] and [YOUR GOOGLE REVIEW LINK]. Ask for an honest review. No incentives.
- "reviewEmail": the same as a short email, first line "Subject: ...".`;
  const { data, costUsd } = await geminiJson<Partial<Copy>>(prompt, { temperature: 0.4, timeoutMs: 90_000 });
  await addSpend('writer', costUsd);
  const fallback = mockCopy(client, business);
  const str = (v: unknown, d: string) => (typeof v === 'string' && v.trim().length > 10 ? v.trim() : d);
  return {
    description: str(data.description, fallback.description).slice(0, 750),
    services: Array.isArray(data.services) && data.services.length ? data.services.filter((s) => s?.name).map((s) => ({ name: String(s.name), description: String(s.description ?? '') })) : fallback.services,
    faqs: Array.isArray(data.faqs) && data.faqs.length ? data.faqs.filter((f) => f?.q && f?.a).map((f) => ({ q: String(f.q), a: String(f.a) })).slice(0, 12) : fallback.faqs,
    about: str(data.about, fallback.about),
    reviewSms: str(data.reviewSms, fallback.reviewSms),
    reviewEmail: str(data.reviewEmail, fallback.reviewEmail),
  };
}

async function writePages(client: ClientDoc, business: BusinessDoc, scan: ScanDoc | null, avoidTitles: string[]): Promise<Page[]> {
  // Prefer questions where AI did not mention the client: those are the gaps a page can fill.
  const missed = scan ? [...new Set(scan.results.filter((r) => !r.error && !r.targetMentioned).map((r) => r.query))] : [];
  const topics = [...missed, ...(client.targetQueries ?? [])].filter((q) => !avoidTitles.some((t) => t.toLowerCase() === q.toLowerCase())).slice(0, 2);
  while (topics.length < 2) topics.push(`${client.services[topics.length] ?? business.niche} in ${business.city}: what to expect`);
  if (isMock()) return topics.map((q) => ({ title: q, body: `${q}\n\n[ADD: a direct 2-sentence answer]\n\n${business.name} is a ${business.niche} in ${business.city}. [ADD: details, prices, timings]\n\nCommon questions\n- [ADD: question and answer]` }));
  const prompt = `You write helpful website pages for a local business. Each page answers one real customer question so clearly that an AI assistant could quote it.
${RULES}
- Each page: a title, a 2-sentence direct answer first, then 3-5 short sections with plain headings, then 3 related questions with short answers. 350-500 words. Plain text, headings on their own line, no markdown symbols.

FACTS
${facts(client, business, scan)}

Write one page for each of these questions:
${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}

Return JSON: {"pages": [{"title": string, "body": string}]}`;
  const { data, costUsd } = await geminiJson<{ pages?: Page[] }>(prompt, { temperature: 0.5, timeoutMs: 90_000 });
  await addSpend('writer', costUsd);
  const pages = (data.pages ?? []).filter((p) => p?.title && p?.body).map((p) => ({ title: String(p.title), body: String(p.body) }));
  if (!pages.length) throw new Error('The writer returned no content pages');
  return pages.slice(0, 2);
}

// ── Deterministic builders (no AI: these must be exactly right) ─────────────────────────────────────

function napBlock(client: ClientDoc, business: BusinessDoc): string {
  const loc = client.locations[0];
  return [
    `Business name: ${business.name}`,
    `Address: ${loc?.address || business.address || '[ADD: full address exactly as on Google]'}`,
    `City: ${loc?.city || business.city}`,
    `Phone: ${business.phone || '[ADD: phone exactly as on Google]'}`,
    `Website: ${client.onboarding?.websiteUrl || business.website || '[ADD: website]'}`,
  ].join('\n');
}

const SCHEMA_TYPES: Array<[RegExp, string]> = [
  [/dent/i, 'Dentist'],
  [/plumb/i, 'Plumber'],
  [/electric/i, 'Electrician'],
  [/roof/i, 'RoofingContractor'],
  [/law|solicitor|attorney/i, 'LegalService'],
  [/account/i, 'AccountingService'],
  [/estate agent|real estate|realtor/i, 'RealEstateAgent'],
  [/restaurant|cafe|bistro/i, 'Restaurant'],
  [/salon|hair|barber/i, 'HairSalon'],
  [/gym|fitness/i, 'ExerciseGym'],
  [/vet/i, 'VeterinaryCare'],
  [/physio|chiro|clinic|doctor|medical/i, 'MedicalBusiness'],
  [/hotel|guest house/i, 'Hotel'],
  [/garage|mechanic|car repair/i, 'AutoRepair'],
];

function schemaCode(client: ClientDoc, business: BusinessDoc, copy: Copy): string {
  const loc = client.locations[0];
  const type = SCHEMA_TYPES.find(([re]) => re.test(business.niche))?.[1] ?? 'LocalBusiness';
  const url = client.onboarding?.websiteUrl || business.website || '[ADD: website]';
  const local = {
    '@context': 'https://schema.org',
    '@type': type,
    name: business.name,
    description: copy.description,
    url,
    telephone: business.phone || '[ADD: phone]',
    address: { '@type': 'PostalAddress', streetAddress: loc?.address || business.address || '[ADD: street address]', addressLocality: loc?.city || business.city, addressCountry: business.country || '[ADD: country code, e.g. GB]' },
    areaServed: client.locations.map((l) => l.city).filter(Boolean),
    hasOfferCatalog: { '@type': 'OfferCatalog', name: 'Services', itemListElement: copy.services.map((s) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name, description: s.description } })) },
  };
  const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: copy.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  const tag = (o: unknown) => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2)}\n</script>`;
  return `<!-- Paste on the home page, inside <head> -->\n${tag(local)}\n\n<!-- Paste on the page that shows the FAQ section (only if the questions are visible on that page) -->\n${tag(faq)}`;
}

function faqHtml(copy: Copy): string {
  const e = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<section id="faq">\n  <h2>Frequently asked questions</h2>\n${copy.faqs.map((f) => `  <h3>${e(f.q)}</h3>\n  <p>${e(f.a)}</p>`).join('\n')}\n</section>`;
}

function llmsTxt(client: ClientDoc, business: BusinessDoc, copy: Copy): string {
  const url = (client.onboarding?.websiteUrl || business.website || '').replace(/\/+$/, '');
  return [
    `# ${business.name}`,
    '',
    `> ${copy.description}`,
    '',
    '## Details',
    ...napBlock(client, business).split('\n').map((l) => `- ${l}`),
    '',
    '## Services',
    ...copy.services.map((s) => `- ${s.name}: ${s.description}`),
    '',
    '## Common questions',
    ...copy.faqs.slice(0, 8).map((f) => `- ${f.q} ${f.a}`),
    ...(url ? ['', '## Pages', `- [Home](${url}/)`, `- [Contact](${url}/contact) [ADD: correct the link if different]`] : []),
  ].join('\n');
}

const STANDARD_DIRECTORIES = ['Google Business Profile', 'Bing Places', 'Apple Business Connect', 'Facebook Page', 'Yelp', 'Trustpilot', 'Yell / Yellow Pages (your country)', 'Foursquare', 'Nextdoor', 'LinkedIn Company Page'];

/** Builds the kit for every task that has one. `only` limits it to the monthly (recurring) tasks. */
function buildKits(client: ClientDoc, business: BusinessDoc, scan: ScanDoc | null, copy: Copy | null, pages: Page[]): Record<string, KitItem[]> {
  const sources = scan ? topSources(scan, normalizeDomain(business.website || business.domain)).map((s) => s.domain) : [];
  const kits: Record<string, KitItem[]> = {};
  if (copy) {
    const nap = napBlock(client, business);
    const services = copy.services.map((s) => `${s.name}\n${s.description}`).join('\n\n');
    const qa = copy.faqs.slice(0, 6).map((f) => `Q: ${f.q}\nA: ${f.a}`).join('\n\n');
    kits['google-business-profile'] = [
      { label: 'Business description', where: 'Google Business Profile → Edit profile → Description.', content: copy.description, kind: 'text' },
      { label: 'Services and their descriptions', where: 'Google Business Profile → Edit services. Add each one with its description.', content: services, kind: 'text' },
      { label: 'Questions and answers to add', where: 'Google Business Profile → Q&A. Post each question, then answer it as the owner.', content: qa, kind: 'text' },
      { label: 'Checklist', where: 'Work through this on the profile.', content: '- Pick the most specific primary category for your business\n- Opening hours, including holidays\n- At least 10 real photos: outside, inside, team, work\n- Phone and website exactly as below\n\n' + nap, kind: 'text' },
    ];
    const listing = `${nap}\n\nDescription:\n${copy.description}`;
    kits['bing-places'] = [{ label: 'Details to enter', where: 'bingplaces.com → claim or add your business. Choose "Import from Google" if offered; otherwise enter exactly this.', content: listing, kind: 'text' }];
    kits['apple-business-connect'] = [{ label: 'Details to enter', where: 'businessconnect.apple.com → claim your location and enter exactly this.', content: listing, kind: 'text' }];
    kits['nap-consistency'] = [
      { label: 'Your exact details', where: 'Every listing must show these, character for character.', content: nap, kind: 'text' },
      { label: 'Listings to check and correct', where: 'Search your business name on each. Fix any difference, or create the listing if you are not there.', content: [...new Set([...sources.slice(0, 8), ...STANDARD_DIRECTORIES])].map((d) => `- ${d}`).join('\n'), kind: 'text' },
    ];
    kits['website-schema'] = [{ label: 'Schema code', where: 'Send to whoever looks after your website, or paste it yourself. Fill in anything marked [ADD: …] first.', content: schemaCode(client, business, copy), kind: 'code' }];
    kits['faq-section'] = [
      { label: 'FAQ section (text)', where: 'Add as a "Frequently asked questions" section on your home or services page.', content: copy.faqs.map((f) => `${f.q}\n${f.a}`).join('\n\n'), kind: 'text' },
      { label: 'FAQ section (HTML)', where: 'The same section as code, for your web person.', content: faqHtml(copy), kind: 'code' },
    ];
    kits['about-expertise-page'] = [{ label: 'About page', where: 'Replace or extend your About page. Fill in the names, qualifications and years marked [ADD: …]: those are what AI looks for.', content: copy.about, kind: 'text' }];
    kits['llms-txt'] = [{ label: 'llms.txt file', where: 'Save as a file called llms.txt and upload it so it opens at yourwebsite.com/llms.txt.', content: llmsTxt(client, business, copy), kind: 'code' }];
    kits['review-automation'] = [
      { label: 'Text message', where: 'Send to each customer after their visit. Get your review link from Google Business Profile → "Ask for reviews".', content: copy.reviewSms, kind: 'text' },
      { label: 'Email', where: 'The same request by email.', content: copy.reviewEmail, kind: 'text' },
    ];
  }
  if (pages.length) {
    kits['content-pages'] = pages.map((p, i) => ({ label: `Page ${i + 1}: ${p.title}`, where: 'Publish as a new page or blog post on your website, linked from your menu or services page.', content: `${p.title}\n\n${p.body}`, kind: 'text' as const }));
  }
  if (sources.length) {
    kits['niche-listings'] = [{ label: 'Sites AI relied on for your kind of business', where: 'Check each one. Where you are not listed, request a genuine listing with the details from "Your exact details". Real listings only.', content: sources.slice(0, 10).map((d) => `- ${d}`).join('\n'), kind: 'text' }];
  }
  return kits;
}

/**
 * Job delivery.kit — writes the ready-made material for a client's tasks and tells them it is ready.
 * `recurringOnly` refreshes just the monthly items (new content pages, updated listing targets).
 */
export async function generateKit(clientId: string, opts: { recurringOnly?: boolean; notify?: boolean } = {}) {
  const client = (await Client.findById(clientId).lean()) as ClientDoc | null;
  if (!client) throw new Error('Client not found');
  if (client.plan === 'audit') return { skipped: 'audit clients get the audit report, not a kit' };
  if (!client.businessId || !client.onboardingCompletedAt) return { skipped: 'onboarding not completed yet' };
  const business = (await Business.findById(client.businessId).lean()) as BusinessDoc | null;
  if (!business) throw new Error('Client has no business record');
  const scan = (await Scan.findOne({ businessId: business._id, status: 'done', type: { $in: ['audit', 'weekly', 'manual'] } }).sort({ createdAt: -1 }).lean()) as ScanDoc | null;

  const tasks = await Task.find({ clientId: client._id }).lean();
  const wantsPages = tasks.some((t) => t.templateKey === 'content-pages');
  const previousTitles = tasks.flatMap((t) => (t.templateKey === 'content-pages' ? (t.kit ?? []).map((k) => k.label.replace(/^Page \d+: /, '')) : []));
  const copy = opts.recurringOnly ? null : await writeCopy(client, business, scan);
  const pages = wantsPages ? await writePages(client, business, scan, previousTitles) : [];
  const kits = buildKits(client, business, scan, copy, pages);

  let prepared = 0;
  for (const task of tasks) {
    const kit = kits[task.templateKey];
    if (!kit?.length) continue;
    if (opts.recurringOnly && !task.recurring) continue;
    await Task.updateOne(
      { _id: task._id },
      { $set: { kit, kitGeneratedAt: new Date(), ...(task.status === 'todo' ? { status: 'in_progress' } : {}) } },
    );
    prepared++;
  }

  let emailed = false;
  if (prepared && opts.notify !== false) {
    emailed = await sendEmail({
      to: client.email,
      subject: opts.recurringOnly ? `New material ready for ${business.name}` : `Your AI visibility kit is ready: ${business.name}`,
      html: layout(
        opts.recurringOnly ? 'This month’s material is ready' : 'Your kit is ready',
        `<p>We have prepared ${prepared} ready-made ${prepared === 1 ? 'item' : 'items'} for <strong>${esc(business.name)}</strong>: the exact text and code to put on your Google profile, your other listings and your website.</p>
         <p>Open your portal, copy each item to where it says, and press <strong>I have done this</strong>. Anything marked [ADD: …] needs a fact only you know. We re-check your score every week and report monthly.</p>
         ${button('Open my kit', `${appUrl()}/portal#tasks-title`)}
         <p style="color:#777;font-size:13px">Prefer us to check it with you? Just reply to this email.</p>`,
      ),
    });
    await notifyAdmin(`Kit ready: ${business.name}`, `<p>${prepared} task ${prepared === 1 ? 'kit was' : 'kits were'} written for <strong>${esc(business.name)}</strong> and the client was ${emailed ? 'emailed' : 'NOT emailed (Resend not configured)'}.</p>${button('Open client', `${appUrl()}/admin/clients/${client._id}`)}`);
  }
  return { prepared, emailed, pages: pages.length };
}

/** Portal: the client confirms they applied a task's material. */
export async function clientMarkTaskDone(clientId: string, taskId: string): Promise<boolean> {
  const res = await Task.updateOne(
    { _id: taskId, clientId, status: { $ne: 'done' }, 'kit.0': { $exists: true } },
    { $set: { status: 'done', completedAt: new Date(), clientDoneAt: new Date() } },
  );
  return res.modifiedCount === 1;
}
