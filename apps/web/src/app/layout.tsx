import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'VELOX: find local business leads in seconds', template: '%s · VELOX' },
  description:
    'Type a niche and a city, get a table of local businesses with contact details and sales flags. Flat monthly price, no per-lead credits.',
  metadataBase: new URL(process.env.APP_URL || 'http://localhost:3000'),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
