// One-off helper for local development: adds any missing local settings to .env without touching or
// printing what is already there. Run: node scripts/setup-env.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';

const file = '.env';
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const has = (name) => new RegExp(`^${name}=.+`, 'm').test(text);
const wanted = {
  DATABASE_URL: 'postgresql://velox:velox@localhost:5433/velox',
  AUTH_SECRET: crypto.randomBytes(32).toString('base64url'),
  ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  APP_URL: 'http://localhost:3000',
  CREEM_WEBHOOK_SECRET: `local_${crypto.randomBytes(16).toString('hex')}`,
};
const added = Object.entries(wanted).filter(([name]) => !has(name));
if (added.length) {
  fs.appendFileSync(file, `\n# Added for the lead finder (local development)\n${added.map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
}
console.log(added.length ? `Added: ${added.map(([k]) => k).join(', ')}` : 'Nothing to add.');
