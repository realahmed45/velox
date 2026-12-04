import { connectDb } from '@velox/core/db';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Render health check: the web service is healthy when it can reach MongoDB.
export async function GET() {
  try {
    const mongoose = await connectDb();
    await mongoose.connection.db?.admin().ping();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
