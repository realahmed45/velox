import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/basics';

export const metadata = { title: 'Check your email' };

export default function CheckEmail() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-secondary/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Check your email</CardTitle>
          <CardDescription>We sent you a sign-in link. It works once and expires in 24 hours.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/login" className="text-sm text-primary underline">
            Use a different email
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
