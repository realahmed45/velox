// Usage: npm run gen-secrets
import crypto from 'node:crypto';

console.log('\nAdd these to your environment (generate once, then never change ENCRYPTION_KEY):\n');
console.log(`SESSION_SECRET=${crypto.randomBytes(48).toString('base64url')}`);
console.log(`ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}\n`);
