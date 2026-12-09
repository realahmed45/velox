import Link from 'next/link';
import { Prose } from '@/components/SiteChrome';

export const metadata = { title: 'Privacy policy' };
const CONTACT = process.env.CONTACT_EMAIL || 'hello@velox.click';

export default function PrivacyPage() {
  return (
    <Prose title="Privacy policy">
      <p>This page explains what information VELOX (velox.click) holds and why.</p>
      <h2>If you have an account</h2>
      <ul>
        <li>Your email address (and name and picture if you sign in with Google), to let you sign in.</li>
        <li>Your searches, exports and plan, to run the service and apply plan limits.</li>
        <li>If you connect Google Sheets: a token that lets VELOX create spreadsheets in your Drive. VELOX can only see the spreadsheets it created. The token is stored encrypted.</li>
        <li>Webhook addresses you save are stored encrypted. An API key is stored only as a hash.</li>
        <li>Payments are handled by Creem. We receive your customer and subscription numbers from them, never your card details.</li>
      </ul>
      <h2>If you try a search without an account</h2>
      <p>We keep a scrambled (hashed) form of your IP address with the search, only to limit how many previews one visitor can run in a day.</p>
      <h2>Information about businesses</h2>
      <p>
        VELOX stores public business information: the listing on Google Maps (name, category, address, phone, website, rating) and what the business publishes on its own website
        (contact email, WhatsApp link, social profiles, technology used). We do not collect personal social media profiles. A business can ask to be hidden on the{' '}
        <Link href="/remove-my-business">Remove my business</Link> page; we do it within 48 hours.
      </p>
      <h2>Who else handles data</h2>
      <ul>
        <li>Our hosting and database providers store the data.</li>
        <li>Resend delivers sign-in emails.</li>
        <li>Google provides business listings and, if you choose it, sign-in and Sheets.</li>
        <li>Creem processes payments.</li>
      </ul>
      <p>We do not sell your account information.</p>
      <h2>Cookies</h2>
      <p>VELOX uses only the cookies needed to keep you signed in and to remember a referral link. There are no advertising cookies.</p>
      <h2>Your choices</h2>
      <p>
        You can ask for a copy of your account data or for your account to be deleted by writing to <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
      <p className="text-sm text-muted-foreground">Last updated: 9 December 2026.</p>
    </Prose>
  );
}
