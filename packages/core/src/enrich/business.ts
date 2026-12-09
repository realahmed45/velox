// The website check for one business (CLAUDE.md section 5, steps 3 to 5).
// Level 1: read the home page (and one contact page) for emails, WhatsApp, socials, widgets, tech, speed
//          and the Meta Pixel. Level 2: also check that each email's domain can receive mail.
import dns from 'node:dns/promises';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { analysePage, isRoleAddress, speedScore, type FoundEmail, type PageFacts } from './analyse';
import { fetchPage, robotsAllows } from './fetch';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const GAP_MS = 1_200; // pause between two requests to the same site

async function hasMailServer(domain: string): Promise<boolean> {
  try {
    return (await dns.resolveMx(domain)).length > 0;
  } catch {
    return false;
  }
}

export async function enrichBusiness(businessId: string, level: number) {
  const business = await prisma.business.findUnique({ where: { id: businessId } });
  if (!business?.website || business.suppressed) return { skipped: true };

  const issues: string[] = [];
  let facts: PageFacts | null = null;
  let emails: FoundEmail[] = [];
  let ms: number | null = null;
  let siteError: string | null = null;

  try {
    const start = new URL(business.website);
    if (!(await robotsAllows(start.origin, start.pathname || '/'))) {
      siteError = 'The site asks robots not to read it (robots.txt).';
    } else {
      const home = await fetchPage(business.website);
      if (home.status >= 400) throw new Error(`the site answered ${home.status}`);
      ms = home.ms;
      facts = analysePage(home.html, home.url);
      emails = facts.emails;
      if (!home.url.startsWith('https://')) issues.push('No SSL (not https)');
      if (!facts.hasViewport) issues.push('Not set up for mobile');
      if (ms > 3000) issues.push('Slow to respond');

      // One more page, only when the home page gave no email.
      const contact = facts.contactLinks.find((l) => /contact|kontakt|contacto|contatt|touch/i.test(l));
      if (!emails.length && contact && (await robotsAllows(start.origin, new URL(contact).pathname))) {
        await sleep(GAP_MS);
        try {
          const page = await fetchPage(contact);
          if (page.status < 400) {
            const more = analysePage(page.html, page.url);
            emails = more.emails;
            facts.whatsappNumber ??= more.whatsappNumber;
            facts.hasWhatsappButton ||= more.hasWhatsappButton;
            facts.socialLinks = { ...more.socialLinks, ...facts.socialLinks };
          }
        } catch {
          /* the home page result still stands */
        }
      }
    }
  } catch (err) {
    siteError = `The website could not be read (${err instanceof Error ? err.message : 'error'}).`.slice(0, 200);
    issues.push('Website did not load');
  }

  // Level 2: can the email's domain receive mail at all, and is it a shared inbox (info@, sales@)?
  let emailChecks: Record<string, { mx: boolean; role: boolean }> | undefined;
  if (level >= 2 && emails.length) {
    emailChecks = {};
    for (const e of emails.slice(0, 5)) {
      emailChecks[e.address] = { mx: await hasMailServer(e.address.split('@')[1]), role: isRoleAddress(e.address) };
    }
  }

  const json = (v: unknown) => v as Prisma.InputJsonValue;
  const data = {
    hasWebsite: true,
    emails: json(emails.slice(0, 5)),
    whatsappNumber: facts?.whatsappNumber ?? null,
    hasWhatsappButton: facts ? facts.hasWhatsappButton : null,
    socialLinks: json(facts?.socialLinks ?? {}),
    hasMetaPixel: facts ? facts.hasMetaPixel : null,
    // "Runs Meta ads" is judged from the Meta Pixel on the site: a strong hint, not proof.
    runsMetaAds: facts ? facts.hasMetaPixel : null,
    adsCheckedAt: facts ? new Date() : null,
    siteSpeedScore: ms === null ? null : speedScore(ms),
    techStack: json(facts?.techStack ?? []),
    widgets: json(facts?.widgets ?? []),
    siteIssues: json(issues),
    siteError,
    ...(emailChecks ? { emailChecks: json(emailChecks) } : {}),
    enrichedLevel: level,
    enrichedAt: new Date(),
  };
  await prisma.enrichment.upsert({ where: { businessId }, create: { businessId, ...data }, update: data });
  return { emails: emails.length, whatsapp: Boolean(facts?.whatsappNumber), siteError };
}
