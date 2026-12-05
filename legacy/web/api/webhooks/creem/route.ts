import { connectDb } from '@velox/core/db';
import { handleCreemEvent } from '@velox/core/delivery/clients';
import { verifyWebhookSignature } from '@velox/core/delivery/creem';
import { env } from '@velox/core/env';
import { RateLimit } from '@velox/core/models';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const eventSchema = z.object({ id: z.string().min(1).max(200), eventType: z.string().min(1).max(100), object: z.record(z.any()).optional() }).passthrough();

const KEEP_MS = 3 * 864e5;

export async function POST(req: NextRequest) {
  if (!env('CREEM_WEBHOOK_SECRET')) {
    console.error('[creem webhook] CREEM_WEBHOOK_SECRET is not set');
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }
  const raw = await req.text(); // signature is computed over the raw body
  if (!verifyWebhookSignature(raw, req.headers.get('creem-signature'))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }
  let event: z.infer<typeof eventSchema>;
  try {
    event = eventSchema.parse(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  try {
    await connectDb();
    const key = `creem:${event.id}`;
    // Idempotency: Creem retries keep the same event id. The key is recorded only after success,
    // so a failed attempt can be retried.
    if (await RateLimit.exists({ key })) return NextResponse.json({ ok: true, duplicate: true });
    const summary = await handleCreemEvent(event as Parameters<typeof handleCreemEvent>[0]);
    await RateLimit.updateOne({ key }, { $setOnInsert: { key, count: 1, expiresAt: new Date(Date.now() + KEEP_MS) } }, { upsert: true });
    console.log(`[creem webhook] ${event.id} ${summary}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(`[creem webhook] ${event.id} ${event.eventType} failed:`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Handler failed' }, { status: 500 }); // Creem will retry
  }
}
