import { NextResponse } from 'next/server';
import { processWebhookEvent } from '@velox/core/billing';
import { prisma } from '@velox/core/db';
import { parseCreemEvent, storeWebhookEvent, verifyCreemSignature } from '@velox/core/creem';

export const dynamic = 'force-dynamic';

// Creem calls this for every billing event: check the signature, store the event once, change the plan.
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

  // A repeat delivery of an event we already handled changes nothing.
  // A repeat of one whose handling failed earlier is handled again.
  const isNew = await storeWebhookEvent(event);
  if (!isNew) {
    const stored = await prisma.webhookEvent.findUnique({ where: { eventId: event.id } });
    if (stored?.processedAt) return NextResponse.json({ received: true, duplicate: true });
  }

  try {
    await processWebhookEvent(event);
  } catch (err) {
    // The error is saved with the event (see /admin). Answering 500 makes Creem deliver it again later.
    console.error('[creem] handling failed:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'handling failed' }, { status: 500 });
  }
  return NextResponse.json({ received: true, duplicate: !isNew });
}
