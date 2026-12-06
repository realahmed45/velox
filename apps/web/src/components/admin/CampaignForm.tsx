'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export interface MarketOption {
  code: string;
  name: string;
  /** Short measured summary shown next to the country, e.g. "42 researched, 31% qualified". */
  summary: string;
  cities: Array<{ name: string; note: string; searched: boolean }>;
}

/** Pick a country, tick its cities, start. Autopilot then works through the cities in the order shown. */
export function CampaignForm({ markets, recommended }: { markets: MarketOption[]; recommended: string }) {
  const router = useRouter();
  const firstCities = (code: string) =>
    (markets.find((m) => m.code === code)?.cities ?? [])
      .filter((c) => !c.searched)
      .slice(0, 6)
      .map((c) => c.name);
  const [country, setCountry] = useState(recommended);
  const [cities, setCities] = useState<string[]>(firstCities(recommended));
  const [queries, setQueries] = useState('marketing agency, digital agency');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const market = markets.find((m) => m.code === country);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      // Keep the order of the list, not the order of ticking.
      const ordered = (market?.cities ?? []).map((c) => c.name).filter((c) => cities.includes(c));
      await api('/api/admin/campaigns', { body: { country, cities: ordered, queries: queries.split(',').map((q) => q.trim()).filter(Boolean) } });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the campaign');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="campaign-country">
            Country
          </label>
          <select
            id="campaign-country"
            className="select"
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              setCities(firstCities(e.target.value));
            }}
          >
            {markets.map((m) => (
              <option key={m.code} value={m.code}>
                {m.name}
                {m.summary ? ` (${m.summary})` : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="campaign-queries">
            Search phrases (comma separated)
          </label>
          <input id="campaign-queries" className="input" value={queries} onChange={(e) => setQueries(e.target.value)} />
        </div>
      </div>
      <div>
        <p className="label">Cities, searched in this order</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 md:grid-cols-4">
          {(market?.cities ?? []).map((c) => (
            <label key={c.name} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[#c5a358]"
                checked={cities.includes(c.name)}
                onChange={(e) => setCities(e.target.checked ? [...cities, c.name] : cities.filter((x) => x !== c.name))}
              />
              <span>
                {c.name}
                {c.note && <span className="block text-xs text-bone-dim">{c.note}</span>}
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-gold btn-sm" disabled={busy || !cities.length} onClick={submit}>
          {busy ? 'Starting…' : `Start campaign (${cities.length} ${cities.length === 1 ? 'city' : 'cities'})`}
        </button>
        {error && <span className="text-sm text-bad">{error}</span>}
      </div>
    </div>
  );
}
