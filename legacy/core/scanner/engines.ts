import Anthropic from '@anthropic-ai/sdk';
import { ENGINE_LABELS, estimateCost, SCAN_CONFIG, type EngineId } from '../config/index';
import { env, isMock, requireEnv } from '../env';
import { fetchJson } from './http';

export interface EngineAnswer {
  answerText: string;
  citations: string[];
  costUsd: number;
}
export interface ScanEngine {
  id: EngineId;
  label: string;
  configured(): boolean;
  ask(query: string): Promise<EngineAnswer>;
}

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
const json = (body: unknown, headers: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/** Parses an OpenAI-style Responses API payload (used by OpenAI and xAI). */
function parseResponsesPayload(data: any): { text: string; citations: string[]; searches: number } {
  let text = '';
  const citations: string[] = [];
  let searches = 0;
  for (const item of data?.output ?? []) {
    if (item?.type === 'web_search_call') searches++;
    if (item?.type !== 'message') continue;
    for (const part of item.content ?? []) {
      if (part?.type !== 'output_text') continue;
      text += part.text ?? '';
      for (const a of part.annotations ?? []) if (a?.url) citations.push(a.url);
    }
  }
  if (!text && typeof data?.output_text === 'string') text = data.output_text;
  for (const c of data?.citations ?? []) citations.push(typeof c === 'string' ? c : c?.url);
  return { text, citations: uniq(citations), searches };
}

// ── ChatGPT: OpenAI Responses API + web_search tool ─────────────────────────
const chatgpt: ScanEngine = {
  id: 'chatgpt',
  label: ENGINE_LABELS.chatgpt,
  configured: () => !!env('OPENAI_API_KEY') && !!env('OPENAI_SCAN_MODEL'),
  async ask(query) {
    const data = await fetchJson(
      'https://api.openai.com/v1/responses',
      json(
        { model: requireEnv('OPENAI_SCAN_MODEL'), input: query, tools: [{ type: 'web_search' }], max_output_tokens: 3000 },
        { Authorization: `Bearer ${requireEnv('OPENAI_API_KEY')}` },
      ),
      SCAN_CONFIG.timeoutMs,
    );
    const { text, citations, searches } = parseResponsesPayload(data);
    if (!text) throw new Error(`Empty answer (status: ${data?.status ?? 'unknown'})`);
    return {
      answerText: text,
      citations,
      costUsd: estimateCost('chatgpt', data?.usage?.input_tokens, data?.usage?.output_tokens, Math.max(1, searches)),
    };
  },
};

// ── Gemini: generateContent + Google Search grounding ───────────────────────
const gemini: ScanEngine = {
  id: 'gemini',
  label: ENGINE_LABELS.gemini,
  configured: () => !!env('GEMINI_API_KEY') && !!env('GEMINI_SCAN_MODEL'),
  async ask(query) {
    const model = requireEnv('GEMINI_SCAN_MODEL');
    const data = await fetchJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      json(
        { contents: [{ role: 'user', parts: [{ text: query }] }], tools: [{ google_search: {} }] },
        { 'x-goog-api-key': requireEnv('GEMINI_API_KEY') },
      ),
      SCAN_CONFIG.timeoutMs,
    );
    const cand = data?.candidates?.[0];
    const text = (cand?.content?.parts ?? []).map((p: any) => p?.text ?? '').join('');
    if (!text) throw new Error(`Empty answer (finishReason: ${cand?.finishReason ?? 'unknown'})`);
    const citations: string[] = [];
    for (const chunk of cand?.groundingMetadata?.groundingChunks ?? []) {
      const web = chunk?.web;
      if (!web) continue;
      // Grounding URIs are Google redirect links; the title is usually the real site domain.
      if (typeof web.title === 'string' && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(web.title.trim())) {
        citations.push(`https://${web.title.trim().toLowerCase()}`);
      }
      if (web.uri) citations.push(web.uri);
    }
    const u = data?.usageMetadata ?? {};
    return {
      answerText: text,
      citations: uniq(citations),
      costUsd: estimateCost('gemini', u.promptTokenCount, (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), 1),
    };
  },
};

// ── Claude: Anthropic Messages API + web search server tool ─────────────────
let anthropicClient: Anthropic | null = null;
const claude: ScanEngine = {
  id: 'claude',
  label: ENGINE_LABELS.claude,
  configured: () => !!env('ANTHROPIC_API_KEY') && !!env('ANTHROPIC_SCAN_MODEL'),
  async ask(query) {
    anthropicClient ??= new Anthropic({ apiKey: requireEnv('ANTHROPIC_API_KEY'), maxRetries: 0 });
    const model = requireEnv('ANTHROPIC_SCAN_MODEL');
    // The tool version depends on the model tier, so it is configurable (see .env.example).
    const tools = [
      { type: env('ANTHROPIC_WEB_SEARCH_TOOL', 'web_search_20250305'), name: 'web_search', max_uses: 3 },
    ] as unknown as Anthropic.Messages.ToolUnion[];
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: query }];

    let text = '';
    const cited: string[] = [];
    const found: string[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let searches = 0;

    // A server-tool turn can pause (stop_reason "pause_turn"); resume it a couple of times at most.
    for (let turn = 0; turn < 3; turn++) {
      const res = await anthropicClient.messages.create(
        { model, max_tokens: 4000, tools, messages },
        { timeout: SCAN_CONFIG.timeoutMs },
      );
      inputTokens += res.usage?.input_tokens ?? 0;
      outputTokens += res.usage?.output_tokens ?? 0;
      searches += res.usage?.server_tool_use?.web_search_requests ?? 0;
      if (res.stop_reason === 'refusal') throw new Error('Claude declined to answer this query');
      for (const block of res.content) {
        if (block.type === 'text') {
          text += block.text;
          for (const c of block.citations ?? []) if ('url' in c && c.url) cited.push(c.url);
        } else if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
          for (const r of block.content) if (r.type === 'web_search_result' && r.url) found.push(r.url);
        }
      }
      if (res.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: res.content });
    }
    if (!text) throw new Error('Empty answer');
    return {
      answerText: text,
      citations: uniq([...cited, ...found]),
      costUsd: estimateCost('claude', inputTokens, outputTokens, searches),
    };
  },
};

// ── Perplexity: Sonar (search built in) ─────────────────────────────────────
const perplexity: ScanEngine = {
  id: 'perplexity',
  label: ENGINE_LABELS.perplexity,
  configured: () => !!env('PERPLEXITY_API_KEY') && !!env('PERPLEXITY_SCAN_MODEL'),
  async ask(query) {
    const data = await fetchJson(
      'https://api.perplexity.ai/chat/completions',
      json(
        { model: requireEnv('PERPLEXITY_SCAN_MODEL'), messages: [{ role: 'user', content: query }] },
        { Authorization: `Bearer ${requireEnv('PERPLEXITY_API_KEY')}` },
      ),
      SCAN_CONFIG.timeoutMs,
    );
    const text: string = data?.choices?.[0]?.message?.content ?? '';
    if (!text) throw new Error('Empty answer');
    const citations = uniq([
      ...(data?.citations ?? []).map((c: any) => (typeof c === 'string' ? c : c?.url)),
      ...(data?.search_results ?? []).map((r: any) => r?.url),
    ]);
    const reported = Number(data?.usage?.cost?.total_cost);
    return {
      answerText: text,
      citations,
      costUsd:
        Number.isFinite(reported) && reported > 0
          ? reported
          : estimateCost('perplexity', data?.usage?.prompt_tokens, data?.usage?.completion_tokens, 1),
    };
  },
};

// ── Grok: xAI Responses API + web_search tool ───────────────────────────────
const grok: ScanEngine = {
  id: 'grok',
  label: ENGINE_LABELS.grok,
  configured: () => !!env('XAI_API_KEY') && !!env('XAI_SCAN_MODEL'),
  async ask(query) {
    const data = await fetchJson(
      'https://api.x.ai/v1/responses',
      json(
        { model: requireEnv('XAI_SCAN_MODEL'), input: [{ role: 'user', content: query }], tools: [{ type: 'web_search' }] },
        { Authorization: `Bearer ${requireEnv('XAI_API_KEY')}` },
      ),
      SCAN_CONFIG.timeoutMs,
    );
    const { text, citations, searches } = parseResponsesPayload(data);
    if (!text) throw new Error(`Empty answer (status: ${data?.status ?? 'unknown'})`);
    const u = data?.usage ?? {};
    return {
      answerText: text,
      citations,
      costUsd: estimateCost('grok', u.input_tokens ?? u.prompt_tokens, u.output_tokens ?? u.completion_tokens, Math.max(1, searches)),
    };
  },
};

// ── Mock engines (SCAN_MOCK=1): run the full pipeline with no API keys ──────
const MOCK_NAMES = ['Northgate', 'Riverside', 'Kings Road', 'Bright Smile', 'Oakwood', 'City Centre', 'Parkview'];
function mockEngine(id: EngineId): ScanEngine {
  return {
    id,
    label: ENGINE_LABELS[id],
    configured: () => true,
    async ask(query) {
      await new Promise((r) => setTimeout(r, 300 + Math.random() * 700));
      const m = query.match(/(?:best|good|rated|need a|which|trusted)\s+(.+?)\s+(?:in|near)\s+([^.?—]+)/i);
      const niche = (m?.[1] ?? 'business').replace(/^(a|an|the)\s+/i, '');
      const seed = id.length + query.length;
      const picks = [0, 1, 2, 3].map((i) => MOCK_NAMES[(seed + i * 2) % MOCK_NAMES.length]);
      const lines = picks.map(
        (n, i) => `${i + 1}. **${n} ${niche.replace(/\b\w/g, (c) => c.toUpperCase())}** — well reviewed, frequently mentioned by locals.`,
      );
      return {
        answerText: `Here are some well-regarded options (mock answer from ${ENGINE_LABELS[id]}):\n\n${lines.join('\n')}`,
        citations: picks.map((n) => `https://www.${n.toLowerCase().replace(/\s+/g, '')}-example.com/`),
        costUsd: 0.001,
      };
    },
  };
}

const REAL: Record<EngineId, ScanEngine> = { chatgpt, gemini, claude, perplexity, grok };

export function getEngine(id: EngineId): ScanEngine {
  return isMock() ? mockEngine(id) : REAL[id];
}

export function engineStatus(): Array<{ id: EngineId; label: string; configured: boolean }> {
  return (Object.keys(REAL) as EngineId[]).map((id) => ({ id, label: ENGINE_LABELS[id], configured: getEngine(id).configured() }));
}
