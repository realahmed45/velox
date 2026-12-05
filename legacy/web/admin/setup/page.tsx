import { PageHeader } from '@/components/admin/parts';
import { SetupCheck } from '@/components/admin/SetupCheck';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Setup check' };

export default async function SetupPage() {
  await adminOrRedirect();
  return (
    <>
      <PageHeader title="Setup check" sub="Run this after adding or changing environment variables. Green means the service really answered." />
      <SetupCheck />
    </>
  );
}
