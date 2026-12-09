// Prints fresh secrets to paste into .env or the host's environment settings: npm run gen-secrets
import crypto from 'node:crypto';

console.log(`AUTH_SECRET=${crypto.randomBytes(32).toString('base64url')}`);
console.log(`ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}`);
