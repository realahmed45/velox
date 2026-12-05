import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ScanResult } from '@/components/site/ScanResult';

export const metadata: Metadata = {
  title: 'Your AI visibility scan',
  description: 'Your AI visibility score and the competitors AI recommends instead.',
  robots: { index: false, follow: false },
};

export default async function ScanResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();
  return (
    <section className="section">
      <div className="container-site">
        <ScanResult id={id} />
      </div>
    </section>
  );
}
