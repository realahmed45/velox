// Usage: npm run hash-password -- "your admin password"
import bcrypt from 'bcryptjs';

const password = process.argv[2];
if (!password || password.length < 10) {
  console.error('Usage: npm run hash-password -- "your admin password"   (at least 10 characters)');
  process.exit(1);
}
const hash = bcrypt.hashSync(password, 12);
console.log('\nPaste ONE of these as ADMIN_PASSWORD_HASH:\n');
console.log('  Raw bcrypt hash (fine on Render):');
console.log(`  ${hash}\n`);
console.log('  Base64 form (use this anywhere "$" characters get mangled):');
console.log(`  ${Buffer.from(hash).toString('base64')}\n`);
