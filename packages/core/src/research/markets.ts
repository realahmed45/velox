// The countries and cities a campaign can target (briefing: UK, US, EU and UAE; UK first).
// The order of cities is a starting guess at where most agencies are, from general knowledge, NOT measured data.
// The numbers that matter (found, researched, qualified) are measured by this system and shown on the Campaigns page.

export interface Market {
  code: string;
  name: string;
  /** Used in the Places search text, e.g. "marketing agency in Leeds, UK". */
  searchName: string;
  region: 'UK' | 'US' | 'EU' | 'UAE';
  cities: Array<{ name: string; timezone: string }>;
}

const tz = (timezone: string, ...names: string[]) => names.map((name) => ({ name, timezone }));

export const MARKETS: Market[] = [
  {
    code: 'GB',
    name: 'United Kingdom',
    searchName: 'UK',
    region: 'UK',
    cities: tz('Europe/London', 'London', 'Manchester', 'Leeds', 'Birmingham', 'Bristol', 'Edinburgh', 'Glasgow', 'Brighton', 'Liverpool', 'Newcastle upon Tyne', 'Nottingham', 'Sheffield', 'Cardiff', 'Belfast', 'Leicester', 'Reading', 'Cambridge', 'Oxford', 'Norwich', 'Southampton'),
  },
  {
    code: 'US',
    name: 'United States',
    searchName: 'USA',
    region: 'US',
    cities: [
      ...tz('America/New_York', 'New York', 'Boston', 'Atlanta', 'Miami', 'Philadelphia', 'Washington DC', 'Charlotte', 'Tampa'),
      ...tz('America/Chicago', 'Chicago', 'Austin', 'Dallas', 'Houston', 'Minneapolis', 'Nashville'),
      ...tz('America/Denver', 'Denver', 'Salt Lake City'),
      ...tz('America/Los_Angeles', 'Los Angeles', 'San Francisco', 'San Diego', 'Seattle', 'Portland'),
    ],
  },
  { code: 'AE', name: 'United Arab Emirates', searchName: 'UAE', region: 'UAE', cities: tz('Asia/Dubai', 'Dubai', 'Abu Dhabi', 'Sharjah') },
  { code: 'IE', name: 'Ireland', searchName: 'Ireland', region: 'EU', cities: tz('Europe/Dublin', 'Dublin', 'Cork', 'Galway') },
  { code: 'NL', name: 'Netherlands', searchName: 'Netherlands', region: 'EU', cities: tz('Europe/Amsterdam', 'Amsterdam', 'Rotterdam', 'Utrecht', 'The Hague', 'Eindhoven') },
  { code: 'DE', name: 'Germany', searchName: 'Germany', region: 'EU', cities: tz('Europe/Berlin', 'Berlin', 'Hamburg', 'Munich', 'Cologne', 'Frankfurt', 'Düsseldorf', 'Stuttgart') },
  { code: 'FR', name: 'France', searchName: 'France', region: 'EU', cities: tz('Europe/Paris', 'Paris', 'Lyon', 'Marseille', 'Bordeaux', 'Lille') },
  { code: 'ES', name: 'Spain', searchName: 'Spain', region: 'EU', cities: tz('Europe/Madrid', 'Madrid', 'Barcelona', 'Valencia') },
  { code: 'SE', name: 'Sweden', searchName: 'Sweden', region: 'EU', cities: tz('Europe/Stockholm', 'Stockholm', 'Gothenburg', 'Malmö') },
  { code: 'DK', name: 'Denmark', searchName: 'Denmark', region: 'EU', cities: tz('Europe/Copenhagen', 'Copenhagen', 'Aarhus') },
  { code: 'BE', name: 'Belgium', searchName: 'Belgium', region: 'EU', cities: tz('Europe/Brussels', 'Brussels', 'Antwerp', 'Ghent') },
];

export const marketByCode = (code: string) => MARKETS.find((m) => m.code === code.toUpperCase());

/** Accepts a code or a name written loosely ("UK", "united kingdom", "England", "USA"). */
export function findMarket(input: string): Market | undefined {
  const s = (input ?? '').trim().toLowerCase();
  if (!s) return undefined;
  if (/^(uk|gb|great britain|england|scotland|wales|northern ireland|united kingdom)$/.test(s)) return marketByCode('GB');
  if (/^(us|usa|united states|united states of america|america)$/.test(s)) return marketByCode('US');
  if (/^(uae|ae|united arab emirates|dubai)$/.test(s)) return marketByCode('AE');
  return MARKETS.find((m) => m.code.toLowerCase() === s || m.name.toLowerCase() === s || m.searchName.toLowerCase() === s);
}

export function timezoneFor(countryCode: string, city: string): string {
  const market = marketByCode(countryCode);
  if (!market) return '';
  return market.cities.find((c) => c.name.toLowerCase() === (city ?? '').toLowerCase())?.timezone ?? market.cities[0].timezone;
}
