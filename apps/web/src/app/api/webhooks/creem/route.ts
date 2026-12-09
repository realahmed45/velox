import { NextResponse } from 'next/server';
import { parseCreemEvent, storeWebhookEvent, verifyCreemSignature } from '@velox/core/creem';

export const dynamic = 'force-dynamic';

// Creem calls this for every billing event. Phase 1: check the signature and store the event once.
// Phase 3 adds the plan changes that each event causes.
export async function POST(req: Request) {
  const secret = process.env.CREEM_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'webhook secret not configured' }, { status: 503 });

  // The signature covers the exact bytes Creem sent, so read the body as text before parsing.
  const rawBody = await req.text();
  if (!verifyCreemSignature(rawBody, req.headers.get('creem-signature'), secret)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }
  const event = parseCreemEvent(rawBody);
  if (!event) return NextResponse.json({ error: 'unreadable event' }, { status: 400 });

  const isNew = await storeWebhookEvent(event);
  return NextResponse.json({ received: true, duplicate: !isNew });
}
