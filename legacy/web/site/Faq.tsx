import type { FaqItem } from './content';
import { JsonLd } from './JsonLd';

/** Accessible FAQ (native details/summary) with FAQPage structured data. */
export function Faq({ items }: { items: FaqItem[] }) {
  return (
    <div>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: items.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })),
        }}
      />
      <div className="divide-y divide-ink-600 border-y border-ink-600">
        {items.map((i) => (
          <details key={i.q} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-lg font-bold [&::-webkit-details-marker]:hidden">
              {i.q}
              <span aria-hidden="true" className="text-2xl font-normal text-gold transition-transform group-open:rotate-45">+</span>
            </summary>
            <p className="max-w-3xl pb-6 leading-relaxed text-bone-muted">{i.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
