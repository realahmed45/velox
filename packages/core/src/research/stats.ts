// Measured results per country and per city, for choosing where the next campaign should go.
import { Agency, CostEstimate } from '../models/index';
import { MARKETS } from './markets';

export interface PlaceStats {
  found: number;
  /** Research finished (qualified, skipped, or waiting for a headcount). */
  researched: number;
  qualified: number;
  skipped: number;
  waiting: number;
  /** Qualified ÷ researched, as a percentage. Null until at least 10 agencies are researched. */
  qualifyRate: number | null;
  /** Average replaceable monthly bill of the qualified agencies (USD). */
  avgReplaceableUsd: number | null;
}
export interface CityStats extends PlaceStats {
  city: string;
}
export interface CountryStats extends PlaceStats {
  code: string;
  name: string;
  region: string;
  cities: CityStats[];
}

const empty = (): PlaceStats => ({ found: 0, researched: 0, qualified: 0, skipped: 0, waiting: 0, qualifyRate: null, avgReplaceableUsd: null });

export async function marketStats(): Promise<CountryStats[]> {
  const [agencies, estimates] = await Promise.all([Agency.find({}).select('country city status').lean(), CostEstimate.find({}).select('agencyId replaceableBaseUsd').lean()]);
  const bill = new Map(estimates.map((e) => [String(e.agencyId), e.replaceableBaseUsd]));

  const countries = new Map<string, CountryStats & { sums: Map<string, number[]> }>();
  for (const m of MARKETS) {
    countries.set(m.code, { ...empty(), code: m.code, name: m.name, region: m.region, cities: m.cities.map((c) => ({ ...empty(), city: c.name })), sums: new Map() });
  }
  for (const a of agencies) {
    const code = a.country || '??';
    if (!countries.has(code)) countries.set(code, { ...empty(), code, name: code === '??' ? 'Country not set' : code, region: '', cities: [], sums: new Map() });
    const country = countries.get(code)!;
    let city = country.cities.find((c) => c.city.toLowerCase() === (a.city ?? '').toLowerCase());
    if (!city) {
      city = { ...empty(), city: a.city || 'City not set' };
      country.cities.push(city);
    }
    for (const s of [country, city]) {
      s.found++;
      if (a.status === 'qualified') s.qualified++;
      else if (a.status === 'skipped') s.skipped++;
      else if (a.status === 'new' || a.status === 'researching') s.waiting++;
      if (a.status === 'qualified' || a.status === 'skipped' || a.status === 'researched') s.researched++;
    }
    if (a.status === 'qualified' && bill.has(String(a._id))) {
      for (const key of ['', city.city]) country.sums.set(key, [...(country.sums.get(key) ?? []), bill.get(String(a._id))!]);
    }
  }
  const finish = (s: PlaceStats, bills: number[] | undefined) => {
    s.qualifyRate = s.researched >= 10 ? Math.round((s.qualified / s.researched) * 100) : null;
    s.avgReplaceableUsd = bills?.length ? Math.round(bills.reduce((a, b) => a + b, 0) / bills.length) : null;
  };
  return [...countries.values()].map(({ sums, ...c }) => {
    finish(c, sums.get(''));
    for (const city of c.cities) finish(city, sums.get(city.city));
    return c;
  });
}

/** The country to suggest next: the best measured qualify rate, or the briefing's order when nothing is measured yet. */
export function recommendMarket(stats: CountryStats[]): { code: string; reason: string } {
  const measured = stats.filter((s) => s.qualifyRate !== null && s.region).sort((a, b) => b.qualifyRate! - a.qualifyRate!);
  if (measured.length && measured[0].qualifyRate! > 0) {
    return { code: measured[0].code, reason: `${measured[0].name} has the best result so far: ${measured[0].qualifyRate}% of researched agencies qualified.` };
  }
  if (measured.length) return { code: 'GB', reason: 'No country has produced a qualified agency yet, so there is nothing to rank by. The plan is the UK first, largest cities first.' };
  return { code: 'GB', reason: 'Nothing is measured yet. The plan is to start with the UK, largest cities first.' };
}
