// The monthly software bill estimate for one agency. Pure arithmetic over the price file: no network, no database.
//
//   low  = only tools we found evidence for, fewest seats, cheapest listed price
//   base = found + assumed tools, typical seats, the typical-plan price
//   high = found + assumed tools, most seats, dearest listed price
//
// Everything here is an estimate from public information and is always shown as a range.
import { ASSUMED_TOOLS, SEAT_RULES, TARGET, veloxFee, type ToolGroup } from '../config/index';
import type { Confidence, CostEstimateDoc, CostLine, ToolDoc } from '../models/types';

type PricedTool = Pick<ToolDoc, 'key' | 'name' | 'category' | 'group' | 'offer' | 'replacement' | 'seatPrice' | 'flatPrice' | 'pricing'>;
export type Estimate = Omit<CostEstimateDoc, '_id' | 'createdAt' | 'updatedAt' | 'agencyId'>;

const RANK: Record<Confidence, number> = { confirmed: 2, likely: 1, assumed: 0 };

export function seatsFor(group: string, headcount: number): { low: number; base: number; high: number; who: string } {
  const rule = SEAT_RULES[group as ToolGroup] ?? SEAT_RULES.other;
  const n = (share: number) => Math.max(rule.min, Math.round(headcount * share));
  return { low: n(rule.low), base: n(rule.base), high: n(rule.high), who: rule.who };
}

function lineFor(tool: PricedTool, headcount: number, source: 'detected' | 'assumed', confidence: Confidence): CostLine | null {
  const seats = seatsFor(tool.group, headcount);
  const common = { toolKey: tool.key, toolName: tool.name, category: tool.category, source, confidence, offer: tool.offer, replaceable: tool.offer === 'phase1', replacement: tool.replacement, counted: true };
  if (tool.pricing === 'seat' && tool.seatPrice) {
    const p = tool.seatPrice;
    return {
      ...common,
      pricing: 'seat',
      seats: seats.base,
      seatsLow: seats.low,
      seatsHigh: seats.high,
      pricePerSeatUsd: p.base,
      monthlyLowUsd: Math.round(seats.low * p.low),
      monthlyUsd: Math.round(seats.base * p.base),
      monthlyHighUsd: Math.round(seats.high * p.high),
      note: `${seats.base} seats (${seats.who}) × $${p.base}${p.low !== p.high ? ` (listed $${p.low}–$${p.high})` : ''}`,
    };
  }
  if (tool.pricing === 'flat' && tool.flatPrice) {
    const p = tool.flatPrice;
    return { ...common, pricing: 'flat', seats: 0, seatsLow: 0, seatsHigh: 0, pricePerSeatUsd: 0, monthlyLowUsd: Math.round(p.low), monthlyUsd: Math.round(p.base), monthlyHighUsd: Math.round(p.high), note: `flat plan price${p.low !== p.high ? ` (listed $${p.low}–$${p.high})` : ''}` };
  }
  return null; // no price in the file
}

export function buildEstimate(headcount: number, detections: Array<{ toolKey: string; confidence: Confidence }>, tools: PricedTool[]): Estimate {
  const byKey = new Map(tools.map((t) => [t.key, t]));
  const lines: CostLine[] = [];

  for (const d of detections) {
    const tool = byKey.get(d.toolKey);
    if (!tool || d.confidence === 'assumed') continue;
    const line = lineFor(tool, headcount, 'detected', d.confidence);
    if (line) lines.push(line);
  }

  // Never count two tools of the same kind (two project tools, two CRMs): keep the best-evidenced, then the cheaper.
  const groupOf = (l: CostLine) => byKey.get(l.toolKey)!.group;
  for (const group of new Set(lines.map(groupOf))) {
    const same = lines.filter((l) => groupOf(l) === group).sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || a.monthlyUsd - b.monthlyUsd);
    for (const extra of same.slice(1)) {
      extra.counted = false;
      extra.note += `. Not added to the total: ${same[0].toolName} is already counted for this job`;
    }
  }

  // Tools nearly every agency has: add one typical choice when we found none of that kind.
  for (const a of ASSUMED_TOOLS) {
    if (lines.some((l) => groupOf(l) === a.group)) continue;
    const tool = byKey.get(a.toolKey);
    const line = tool && lineFor(tool, headcount, 'assumed', 'assumed');
    if (line) {
      line.note += `. Assumed: nearly every agency pays for a tool like this; ${tool!.name} is used as a typical example, not something we saw`;
      lines.push(line);
    }
  }

  const sum = (pick: (l: CostLine) => number, filter: (l: CostLine) => boolean) => lines.filter((l) => l.counted && filter(l)).reduce((a, l) => a + pick(l), 0);
  const detected = (l: CostLine) => l.source === 'detected';
  const all = () => true;
  const replaceableBaseUsd = sum((l) => l.monthlyUsd, (l) => l.replaceable);
  const fee = replaceableBaseUsd > 0 ? veloxFee(replaceableBaseUsd) : 0;
  const saving = Math.max(0, replaceableBaseUsd - fee);
  return {
    headcount,
    lines: lines.sort((a, b) => Number(b.counted) - Number(a.counted) || b.monthlyUsd - a.monthlyUsd),
    monthlyLowUsd: sum((l) => l.monthlyLowUsd, detected),
    monthlyBaseUsd: sum((l) => l.monthlyUsd, all),
    monthlyHighUsd: sum((l) => l.monthlyHighUsd, all),
    replaceableLowUsd: sum((l) => l.monthlyLowUsd, (l) => l.replaceable && detected(l)),
    replaceableBaseUsd,
    replaceableHighUsd: sum((l) => l.monthlyHighUsd, (l) => l.replaceable),
    veloxFeeUsd: fee,
    savingMonthlyUsd: saving,
    savingYearlyUsd: saving * 12,
  };
}

/** Money rule from the briefing: worth emailing only when the replaceable bill is at least about $1,500 a month. */
export function moneySkipReason(estimate: Pick<Estimate, 'replaceableBaseUsd'>): string {
  if (estimate.replaceableBaseUsd >= TARGET.minReplaceableMonthlyUsd) return '';
  return `Replaceable software bill is about $${estimate.replaceableBaseUsd.toLocaleString('en-US')} a month, under the $${TARGET.minReplaceableMonthlyUsd.toLocaleString('en-US')} we need for the saving to be worth selling`;
}
