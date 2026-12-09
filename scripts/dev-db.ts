// Local Postgres for development, no install needed: npm run dev:db
// Data lives in ./.devdb and survives restarts.
// Connection: DATABASE_URL=postgresql://velox:velox@localhost:5433/velox
import fs from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.DEV_DB_PORT ?? 5433);
const dir = path.resolve(process.env.DEV_DB_DIR ?? '.devdb');

async function main() {
  const isNew = !fs.existsSync(path.join(dir, 'PG_VERSION'));
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: 'velox',
    password: 'velox',
    port,
    persistent: true,
    // UTF-8 like the hosted database, so business names in any language can be stored.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
    onError: (e) => console.error(e),
  });
  if (isNew) await pg.initialise();
  await pg.start();
  if (isNew) await pg.createDatabase('velox');
  console.log(`Dev Postgres running. DATABASE_URL=postgresql://velox:velox@localhost:${port}/velox`);

  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
