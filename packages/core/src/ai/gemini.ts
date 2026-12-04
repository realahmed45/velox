import { estimateCost } from '../config/index';
import { requireEnv } from '../env';
import { fetchJson, withRetry } from '../scanner/http';

/** Calls the Gemini writer model and forces a JSON response. Returns parsed data + estimated cost. */
export async function geminiJson<T>(prompt: string, opts: { temperature?: number; timeoutMs?: number } = {}): Promise<{ data: T; costUsd: number }> {
  const model = requireEnv('GEMINI_WRITER_MODEL');
  const res = await withRetry(() =>
    fetchJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': requireEnv('GEMINI_API_KEY') },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: opts.temperature ?? 0.2 },
        }),
      },
      opts.timeoutMs ?? 30_000,
    ),
  );
  const text: string = (res?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('');
  const u = res?.usageMetadata ?? {};
  const costUsd = estimateCost('writer', u.promptTokenCount, (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0));
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try {
    return { data: JSON.parse(cleaned) as T, costUsd };
  } catch {
    throw new Error(`Gemini returned invalid JSON: ${cleaned.slice(0, 200)}`);
  }
}
