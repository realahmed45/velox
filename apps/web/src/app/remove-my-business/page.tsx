import { redirect } from 'next/navigation';
import { prisma } from '@velox/core/db';
import { Prose } from '@/components/SiteChrome';
import { Input, Label } from '@/components/ui/basics';
import { Button } from '@/components/ui/button';

export const metadata = { title: 'Remove my business' };

async function send(formData: FormData) {
  'use server';
  const text = (name: string, max: number) => String(formData.get(name) ?? '').trim().slice(0, max);
  const businessName = text('businessName', 200);
  const email = text('email', 200).toLowerCase();
  // "company" is a hidden field people never see; only robots fill it in.
  if (text('company', 50) || businessName.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect('/remove-my-business?sent=0');
  const recent = await prisma.removalRequest.count({ where: { email, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
  if (recent < 5) await prisma.removalRequest.create({ data: { businessName, email, link: text('link', 500) || null, note: text('note', 1000) || null } });
  redirect('/remove-my-business?sent=1');
}

export default async function RemovePage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <Prose title="Remove my business">
      <p>
        VELOX lists public information about businesses: what is on Google Maps and on the business&apos;s own website. If you own or represent a business and do not want it shown, tell us
        here. We hide it within 48 hours, and it stays hidden.
      </p>
      {sent === '1' ? (
        <p role="status" className="rounded-md bg-emerald-50 p-4 text-emerald-800">
          Thank you. We received your request and will hide the business within 48 hours.
        </p>
      ) : (
        <form action={send} className="space-y-4 rounded-lg border bg-card p-5">
          {sent === '0' && (
            <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
              Please enter the business name and a valid email address.
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="businessName">Business name</Label>
            <Input id="businessName" name="businessName" required minLength={2} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="link">Website or Google Maps link of the business</Label>
            <Input id="link" name="link" type="url" placeholder="https://…" maxLength={500} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Your email (so we can confirm it is done)</Label>
            <Input id="email" name="email" type="email" required maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="note">Anything else we should know (optional)</Label>
            <Input id="note" name="note" maxLength={1000} />
          </div>
          <div className="hidden" aria-hidden>
            <label>
              Company <input name="company" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <Button type="submit">Send request</Button>
        </form>
      )}
    </Prose>
  );
}
