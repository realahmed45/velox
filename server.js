// Start file for hosts that run "node server.js" (Render's default start command).
// It brings the database up to date, then starts the website and the worker together.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

if (!process.env.DATABASE_URL) {
  console.error('[server] DATABASE_URL is not set. Add it in the host settings (see .env.example).');
  process.exit(1);
}

const prisma = path.join(__dirname, 'node_modules', 'prisma', 'build', 'index.js');
const schema = path.join(__dirname, 'packages', 'core', 'prisma', 'schema.prisma');
const migrated = spawnSync(process.execPath, [prisma, 'migrate', 'deploy', '--schema', schema], { stdio: 'inherit' });
if (migrated.status !== 0) {
  console.error('[server] Updating the database failed. Check DATABASE_URL.');
  process.exit(1);
}

import('./scripts/start-all.mjs');
