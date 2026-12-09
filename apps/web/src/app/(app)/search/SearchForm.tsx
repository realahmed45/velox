'use client';

import { useActionState } from 'react';
import { UpgradeCard } from '@/components/UpgradeCard';
import { Input, Label } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';
import { runSearch, type SearchState } from './actions';

export function SearchForm() {
  const [state, action, pending] = useActionState<SearchState, FormData>(runSearch, null);
  return (
    <div className="space-y-4">
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="niche">Niche</Label>
          <Input id="niche" name="niche" placeholder="dentists" required minLength={2} maxLength={80} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="city">City</Label>
          <Input id="city" name="city" placeholder="Dubai" required minLength={2} maxLength={80} />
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
      {state?.kind === 'queued' && (
        <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
          Search started: {state.niche} in {state.city}. It appears in the list below.
        </p>
      )}
    </div>
  );
}
