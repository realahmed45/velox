import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

const appUrl = process.env.APP_URL ?? 'https://velox.click';

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: { default: 'VELOX', template: '%s | VELOX' },
  description: 'VELOX replaces per-seat agency software with open-source software that we host and maintain.',
  robots: { index: false, follow: false },
  openGraph: { type: 'website', siteName: 'VELOX', url: appUrl },
  twitter: { card: 'summary_large_image' },
  icons: { icon: '/favicon.ico', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#0e0e10', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
