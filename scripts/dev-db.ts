// Local throwaway MongoDB for development (no Atlas needed): npm run dev:db
// Data lives in ./tmp-smoke/dev-db and survives restarts. Connection: mongodb://127.0.0.1:27027/velox
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';

async function main() {
  const dbPath = path.resolve('tmp-smoke', 'dev-db');
  fs.mkdirSync(dbPath, { recursive: true });
  const mongo = await MongoMemoryServer.create({ instance: { port: 27027, dbPath, storageEngine: 'wiredTiger' } });
  console.log(`Dev MongoDB running. Set MONGODB_URI=${mongo.getUri('velox')}`);
  const stop = async () => {
    await mongo.stop({ doCleanup: false });
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
