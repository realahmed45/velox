import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

const appUrl = process.env.APP_URL ?? 'https://velox.click';

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: { default: 'VELOX — Get your business recommended by AI', template: '%s | VELOX' },
  description:
    'Customers now ask ChatGPT, Gemini and Perplexity who to choose. VELOX makes sure the answer is you. Run a free AI visibility scan in 30 seconds.',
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
