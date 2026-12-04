import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load the repo-root .env for local dev (Render injects real env vars). No "$" expansion, so bcrypt hashes survive.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
dotenv.config({ path: path.join(root, '.env') });

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@velox/core'],
  serverExternalPackages: ['mongoose', 'nodemailer', 'imapflow', 'mailparser', 'bcryptjs', '@anthropic-ai/sdk'],
  outputFileTracingRoot: root,
  eslint: { ignoreDuringBuilds: true },
  env: {
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY ?? '',
    NEXT_PUBLIC_WHATSAPP_NUMBER: process.env.WHATSAPP_NUMBER ?? '923329945014',
    NEXT_PUBLIC_CONTACT_EMAIL: process.env.CONTACT_EMAIL ?? 'hello@velox.click',
    NEXT_PUBLIC_CAL_BOOKING_URL: process.env.CAL_BOOKING_URL ?? '',
    NEXT_PUBLIC_APP_URL: process.env.APP_URL ?? 'https://velox.click',
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/(admin|portal)/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
};

export default nextConfig;
