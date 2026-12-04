import mongoose from 'mongoose';
import { requireEnv } from './env';

type Cache = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const g = globalThis as unknown as { __veloxMongo?: Cache };
const cache: Cache = g.__veloxMongo ?? (g.__veloxMongo = { conn: null, promise: null });

/** Connects once per process (safe across Next.js hot reloads). */
export async function connectDb(): Promise<typeof mongoose> {
  if (cache.conn) return cache.conn;
  if (!cache.promise) {
    mongoose.set('strictQuery', true);
    cache.promise = mongoose
      .connect(requireEnv('MONGODB_URI'), { serverSelectionTimeoutMS: 10_000, maxPoolSize: 10 })
      .catch((err) => {
        cache.promise = null;
        throw err;
      });
  }
  cache.conn = await cache.promise;
  return cache.conn;
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  cache.conn = null;
  cache.promise = null;
}
