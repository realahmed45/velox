import { FOUNDING_OFFER, NO_CONTRACT_TEXT, PLAN_ORDER, PLANS, type PaidPlanId } from '@velox/core/config/pricing';
import Link from 'next/link';
import { CheckoutButton } from './CheckoutButton';

export function FoundingBanner({ className = '' }: { className?: string }) {
  if (!FOUNDING_OFFER.enabled) return null;
  return (
    <p className={`border border-gold bg-ink-800 px-5 py-3 text-center text-sm font-semibold text-gold ${className}`}>{FOUNDING_OFFER.text}</p>
  );
}

export function PricingCards() {
  return (
    <div>
      <FoundingBanner className="mb-8" />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {PLAN_ORDER.map((id) => {
          const plan = PLANS[id];
          return (
            <article key={id} className={`${plan.highlighted ? 'card-gold' : 'card'} flex flex-col`}>
              <header>
                <h3 className="text-lg">{plan.name}</h3>
                <p className="mt-3 flex items-baseline gap-2">
                  <span className="text-4xl font-extrabold text-bone">${plan.priceUsd}</span>
                  <span className="text-sm text-bone-muted">{plan.interval === 'month' ? 'per month' : plan.interval === 'one-time' ? 'one-time' : 'free'}</span>
                </p>
                <p className="mt-3 text-sm text-bone-muted">{plan.tagline}</p>
              </header>
              <ul className="my-6 flex-1 space-y-3 text-sm">
                {plan.features.map((f) => (
                  <li key={f} className="flex gap-3">
                    <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 bg-gold" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {id === 'free' ? (
                <Link href="/scan" className="btn-outline w-full">
                  {plan.cta}
                </Link>
              ) : (
                <CheckoutButton plan={id as PaidPlanId} label={plan.cta} className={plan.highlighted ? 'btn-gold w-full' : 'btn-outline w-full'} />
              )}
            </article>
          );
        })}
      </div>
      <p className="mt-6 text-center text-sm text-bone-muted">{NO_CONTRACT_TEXT}</p>
    </div>
  );
}
