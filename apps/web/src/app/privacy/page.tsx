import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy' };

const CONTACT = process.env.CONTACT_EMAIL || process.env.ADMIN_EMAIL || '';
const ADDRESS = process.env.BUSINESS_POSTAL_ADDRESS || '';

/** Plain-language privacy notice for people we email. Not legal advice: have it checked before relying on it. */
export default function PrivacyPage() {
  const h = 'mt-8 text-lg font-bold text-bone';
  return (
    <main className="mx-auto max-w-2xl p-6 py-12 text-sm leading-relaxed text-bone-muted">
      <p className="mb-6 text-lg font-extrabold tracking-[0.3em] text-gold">VELOX</p>
      <h1 className="text-3xl text-bone">Privacy notice</h1>
      <p className="mt-4">
        VELOX is a one-person agency run by Ahmed. We help marketing agencies replace per-seat software with open-source software that we host and maintain. This notice explains what we hold about the companies and people we contact, and how to
        stop us contacting you.
      </p>

      <h2 className={h}>What we hold</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Your company&rsquo;s name, website, city and phone number, from Google Maps listings or public agency directories.</li>
        <li>A business email address that your company publishes on its own website. We never guess addresses and we do not use personal addresses.</li>
        <li>Names and job titles shown on your company&rsquo;s public team page.</li>
        <li>What can be seen from outside about the software your company uses: public DNS records and the third-party scripts your website loads.</li>
        <li>An estimate of software costs that we work out from that information and vendors&rsquo; public list prices.</li>
        <li>The emails we sent you and any reply you sent us.</li>
      </ul>

      <h2 className={h}>Why, and on what basis</h2>
      <p className="mt-2">
        We use this to send your company a relevant business offer, at most three short emails. Under UK and EU data protection law we rely on legitimate interest: business-to-business contact about a service relevant to your company, using
        information your company has made public, with a simple way to say no.
      </p>

      <h2 className={h}>How to stop it</h2>
      <p className="mt-2">
        Every email has an unsubscribe link, and replying &ldquo;no&rdquo; does the same. Either one removes your address and your whole company from our list permanently. We keep only the address and domain on a do-not-contact list so that we
        never email you again.
      </p>

      <h2 className={h}>Who sees it</h2>
      <p className="mt-2">
        We do not sell or share this information. It is stored in our own database, and emails are sent through Google Mail. Text from your company&rsquo;s public web pages is processed by Google&rsquo;s Gemini service to read team sizes and to
        help write emails.
      </p>

      <h2 className={h}>How long</h2>
      <p className="mt-2">We keep the research only for as long as it is useful for this outreach, and we delete it when you ask. Do-not-contact entries are kept so that the opt-out keeps working.</p>

      <h2 className={h}>Your rights</h2>
      <p className="mt-2">
        You can ask for a copy of what we hold about you, ask us to correct or delete it, or object to our using it.{' '}
        {CONTACT ? (
          <>
            Write to{' '}
            <a className="text-gold underline" href={`mailto:${CONTACT}`}>
              {CONTACT}
            </a>
            .
          </>
        ) : (
          <>Reply to any email from us.</>
        )}{' '}
        If you are in the UK or the EU you can also complain to your data protection authority.
      </p>
      {ADDRESS && <p className="mt-8 text-xs text-bone-dim">VELOX · {ADDRESS}</p>}
    </main>
  );
}
