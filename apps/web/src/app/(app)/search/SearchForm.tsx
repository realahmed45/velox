'use client';

import { useActionState } from 'react';
import { UpgradeCard } from '@/components/UpgradeCard';
import { Input, Label } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { runSearch, type SearchState } from './actions';

const NICHES = ['dentists', 'plumbers', 'restaurants', 'gyms', 'salons', 'real estate agents', 'lawyers', 'accountants', 'car repair', 'clinics', 'hotels', 'roofers', 'electricians', 'spas', 'cafes', 'physiotherapists', 'vets', 'cleaning services'];
const CITIES = ['Dubai', 'London', 'Manchester', 'New York', 'Los Angeles', 'Toronto', 'Sydney', 'Karachi', 'Lahore', 'Riyadh', 'Doha', 'Singapore', 'Berlin', 'Paris', 'Chicago', 'Houston', 'Miami', 'Melbourne'];

export function SearchForm() {
  const [state, action, pending] = useActionState<SearchState, FormData>(runSearch, null);
  return (
    <div className="space-y-4">
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="niche">Niche</Label>
          <Input id="niche" name="niche" list="niches" placeholder="dentists" required minLength={2} maxLength={80} />
          <datalist id="niches">
            {NICHES.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="city">City</Label>
          <Input id="city" name="city" list="cities" placeholder="Dubai" required minLength={2} maxLength={80} />
          <datalist id="cities">
            {CITIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Starting…' : 'Find leads'}
        </Button>
      </form>

      {state?.kind === 'blocked' && <UpgradeCard message={state.message} upgradeTo={state.upgradeTo} />}
      {state?.kind === 'error' && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {state.message}
        </p>
      )}
    </div>
  );
}
