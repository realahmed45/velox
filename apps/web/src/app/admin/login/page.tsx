import { redirect } from 'next/navigation';
import { getAdminSession } from '@/lib/auth';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

export default async function AdminLoginPage() {
  if (await getAdminSession()) redirect('/admin');
  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <div className="card w-full max-w-sm">
        <p className="mb-1 text-xl font-extrabold tracking-[0.3em] text-gold">VELOX</p>
        <h1 className="mb-6 text-lg text-bone-muted">Admin sign in</h1>
        <LoginForm />
      </div>
    </main>
  );
}
