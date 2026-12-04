import { connectDb } from '@velox/core/db';
import { RateLimitError } from '@velox/core/public';
import { NextResponse, type NextRequest } from 'next/server';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const ok = <T>(data: T, init?: ResponseInit) => NextResponse.json(data, init);
export const fail = (status: number, error: string, extra?: Record<string, unknown>) => NextResponse.json({ error, ...extra }, { status });

/** Best-effort client IP behind Render / Cloudflare. */
export function clientIp(req: NextRequest | Request): string {
  const h = req.headers;
  return h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? h.get('x-real-ip') ?? '0.0.0.0';
}

/** Parses and validates a JSON body with zod (every API route validates its input). */
export async function body<S extends ZodTypeAny>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, 'Invalid JSON body');
  }
  return schema.parse(raw);
}

export function query<S extends ZodTypeAny>(req: Request, schema: S): z.infer<S> {
  return schema.parse(Object.fromEntries(new URL(req.url).searchParams));
}

type Ctx<P> = { params: Promise<P> };

/**
 * Wraps a route handler: connects to Mongo, converts thrown errors into JSON responses,
 * and logs unexpected failures (without request bodies, which may contain secrets).
 */
export function route<P = Record<string, string>>(fn: (req: NextRequest, params: P) => Promise<Response | unknown>) {
  return async (req: NextRequest, ctx: Ctx<P>): Promise<Response> => {
    try {
      await connectDb();
      const out = await fn(req, await ctx.params);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (err) {
      if (err instanceof ZodError) {
        return fail(400, err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '));
      }
      if (err instanceof ApiError) return fail(err.status, err.message);
      if (err instanceof RateLimitError) return fail(429, err.message);
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} failed:`, err instanceof Error ? err.stack ?? err.message : err);
      return fail(500, 'Something went wrong. Please try again.');
    }
  };
}

/** Plain-JSON copy of Mongoose lean docs (ObjectId → string, Date → ISO) for passing to client components. */
export const plain = <T>(v: T): any => JSON.parse(JSON.stringify(v));
