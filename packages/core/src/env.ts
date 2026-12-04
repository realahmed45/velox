// Pure process.env helpers (safe to bundle anywhere). The .env file loader lives in loadEnv.ts.
export function env(name: string, fallback = ''): string {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v.trim();
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

export function envNumber(name: string, fallback: number): number {
  const v = Number(env(name));
  return Number.isFinite(v) && env(name) !== '' ? v : fallback;
}

export const appUrl = () => env('APP_URL', 'http://localhost:3000').replace(/\/+$/, '');
export const adminEmail = () => env('ADMIN_EMAIL');
export const adminTimezone = () => env('ADMIN_TIMEZONE', 'Asia/Karachi');
export const isMock = () => env('SCAN_MOCK') === '1';
