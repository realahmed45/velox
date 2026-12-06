import mongoose from 'mongoose';
import { requireEnv } from './env';

// The connection promise is kept on the mongoose instance itself, not in a separate global.
// Next.js can load more than one copy of mongoose (one for pages, one for API routes); each copy has its own
// models, so each copy must be connected. A shared global would wrongly report "connected" for the other copy.
type WithPromise = typeof mongoose & { __veloxConnect?: Promise<typeof mongoose> | null };
const m = mongoose as WithPromise;

/** Connects once per mongoose instance (safe across Next.js hot reloads). */
export async function connectDb(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return mongoose;
  if (!m.__veloxConnect) {
    mongoose.set('strictQuery', true);
    m.__veloxConnect = mongoose.connect(requireEnv('MONGODB_URI'), { serverSelectionTimeoutMS: 10_000, maxPoolSize: 10 }).catch((err) => {
      m.__veloxConnect = null;
      throw err;
    });
  }
  return m.__veloxConnect;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  m.__veloxConnect = null;
}
