// Headcount and the "is this agency a fit" signals, read from the agency's own pages.
// Rule-based first; Gemini is asked as a second reader, and its claims only count when it quotes the page.
import { geminiJson } from '../ai/gemini';
import { env } from '../env';
import { parseSizeBand } from './size';
import type { PageCapture, PersonListed } from './website';

export { parseSizeBand, sizeSkipReason } from './size';

export interface HeadcountFinding {
  n: number;
  quote: string;
  /** "stated" = the agency says the number itself. */
  kind: 'stated' | 'counted';
}

const SIZE_WORDS = 'strong|person|people|staff|employees|team members|experts|specialists|marketers|professionals|creatives|strategists|colleagues|humans|talented|full[- ]time';
const PATTERNS: RegExp[] = [
  new RegExp(`\\b(?:team|staff|crew|family|agency|company|collective|workforce) of (?:over |more than |around |nearly |almost |about |c\\.? ?)?(\\d{2,4})\\+?(?! ?%)`, 'gi'),
  new RegExp(`(?<![$£€\\d.,])(\\d{2,4})\\+?[- ](?:${SIZE_WORDS})\\b`, 'gi'),
  /\b(\d{2,4})\+? of us\b/gi,
];
const NOT_STAFF = /(clients?|customers?|brands?|projects?|countries|years|awards?|campaigns?|websites?|followers|attendees|reviews|per cent|percent)\s*$/i;

/** Finds sentences where the agency states its own size ("a team of 60+", "85-strong"). */
export function headcountStatements(text: string): HeadcountFinding[] {
  const out: HeadcountFinding[] = [];
  for (const re of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const n = Number(m[1]);
      if (n < 8 || n > 3000) continue;
      const at = m.index ?? 0;
      if (NOT_STAFF.test(text.slice(Math.max(0, at - 25), at))) continue;
      // "20 people years of experience", "100 people attended": not a team size.
      if (/^\s*(attended|joined us|signed|registered|years)/i.test(text.slice(at + m[0].length, at + m[0].length + 20))) continue;
      const quote = text.slice(Math.max(0, at - 60), at + m[0].length + 40).replace(/\s+/g, ' ').trim();
      if (!out.some((o) => o.n === n)) out.push({ n, quote, kind: 'stated' });
    }
  }
  return out;
}

const HOLDING_GROUPS =
  'WPP|Omnicom|Publicis(?: Groupe)?|Interpublic|IPG|Dentsu|Havas|Accenture(?: Song)?|S4 ?Capital|Stagwell|Next ?15|MSQ(?: Partners)?|Selbey Anderson|The Brandtech Group|Brandtech|M&C Saatchi|Kin \\+ Carta|Unlimited Group|Chime(?: Communications)?|Hakuhodo|Cheil|Serviceplan|Vivendi|Capgemini|Deloitte(?: Digital)?|IBM|Cognizant|Wunderman Thompson|VML|Ogilvy|McCann|Saatchi & Saatchi|Team ITG|Inside Ideas Group|Mission Group|The MISSION Group|Jaywing|Sideshow Group|Fat Media Group|IDHL|Ampa|Brave Bison|Croud Group|Labelium|Plus Company|Common Interest|Together Group';
const OWNED_BY = new RegExp(
  `\\b(?:part of|a member of|a division of|a subsidiary of|owned by|acquired by|an? [A-Za-z&' ]{2,25} company within)\\s+(?:the\\s+)?((?:${HOLDING_GROUPS})\\b|[A-Z][\\w&.'-]*(?:\\s+[A-Z&][\\w&.'-]*){0,3}\\s+(?:Group|Network|Holdings|plc|PLC|Groupe))`,
);
const INTERNAL_TOOLS = /\b(internal tools?(?: team| engineer| developer)?|in-house (?:tools|platform|software) team|business systems (?:manager|team|lead)|head of (?:it|internal systems|business systems|technology operations)|it (?:manager|director)|systems administrator|proprietary (?:platform|technology|software) (?:built|developed) (?:by our|in-house))\b/i;
const SELLS_DEV = /\b((?:web|website|app|mobile app|software|shopify|wordpress|magento|e-?commerce|bespoke) (?:design (?:and|&) )?development|web developers?|development agency|we build (?:websites|apps|digital products))\b/i;
const SENIOR = /(founder|owner|chief|ceo|coo|cfo|managing director|\bmd\b|managing partner|operations director|head of operations|finance director|director|partner|head of)/i;

export interface Assessment {
  headcount: number | null;
  headcountSource: string;
  headcountConfidence: 'high' | 'medium' | 'low' | '';
  holdingGroup: string;
  sellsDevelopment: boolean;
  internalToolsTeam: string;
  keyPeople: PersonListed[];
  usedAi: boolean;
  notes: string[];
}

interface AiReading {
  headcount?: number | null;
  headcountQuote?: string;
  holdingGroup?: string;
  holdingQuote?: string;
  internalToolsTeam?: boolean;
  internalToolsQuote?: string;
  sellsDevelopment?: boolean;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** True when the quote really is on the page (ignoring spacing and punctuation). */
export const quoteIsOnPage = (quote: string | undefined, text: string) => !!quote && squash(quote).length >= 8 && squash(text).includes(squash(quote));

export const aiAvailable = () => !!env('GEMINI_API_KEY') && !!env('GEMINI_WRITER_MODEL');

async function askGemini(agencyName: string, pages: PageCapture[]): Promise<AiReading | null> {
  const excerpt = pages
    .filter((p) => p.kind !== 'job' && p.kind !== 'contact')
    .map((p) => `### ${p.kind} page (${p.url})\n${p.text.slice(0, 7000)}`)
    .join('\n\n');
  if (excerpt.length < 200) return null;
  const prompt = `You read text copied from the public website of a marketing agency called "${agencyName}".
Answer only from this text. If the text does not say something, answer null, "" or false. Never guess.

Return JSON with exactly these keys:
- "headcount": number of people working at the agency, only if the text states or clearly lists it (for example "team of 60", or a team page listing every person). Otherwise null.
- "headcountQuote": the exact words from the text that support the headcount, copied character for character. "" if none.
- "holdingGroup": name of the parent company or group that owns the agency, only if the text says it is part of / owned by one. "" if independent or not stated.
- "holdingQuote": the exact words that say so. "" if none.
- "internalToolsTeam": true only if the text shows the agency employs its own internal tools / IT / business-systems staff or builds its own internal software.
- "internalToolsQuote": the exact words that show it. "" if none.
- "sellsDevelopment": true if the agency sells website, app or software development to clients.

TEXT:
${excerpt}`;
  const { data } = await geminiJson<AiReading>(prompt, { temperature: 0, timeoutMs: 45_000 });
  return data;
}

/** Everything we can say about size and fit from the captured pages. */
export async function assess(agency: { name: string; sizeBand: string }, pages: PageCapture[], opts: { useAi?: boolean } = {}): Promise<Assessment> {
  const allText = pages.map((p) => p.text).join('\n');
  const notes: string[] = [];

  const stated = pages.filter((p) => p.kind !== 'job').flatMap((p) => headcountStatements(p.text).map((s) => ({ ...s, page: p.kind })));
  // A short list of names is a leadership team, not the whole company: it is never used as a headcount.
  const MIN_TEAM_LIST = 15;
  const people = pages
    .filter((p) => p.kind === 'team' || p.kind === 'about')
    // Office cards ("London Digital Marketing Agency", then an address) look like people cards: drop them.
    .map((p) => p.people.filter((x) => !/\d/.test(x.role) && !/\b(agency|office|marketing|digital|limited|ltd)\b/i.test(x.name)))
    .sort((a, b) => b.length - a.length)[0] ?? [];

  let ai: AiReading | null = null;
  let usedAi = false;
  if ((opts.useAi ?? true) && aiAvailable()) {
    try {
      ai = await askGemini(agency.name, pages);
      usedAi = !!ai;
    } catch (err) {
      notes.push(`Gemini could not read the pages (${(err as Error).message.slice(0, 120)}); used the rule-based reading only.`);
    }
  }

  // Headcount: the agency's own statement first, then a quoted AI reading, then people counted on the team page.
  let headcount: number | null = null;
  let headcountSource = '';
  let headcountConfidence: Assessment['headcountConfidence'] = '';
  const best = stated.sort((a, b) => b.n - a.n)[0];
  const aiN = ai?.headcount && ai.headcount >= MIN_TEAM_LIST && ai.headcount <= 3000 && quoteIsOnPage(ai.headcountQuote, allText) ? ai.headcount : null;
  if (best) {
    headcount = best.n;
    headcountSource = `The website says: “${best.quote}”`;
    headcountConfidence = 'medium';
    if (people.length > best.n * 1.2) {
      headcount = people.length;
      headcountSource = `${people.length} people are listed on the team page (the site also says “${best.quote}”)`;
    }
  } else if (aiN) {
    headcount = aiN;
    headcountSource = `Read from the website: “${(ai!.headcountQuote ?? '').replace(/\s+/g, ' ').trim().slice(0, 140)}”`;
    headcountConfidence = 'medium';
  }
  if (people.length >= MIN_TEAM_LIST && (!headcount || people.length > headcount)) {
    headcount = people.length;
    headcountSource = `${people.length} people are listed on the team page (the real number may be higher)`;
    headcountConfidence = 'medium';
  }
  if (!headcount) {
    const band = parseSizeBand(agency.sizeBand);
    if (band) {
      headcount = Math.round(band.min + (band.max - band.min) * 0.25);
      headcountSource = `Size band entered by hand: ${agency.sizeBand} (a rough figure inside the band)`;
      headcountConfidence = 'low';
    }
  }

  // Owned by a group?
  let holdingGroup = '';
  const owned = allText.match(OWNED_BY);
  if (owned) holdingGroup = owned[1].trim();
  else if (ai?.holdingGroup && quoteIsOnPage(ai.holdingQuote, allText) && squash(ai.holdingGroup) !== squash(agency.name)) holdingGroup = ai.holdingGroup.trim();

  let internalToolsTeam = '';
  const internal = allText.match(INTERNAL_TOOLS);
  if (internal) internalToolsTeam = allText.slice(Math.max(0, internal.index! - 50), internal.index! + internal[0].length + 50).replace(/\s+/g, ' ').trim();
  else if (ai?.internalToolsTeam && quoteIsOnPage(ai.internalToolsQuote, allText)) internalToolsTeam = (ai.internalToolsQuote ?? '').slice(0, 160);

  const sellsDevelopment = SELLS_DEV.test(allText) || !!ai?.sellsDevelopment;
  const keyPeople = [...people].sort((a, b) => Number(SENIOR.test(b.role)) - Number(SENIOR.test(a.role))).slice(0, 8);

  return { headcount, headcountSource, headcountConfidence, holdingGroup, sellsDevelopment, internalToolsTeam, keyPeople, usedAi, notes };
}
