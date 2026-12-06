// The facts an email (or the one-page estimate) may use for one agency. Everything comes from the stored
// research record; nothing here is written by AI. The writer is given these facts and nothing else.
import { VELOX_PRICING, veloxFee } from '../config/index';
import { Agency, Contact, CostEstimate, Prospect, ToolDetection, type AgencyDoc, type CostEstimateDoc, type CostLine, type ProspectDoc, type ToolDetectionDoc } from '../models/index';

export interface FoundTool {
  name: string;
  kind: string;
  confidence: 'confirmed' | 'likely';
  /** True when it is in the Phase 1 offer (we replace it now). */
  replaceable: boolean;
  pricePerSeatUsd: number;
  seats: number;
}

export interface EmailFacts {
  agencyName: string;
  /** Only set when the address we write to belongs to this named person. */
  firstName: string;
  city: string;
  headcount: number;
  /** e.g. "40–50" */
  staffBand: string;
  /** Tools seen in public signals (confirmed or likely). Assumed tools are never listed. */
  tools: FoundTool[];
  /** 'found' = the range is built on tools we saw; 'typical' = nothing replaceable was seen, the range is typical for the size. */
  basis: 'found' | 'typical';
  rangeLowUsd: number;
  rangeHighUsd: number;
  /** What the range covers, in plain words. */
  rangeCovers: string;
  /** Kinds of tool added as "assumed" (project management, time tracking). */
  assumedKinds: string[];
  /** One seat-priced tool we saw, for the "cost grows with every hire" follow-up. */
  seatExample: { name: string; pricePerSeatUsd: number; tenHiresUsd: number } | null;
  feePercent: number;
}

const round = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : Math.max(50, Math.round(n / 50) * 50));

export function staffBand(headcount: number): string {
  const low = Math.floor(headcount / 10) * 10;
  return `${low}–${low + 10}`;
}

/** Pure: builds the facts from stored records. Exported for tests. */
export function factsFrom(agency: Pick<AgencyDoc, 'name' | 'city'>, estimate: Pick<CostEstimateDoc, 'headcount' | 'lines' | 'replaceableLowUsd' | 'replaceableBaseUsd' | 'replaceableHighUsd'>, detections: Array<Pick<ToolDetectionDoc, 'toolKey' | 'toolName' | 'category' | 'confidence'>>, firstName = ''): EmailFacts {
  const lineByKey = new Map<string, CostLine>(estimate.lines.map((l) => [l.toolKey, l]));
  const tools: FoundTool[] = detections
    .filter((d) => d.confidence !== 'assumed')
    .map((d) => {
      const line = lineByKey.get(d.toolKey);
      return {
        name: d.toolName,
        kind: d.category,
        confidence: d.confidence as 'confirmed' | 'likely',
        replaceable: !!line?.replaceable && line.source === 'detected',
        pricePerSeatUsd: line?.pricing === 'seat' ? line.pricePerSeatUsd : 0,
        seats: line?.seats ?? 0,
      };
    })
    .sort((a, b) => Number(b.replaceable) - Number(a.replaceable) || (a.confidence === b.confidence ? 0 : a.confidence === 'confirmed' ? -1 : 1));

  const counted = estimate.lines.filter((l) => l.counted && l.replaceable);
  const assumedKinds = counted.filter((l) => l.source === 'assumed').map((l) => l.category.toLowerCase());
  const found = tools.some((t) => t.replaceable);
  // The low end counts only tools with evidence. When that is a small part of the picture, the middle estimate
  // (evidence + the assumed tools) is the honest low end of "what an agency this size likely pays".
  const low = estimate.replaceableLowUsd >= estimate.replaceableBaseUsd * 0.5 ? estimate.replaceableLowUsd : estimate.replaceableBaseUsd;
  const names = tools.filter((t) => t.replaceable).map((t) => t.name);
  const rangeCovers = found
    ? `list prices for ${names.join(', ')}${assumedKinds.length ? `, plus a typical ${assumedKinds.join(' and ')} tool (assumed for an agency this size, not something we saw)` : ''}`
    : `list prices for the ${assumedKinds.join(' and ') || 'everyday'} tools an agency this size typically pays for (we did not see which ones this agency uses)`;
  const seat = tools.find((t) => t.replaceable && t.pricePerSeatUsd > 0);
  return {
    agencyName: agency.name,
    firstName,
    city: agency.city ?? '',
    headcount: estimate.headcount,
    staffBand: staffBand(estimate.headcount),
    tools,
    basis: found ? 'found' : 'typical',
    rangeLowUsd: round(low),
    rangeHighUsd: Math.max(round(low), round(estimate.replaceableHighUsd)),
    rangeCovers,
    assumedKinds,
    seatExample: seat ? { name: seat.name, pricePerSeatUsd: Math.round(seat.pricePerSeatUsd), tenHiresUsd: Math.round(seat.pricePerSeatUsd * 10) } : null,
    feePercent: VELOX_PRICING.feeShareOfReplacedBill * 100,
  };
}

export interface ProspectRecord {
  prospect: ProspectDoc;
  agency: AgencyDoc;
  estimate: CostEstimateDoc | null;
  detections: ToolDetectionDoc[];
  facts: EmailFacts | null;
}

/** Loads everything stored about one prospect. `facts` is null while there is no estimate. */
export async function loadProspect(prospectId: unknown): Promise<ProspectRecord> {
  const prospect = (await Prospect.findById(prospectId).lean()) as ProspectDoc | null;
  if (!prospect) throw new Error('Prospect not found');
  const agency = (await Agency.findById(prospect.agencyId).lean()) as AgencyDoc | null;
  if (!agency) throw new Error('The agency of this prospect no longer exists');
  const [estimate, detections, contact] = await Promise.all([
    CostEstimate.findOne({ agencyId: agency._id }).lean() as Promise<CostEstimateDoc | null>,
    ToolDetection.find({ agencyId: agency._id }).lean() as Promise<ToolDetectionDoc[]>,
    prospect.email ? Contact.findOne({ agencyId: agency._id, email: prospect.email }).lean() : null,
  ]);
  const firstName = contact && !contact.generic && /^[A-Z][a-z'’-]{1,20}$/.test(contact.firstName ?? '') ? contact.firstName : '';
  return { prospect, agency, estimate, detections, facts: estimate ? factsFrom(agency, estimate, detections, firstName) : null };
}

/** The VELOX offer for an estimate, as ranges (for the one-page PDF). */
export function offerRange(estimate: Pick<CostEstimateDoc, 'replaceableLowUsd' | 'replaceableBaseUsd' | 'replaceableHighUsd'>) {
  const low = estimate.replaceableLowUsd >= estimate.replaceableBaseUsd * 0.5 ? estimate.replaceableLowUsd : estimate.replaceableBaseUsd;
  const high = Math.max(low, estimate.replaceableHighUsd);
  const feeLow = veloxFee(low);
  const feeHigh = veloxFee(high);
  return { billLow: low, billHigh: high, feeLow, feeHigh, savingLow: Math.max(0, low - feeLow), savingHigh: Math.max(0, high - feeHigh) };
}
