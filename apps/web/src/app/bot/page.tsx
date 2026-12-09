import Link from 'next/link';
import { Prose } from '@/components/SiteChrome';

export const metadata = { title: 'Our crawler (VELOXBot)' };

export default function BotPage() {
  return (
    <Prose title="VELOXBot">
      <p>
        VELOXBot is the program VELOX uses to read the public website of a business that appears in a search. It identifies itself with a user agent that contains{' '}
        <code>VELOXBot/1.0</code> and a link to this page.
      </p>
      <h2>What it does</h2>
      <ul>
        <li>Reads the home page and, at most, one contact page.</li>
        <li>Looks for business contact details shown publicly (email, WhatsApp link, social profiles) and basic facts about the site.</li>
        <li>Waits more than a second between two requests to the same site, and visits a site again after 30 days at the earliest.</li>
        <li>Does not log in, fill in forms or read anything that is not public.</li>
      </ul>
      <h2>How to stop it</h2>
      <p>
        VELOXBot follows <code>robots.txt</code>. To keep it away from your whole site, add:
      </p>
      <pre className="rounded-md bg-secondary p-3 text-sm">{`User-agent: VELOXBot\nDisallow: /`}</pre>
      <p>
        To remove a business from VELOX completely, use the <Link href="/remove-my-business">Remove my business</Link> page.
      </p>
    </Prose>
  );
}
