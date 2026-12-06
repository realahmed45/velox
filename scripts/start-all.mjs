// npm run start:all — one service that runs everything: the website and dashboard (on PORT) and the worker.
// If either part stops, the whole service exits so the host restarts it.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// The website owns PORT. The worker must not open its own health port on the same number.
const workerEnv = { ...process.env };
delete workerEnv.PORT;

const parts = [
  { name: 'web', args: ['run', 'start:web'], env: process.env },
  { name: 'worker', args: ['run', 'start:worker'], env: workerEnv },
];

let stopping = false;
const children = parts.map(({ name, args, env }) => {
  const child = spawn(npm, args, { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' });
  child.on('exit', (code) => {
    if (stopping) return;
    console.error(`[start-all] ${name} stopped (exit ${code}). Stopping the service so it is restarted.`);
    stop(code || 1);
  });
  return child;
});

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  // Give the worker time to finish its running jobs (it waits up to 25 seconds).
  setTimeout(() => process.exit(code), 28_000).unref();
  let left = children.length;
  for (const c of children) c.on('exit', () => --left === 0 && process.exit(code));
}
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));
