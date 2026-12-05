'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/fetcher';

export interface OnboardingInitial {
  businessName: string;
  contactName: string;
  niche: string;
  locations: Array<{ city: string; address: string }>;
  services: string[];
  websiteUrl: string;
  cmsType: string;
  googleProfileAccess: boolean;
  customerQuestions: string[];
  knownCompetitors: string[];
  approvalContact: string;
  notes: string;
}

const CMS_OPTIONS = ['WordPress', 'Wix', 'Squarespace', 'Shopify', 'Webflow', 'Custom', 'Not sure'];
const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 10;

const pad = (xs: string[], n: number) => [...xs, ...Array(Math.max(0, n - xs.length)).fill('')];
const lines = (s: string) => s.split(/\n|,/).map((x) => x.trim()).filter(Boolean);

export default function OnboardingForm({
  initial,
  maxLocations,
  adminEmail,
  submitLabel = 'Submit onboarding',
}: {
  initial: OnboardingInitial;
  maxLocations: number;
  adminEmail: string;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [businessName, setBusinessName] = useState(initial.businessName);
  const [contactName, setContactName] = useState(initial.contactName);
  const [niche, setNiche] = useState(initial.niche);
  const [locations, setLocations] = useState(initial.locations.length ? initial.locations.slice(0, maxLocations) : [{ city: '', address: '' }]);
  const [services, setServices] = useState(initial.services.join('\n'));
  const [websiteUrl, setWebsiteUrl] = useState(initial.websiteUrl);
  const [cmsType, setCmsType] = useState(initial.cmsType || 'Not sure');
  const [googleProfileAccess, setGoogleProfileAccess] = useState(initial.googleProfileAccess);
  const [questions, setQuestions] = useState(pad(initial.customerQuestions, MIN_QUESTIONS));
  const [competitors, setCompetitors] = useState(initial.knownCompetitors.join('\n'));
  const [approvalContact, setApprovalContact] = useState(initial.approvalContact);
  const [notes, setNotes] = useState(initial.notes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const setLocation = (i: number, patch: Partial<{ city: string; address: string }>) =>
    setLocations((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const filled = questions.map((q) => q.trim()).filter(Boolean);
    if (filled.length < 3) {
      setError('Please add at least 3 questions your customers ask.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/portal/onboarding', {
        body: {
          businessName,
          contactName,
          niche,
          locations,
          services: lines(services),
          websiteUrl,
          cmsType,
          googleProfileAccess,
          customerQuestions: filled,
          knownCompetitors: lines(competitors),
          approvalContact,
          notes,
        },
      });
      setDone(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="eyebrow mb-4">Your business</legend>
        <div>
          <label className="label" htmlFor="ob-name">Business name</label>
          <input id="ob-name" className="input" required maxLength={150} value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ob-contact">Your name</label>
          <input id="ob-contact" className="input" maxLength={120} autoComplete="name" value={contactName} onChange={(e) => setContactName(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ob-niche">Service type</label>
          <input id="ob-niche" className="input" required maxLength={80} placeholder="e.g. dentist" value={niche} onChange={(e) => setNiche(e.target.value)} />
          <p className="mt-1.5 text-xs text-bone-dim">How a customer would describe you in one or two words.</p>
        </div>
        <div>
          <label className="label" htmlFor="ob-services">Main services</label>
          <textarea id="ob-services" className="textarea" placeholder={'One per line\ne.g. Teeth whitening'} value={services} onChange={(e) => setServices(e.target.value)} />
        </div>
      </fieldset>

      <fieldset>
        <legend className="eyebrow mb-4">{maxLocations > 1 ? `Locations (up to ${maxLocations})` : 'Location'}</legend>
        <div className="space-y-4">
          {locations.map((loc, i) => (
            <div key={i} className="grid gap-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
              <div>
                <label className="label" htmlFor={`ob-city-${i}`}>City</label>
                <input id={`ob-city-${i}`} className="input" required={i === 0} maxLength={100} value={loc.city} onChange={(e) => setLocation(i, { city: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor={`ob-address-${i}`}>Address</label>
                <input id={`ob-address-${i}`} className="input" maxLength={250} autoComplete="street-address" value={loc.address} onChange={(e) => setLocation(i, { address: e.target.value })} />
              </div>
              {i > 0 ? (
                <button type="button" className="btn-outline btn-sm sm:mb-1.5" onClick={() => setLocations((ls) => ls.filter((_, j) => j !== i))}>
                  Remove
                </button>
              ) : (
                <span className="hidden sm:block" />
              )}
            </div>
          ))}
        </div>
        {locations.length < maxLocations ? (
          <button type="button" className="btn-outline btn-sm mt-4" onClick={() => setLocations((ls) => [...ls, { city: '', address: '' }])}>
            Add another location
          </button>
        ) : null}
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="eyebrow mb-4">Website</legend>
        <div>
          <label className="label" htmlFor="ob-url">Website address</label>
          <input id="ob-url" className="input" required maxLength={300} inputMode="url" placeholder="yourbusiness.com" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ob-cms">What is it built on?</label>
          <select id="ob-cms" className="select" value={cmsType} onChange={(e) => setCmsType(e.target.value)}>
            {CMS_OPTIONS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </fieldset>

      <fieldset>
        <legend className="eyebrow mb-4">Google Business Profile</legend>
        <div className="border border-ink-600 bg-ink-900 p-4 text-sm text-bone-muted">
          <p>
            Add <strong className="break-all text-bone">{adminEmail || 'our team email'}</strong> as a <strong className="text-bone">Manager</strong> on your Google Business Profile:
          </p>
          <ol className="mt-3 list-decimal space-y-1 pl-5">
            <li>Search for your business name on Google while signed in as the profile owner.</li>
            <li>Open the three-dot menu, then Business Profile settings, then People and access.</li>
            <li>Choose Add, enter the email above, pick Manager, and send the invite.</li>
          </ol>
        </div>
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#c5a358]" checked={googleProfileAccess} onChange={(e) => setGoogleProfileAccess(e.target.checked)} />
          <span>I have sent the Manager invite. <span className="text-bone-dim">(You can also do this later.)</span></span>
        </label>
      </fieldset>

      <fieldset>
        <legend className="eyebrow mb-2">Questions your customers ask most</legend>
        <p className="mb-4 text-sm text-bone-muted">
          The real questions people ask before choosing you. We test these in AI tools every week. Add 5 to 10 (at least 3).
        </p>
        <div className="space-y-3">
          {questions.map((q, i) => (
            <div key={i}>
              <label className="sr-only" htmlFor={`ob-q-${i}`}>Question {i + 1}</label>
              <input
                id={`ob-q-${i}`}
                className="input"
                maxLength={300}
                placeholder={i === 0 ? 'e.g. How much does teeth whitening cost?' : `Question ${i + 1}`}
                value={q}
                onChange={(e) => setQuestions((qs) => qs.map((x, j) => (j === i ? e.target.value : x)))}
              />
            </div>
          ))}
        </div>
        {questions.length < MAX_QUESTIONS ? (
          <button type="button" className="btn-outline btn-sm mt-4" onClick={() => setQuestions((qs) => [...qs, ''])}>
            Add another question
          </button>
        ) : null}
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="eyebrow mb-4">Anything else</legend>
        <div>
          <label className="label" htmlFor="ob-competitors">Competitors you know of</label>
          <textarea id="ob-competitors" className="textarea" placeholder="One per line" value={competitors} onChange={(e) => setCompetitors(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="ob-approval">Who approves changes?</label>
          <input id="ob-approval" className="input" maxLength={200} placeholder="Name and email or phone" value={approvalContact} onChange={(e) => setApprovalContact(e.target.value)} />
          <label className="label mt-5" htmlFor="ob-notes">Notes for us</label>
          <textarea id="ob-notes" className="textarea" maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </fieldset>

      {error ? <p role="alert" className="border border-bad p-3 text-sm text-bad">{error}</p> : null}
      {done ? <p role="status" className="border border-ok p-3 text-sm text-ok">Saved. Thank you.</p> : null}
      <button type="submit" className="btn-gold w-full sm:w-auto" disabled={busy}>
        {busy ? 'Saving…' : submitLabel}
      </button>
    </form>
  );
}
