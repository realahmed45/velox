import { geminiJson } from '../ai/gemini';
import { isMock } from '../env';
import { normalizeDomain, type RecommendedItem } from './match';

const PROMPT = `You extract business recommendations from an AI assistant's answer.
Return JSON only: {"recommended":[{"name":string,"domain":string|null,"rank":number}]}
- Include only specific businesses that the answer recommends or lists.
- rank = order of appearance starting at 1.
- Do not invent businesses. If none, return {"recommended":[]}.
ANSWER:
"""{answerText}"""
CITATIONS: {citations}`;

function clean(items: unknown): RecommendedItem[] {
  if (!Array.isArray(items)) return [];
  const out: RecommendedItem[] = [];
  for (const it of items) {
    const name = typeof it?.name === 'string' ? it.name.trim() : '';
    if (!name || name.length > 120) continue;
    out.push({ name, domain: normalizeDomain(it.domain) || null, rank: Number(it.rank) || out.length + 1 });
  }
  return out.slice(0, 25);
}

/** Section 6.3: which businesses did this answer recommend? */
export async function extractRecommended(
  answerText: string,
  citations: string[],
): Promise<{ recommended: RecommendedItem[]; costUsd: number }> {
  if (!answerText.trim()) return { recommended: [], costUsd: 0 };
  if (isMock()) {
    const recommended = [...answerText.matchAll(/^\s*\d+\.\s+\*\*(.+?)\*\*/gm)].map((m, i) => ({ name: m[1], domain: null, rank: i + 1 }));
    return { recommended, costUsd: 0 };
  }
  const prompt = PROMPT.replace('{answerText}', answerText.slice(0, 12_000)).replace(
    '{citations}',
    JSON.stringify(citations.slice(0, 30)),
  );
  const { data, costUsd } = await geminiJson<{ recommended: unknown }>(prompt, { temperature: 0 });
  return { recommended: clean(data?.recommended), costUsd };
}
