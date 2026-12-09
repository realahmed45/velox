import Link from 'next/link';
import { Prose } from '@/components/SiteChrome';

export const metadata = { title: 'Terms of service' };
const CONTACT = process.env.CONTACT_EMAIL || 'hello@velox.click';

export default function TermsPage() {
  return (
    <Prose title="Terms of service">
      <p>These terms apply when you use VELOX (velox.click). By creating an account you agree to them.</p>
      <h2>What VELOX is</h2>
      <p>
        VELOX finds public information about local businesses (business listings and the businesses&apos; own websites) and shows it to you in a table that you can filter and export.
        VELOX does not send email or messages for you.
      </p>
      <h2>What you may not do</h2>
      <ul>
        <li>Send spam. Do not use exports for bulk unsolicited messages, or in any way that breaks the marketing, privacy or anti-spam laws that apply to you or to the people you contact.</li>
        <li>Resell or republish the data as your own database or directory.</li>
        <li>Share your account, get around plan limits, or use automated tools against VELOX other than the API on plans that include it.</li>
        <li>Use the data to harass anyone, to discriminate, or for anything illegal.</li>
      </ul>
      <p>You are responsible for how you use the leads. We may suspend an account that breaks these rules.</p>
      <h2>Plans, payment and cancelling</h2>
      <ul>
        <li>Paid plans are billed in advance, monthly or yearly, through our payment provider Creem. The lifetime deal is paid once.</li>
        <li>Each plan has limits (searches a day, leads a month). They are shown on the pricing and billing pages.</li>
        <li>You can cancel any time on the billing page. The plan stays until the end of the period you paid for. Your data is kept and the account returns to the free plan.</li>
      </ul>
      <h2>The data</h2>
      <p>
        The information comes from public sources and can be incomplete, out of date or wrong. Flags such as &quot;runs Meta ads&quot; and &quot;site speed&quot; are estimates. We give no
        guarantee that a lead is accurate or will answer.
      </p>
      <h2>Businesses that want to be removed</h2>
      <p>
        Any business can ask to be hidden on the <Link href="/remove-my-business">Remove my business</Link> page. Hidden businesses disappear from your searches and later exports.
      </p>
      <h2>Liability</h2>
      <p>VELOX is provided as it is. To the extent the law allows, our liability is limited to the amount you paid us in the three months before the claim.</p>
      <h2>Changes and contact</h2>
      <p>
        We may update these terms and will show the new date here. Questions: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
      <p className="text-sm text-muted-foreground">Last updated: 9 December 2026.</p>
    </Prose>
  );
}
