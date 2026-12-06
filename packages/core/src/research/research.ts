// Researches one agency end to end: DNS + website → headcount → tools → bill estimate → qualify or skip.
// Only public information is used, every finding keeps its evidence, and nothing is ever stated as certain.
import { normalizeDomain } from '../domain';
import { Agency, Contact, Tool, ToolDetection, type AgencyDoc, type ResearchLog } from '../models/index';
import { hasMx, rankEmail } from '../outreach/crawler';
import { detectTools, knownTools, type DnsFacts, type WebFacts } from './detect';
import { collectDns } from './dns';
import { decide } from './decide';
import { assess } from './people';
import { captureSite, type SiteCapture } from './website';

export interface ResearchResult {
  agency: string;
  status: string;
  skipReason: string;
  headcount: number | null;
  tools: string[];
  replaceableMonthlyUsd: number | null;
  seconds: number;
}

function webFacts(site: SiteCapture): WebFacts {
  const facts: WebFacts = { requests: [], iframes: [], links: [], careersText: [] };
  for (const p of site.pages) {
    for (const url of p.requests) facts.requests.push({ url, page: p.url });
    for (const url of p.iframes) facts.iframes.push({ url, page: p.url });
    for (const l of p.links) facts.links.push({ url: l.url, page: p.url });
    if (p.kind === 'careers' || p.kind === 'job') facts.careersText.push({ text: p.text, page: p.url });
  }
  return facts;
}

/** Saves business addresses published on the agency's own pages. Never guesses an address. */
async function saveContacts(agency: AgencyDoc, site: SiteCapture, people: Array<{ name: string; role: string }>): Promise<void> {
  const seen = new Map<string, string>();
  for (const p of site.pages) for (const e of p.emails) if (!seen.has(e)) seen.set(e, p.url);
  const ranked = [...seen.entries()]
    .map(([email, sourceUrl]) => ({ email, sourceUrl, rank: rankEmail(email, agency.domain) }))
    // Company addresses only: free-mail addresses are personal and are not used (UK rules).
    .filter((e) => e.rank === 0 || e.rank === 1)
    .sort((a, b) => a.rank! - b.rank!)
    .slice(0, 6);
  for (const e of ranked) {
    const local = e.email.split('@')[0];
    const person = people.find((p) => {
      const [first = '', last = ''] = p.name.toLowerCase().split(/\s+/);
      return local === first || local === `${first}.${last}` || local === `${first}${last}` || local === `${first[0]}${last}`;
    });
    const [firstName = '', ...rest] = person ? person.name.split(/\s+/) : [];
    await Contact.updateOne(
      { agencyId: agency._id, email: e.email },
      { $set: { sourceUrl: e.sourceUrl, verifiedMx: await hasMx(e.email.split('@')[1]), generic: e.rank === 1, firstName, lastName: rest.join(' '), role: person?.role ?? '' } },
      { upsert: true },
    );
  }
}

export async function researchAgency(agencyId: unknown, opts: { onProgress?: (text: string) => void; useAi?: boolean; engine?: 'playwright' | 'fetch'; dnsGapMs?: number } = {}): Promise<ResearchResult> {
  const started = Date.now();
  const agency = await Agency.findById(agencyId).lean();
  if (!agency) throw new Error('Agency not found');
  const domain = agency.domain || normalizeDomain(agency.website);
  const say = (text: string) => opts.onProgress?.(`${agency.name}: ${text}`);
  if (!domain) {
    await Agency.updateOne({ _id: agency._id }, { $set: { status: 'failed', researchError: 'No website to research' } });
    throw new Error(`${agency.name} has no website to research`);
  }
  await Agency.updateOne({ _id: agency._id }, { $set: { status: 'researching', researchError: null } });

  try {
    // DNS and the website are different servers, so both run at once; each keeps its own polite pace.
    say('reading DNS records and loading the website');
    const [dns, site] = await Promise.all([
      collectDns(domain, { gapMs: opts.dnsGapMs }).catch((err): DnsFacts => ({ txt: [], mx: [], dkim: [], wildcard: false, subdomains: [], errors: [(err as Error).message] })),
      captureSite(agency.website || `https://${domain}`, { engine: opts.engine, onStep: (label) => say(`loading the ${label}`) }).catch(
        (err): SiteCapture => ({ engine: 'fetch', origin: `https://${domain}`, pages: [], externalCareers: [], openRoles: 0, errors: [(err as Error).message.slice(0, 200)] }),
      ),
    ]);
    if (!site.pages.length && !dns.txt.length && !dns.mx.length) throw new Error(`Could not reach the website or its DNS records (${[...site.errors, ...dns.errors][0] ?? 'no answer'})`);

    say('reading team size');
    const a = await assess({ name: agency.name, sizeBand: agency.sizeBand }, site.pages, { useAi: opts.useAi });

    say('matching tools');
    const tools = await Tool.find({}).lean();
    const hits = detectTools(knownTools(tools), dns, webFacts(site));
    await ToolDetection.deleteMany({ agencyId: agency._id });
    if (hits.length) await ToolDetection.insertMany(hits.map((h) => ({ ...h, agencyId: agency._id })));
    await saveContacts({ ...agency, domain } as AgencyDoc, site, a.keyPeople);

    const allText = site.pages.map((p) => p.text).join('\n');
    const flags: string[] = [];
    if (/hubspot[^.\n]{0,40}\b(partner|certified agency)|\b(platinum|diamond|elite|gold) (hubspot )?(solutions )?partner/i.test(allText)) flags.push('HubSpot partner agency: may prefer to stay on HubSpot');
    if (site.externalCareers.length) flags.push(`Careers page is hosted on ${site.externalCareers.join(', ')} (not read)`);
    if (site.openRoles) flags.push(`${site.openRoles} open role${site.openRoles === 1 ? '' : 's'} listed on the careers page`);
    if (dns.wildcard) flags.push('The domain has a wildcard DNS record, so subdomain checks were skipped');
    if (!site.pages.length) flags.push('The website could not be loaded; findings come from DNS only');
    flags.push(...a.notes, ...site.errors.slice(0, 3));

    const thirdParty = new Set<string>();
    for (const p of site.pages) for (const u of [...p.requests, ...p.iframes]) thirdParty.add(normalizeDomain(u));
    const log: ResearchLog = {
      engine: site.engine,
      pages: site.pages.map((p) => ({ url: p.url, kind: p.kind, status: p.status })),
      thirdPartyHosts: [...thirdParty].filter(Boolean).sort().slice(0, 200),
      dns: { txt: dns.txt.length, mx: dns.mx, wildcard: dns.wildcard, subdomains: dns.subdomains, errors: dns.errors.slice(0, 5) },
      openRoles: site.openRoles,
      usedAi: a.usedAi,
      seconds: Math.round((Date.now() - started) / 1000),
    };

    // A headcount typed in by hand always wins over what the website says.
    const manual = agency.headcountSource === 'Entered by hand';
    await Agency.updateOne(
      { _id: agency._id },
      {
        $set: {
          domain,
          ...(manual ? {} : { headcountEstimate: a.headcount, headcountSource: a.headcountSource, headcountConfidence: a.headcountConfidence }),
          holdingGroup: a.holdingGroup,
          internalToolsSignal: a.internalToolsTeam,
          sellsDevelopment: a.sellsDevelopment,
          keyPeople: a.keyPeople,
          flags,
          research: log,
          researchedAt: new Date(),
        },
      },
    );
    const outcome = await decide(agency._id);
    return {
      agency: agency.name,
      status: outcome.status,
      skipReason: outcome.skipReason,
      headcount: manual ? agency.headcountEstimate : a.headcount,
      tools: hits.map((h) => `${h.toolName} (${h.confidence})`),
      replaceableMonthlyUsd: outcome.replaceableMonthlyUsd,
      seconds: log.seconds,
    };
  } catch (err) {
    await Agency.updateOne({ _id: agency._id }, { $set: { status: 'failed', researchError: (err as Error).message.slice(0, 300) } });
    throw err;
  }
}
