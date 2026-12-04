import { connectDb } from '@velox/core/db';
import { InboundReply } from '@velox/core/models';
import { AdminNav } from '@/components/admin/Nav';
import { adminOrRedirect } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const session = await adminOrRedirect();
  await connectDb();
  const unhandled = await InboundReply.countDocuments({ handled: false, classification: { $in: ['interested', 'question'] } });
  return (
    <div className="min-h-screen lg:flex">
      <AdminNav email={session.email} unhandled={unhandled} />
      <main className="min-w-0 flex-1 p-4 sm:p-8">{children}</main>
    </div>
  );
}
