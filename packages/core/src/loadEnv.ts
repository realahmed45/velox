import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

/** Loads the repo-root .env (walking up from cwd) without overriding real env vars. No "$" expansion. */
export function loadRootEnv(): void {
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    const file = path.join(dir, '.env');
    if (fs.existsSync(file)) {
      dotenv.config({ path: file });
      return;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

