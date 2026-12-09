// Creem.io webhooks. Checked against docs.creem.io on 2026-12-09:
// the "creem-signature" header is the hex HMAC-SHA256 of the raw request body, keyed with the webhook secret.
// An event looks like { id: "evt_...", eventType: "checkout.completed", created_at: <ms>, object: {...} }.
// Creem retries a failed delivery with the same event id, so storing by id makes handling safe to repeat.
import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './db';

export function verifyCreemSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const given = Buffer.from(signature.trim().toLowerCase());
  const want = Buffer.from(expected);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
}

export interface CreemEvent {
  id: string;
  eventType: string;
  created_at?: number;
  object?: Record<string, unknown>;
}

export function parseCreemEvent(rawBody: string): CreemEvent | null {
  try {
    const data = JSON.parse(rawBody) as Partial<CreemEvent>;
    if (typeof data?.id !== 'string' || typeof data?.eventType !== 'string') return null;
    return data as CreemEvent;
  } catch {
    return null;
  }
}

/** Stores the event once. Returns false when this event id was already stored (a retry). */
export async function storeWebhookEvent(event: CreemEvent): Promise<boolean> {
  try {
    await prisma.webhookEvent.create({
      data: { eventId: event.id, type: event.eventType, payload: event as unknown as Prisma.InputJsonObject },
    });
    return true;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
    throw err;
  }
}
