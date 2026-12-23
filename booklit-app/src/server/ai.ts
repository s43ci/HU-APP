/**
 * One way to ask the AI, with automatic backups (server only).
 *
 *   AI_PRIMARY=claude (and ANTHROPIC_API_KEY set): Claude first, then Gemini (main, backup), then OpenRouter.
 *   Otherwise:
 *   1. Gemini (main model)
 *   2. Gemini (backup model, separate capacity) — when the request can afford one more outgoing call
 *   3. OpenRouter (free models) — only if OPENROUTER_API_KEY is set
 *   4. Claude (Anthropic) — only if ANTHROPIC_API_KEY is set (small files only when OpenRouter is set too)
 *
 * The next one is tried when the previous is busy (429 / 5xx / network), or its answer is unusable
 * (empty, stopped by a filter, or not the JSON asked for). Every call is metered for the Usage page.
 */
import Anthropic, { toFile } from '@anthropic-ai/sdk';

import { fetchWithRetry, GeminiError, GEMINI_MODEL } from './gemini';
import { countAi, type AiKind } from './usage';

/** Backup Gemini model: a different model has its own capacity, so it is rarely busy at the same time. */
export const GEMINI_BACKUP_MODEL = 'gemini-3.1-flash-lite';
/** Claude model used when both Gemini models fail. */
export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
// USD per 1M tokens (input, output) for the Usage page.
const CLAUDE_PRICES: Record<string, { in: number; out: number }> = {
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
};
const GEMINI_PRICES: Record<string, { in: number; out: number }> = {
  [GEMINI_MODEL]: { in: 0.3, out: 2.5 },
  [GEMINI_BACKUP_MODEL]: { in: 0.25, out: 1.5 },
};

/** Gemini-style response schema (type names in capitals). */
export type GSchema = { type: string; properties?: Record<string, GSchema>; items?: GSchema; required?: string[]; enum?: string[]; description?: string; minItems?: number; maxItems?: number };

export type AiInput = {
  kind: AiKind;
  system: string;
  /** The conversation; the last message is the user's request. */
  messages: { role: 'user' | 'assistant'; text: string }[];
  /** A file sent with the last user message. */
  file?: {
    /** The file as a Gemini part; a function when it is made only if Gemini is asked (big files are uploaded to Gemini first). */
    geminiPart: Record<string, unknown> | (() => Promise<Record<string, unknown>>);
    bytes: Uint8Array;
    mime: string;
    text: string | null;
  };
  /** JSON shape of the answer (Gemini format; converted for Claude). */
  schema?: GSchema;
  maxTokens: number;
  temperature?: number;
  /** Try the backup Gemini model too (costs one more outgoing call; skip for big files). */
  backup?: boolean;
  /** Claude thinking effort: low for quick replies, medium for building booklets. */
  effort?: 'low' | 'medium' | 'high';
  /** Asked by the BOOKLIT team: metered apart, not counted in the students' AI budget. */
  staff?: boolean;
  /**
   * The PDF has pages with no text layer (scanned or pictures of text): only models that see the pages
   * can read it, so the text-only backup (OpenRouter reads just the text layer) is skipped.
   */
  pagesAsImages?: boolean;
  /** Ask Gemini first even when Claude is the main model (Gemini follows a shortening % better). */
  preferGemini?: boolean;
};

export type AiResult = { text: string; finish: string; provider: string };

export class AiError extends Error {
  /** What each provider tried said, e.g. ["claude: 401 invalid x-api-key", "gemini-3.5: HTTP 503"] (for the admin). */
  trail: string[] = [];
  constructor(message: string, public status: number, public finish = '', public why = '') {
    super(message);
  }
}

const BUSY = 'The AI service is busy right now. Please try again in a minute.';
/** Testing only (never set in production): AI_SIMULATE_BUSY=<model,...> makes those models act busy. */
const simulateBusy = (model: string) => (process.env.AI_SIMULATE_BUSY ?? '').split(',').includes(model);

/** Gemini answer -> text + why it stopped. */
async function askGemini(model: string, input: AiInput): Promise<AiResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AiError('The AI service is not configured.', 500);
  if (simulateBusy(model)) throw new AiError(BUSY, 503);
  const gp = input.file?.geminiPart;
  const part = typeof gp === 'function' ? await gp() : gp;
  const contents = input.messages.map((m, i) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [...(part && i === input.messages.length - 1 ? [part] : []), { text: m.text }],
  }));
  let res: Response;
  try {
    res = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: input.system }] },
          contents,
          generationConfig: {
            maxOutputTokens: input.maxTokens,
            temperature: input.temperature ?? 0.3,
            ...(input.schema ? { responseMimeType: 'application/json', responseSchema: input.schema } : {}),
          },
        }),
      },
      1, // no retry here: the next model in the chain is the retry
    );
  } catch (e) {
    throw new AiError((e as GeminiError).message || BUSY, 503, '', `network: ${String((e as Error).message).slice(0, 60)}`);
  }
  if (res.status === 429 || res.status >= 500) throw new AiError(BUSY, 503, '', `HTTP ${res.status}`);
  if (!res.ok) throw new AiError(`AI service error (${res.status}).`, 502, '', `HTTP ${res.status}`);
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  await countAi(input.kind, data.usageMetadata, GEMINI_PRICES[model], input.staff);
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  return { text, finish: cand?.finishReason ?? '', provider: model };
}

/**
 * OpenRouter models tried in order (free models; OpenRouter moves to the next one when a model is busy).
 * Set OPENROUTER_MODELS (comma separated) to change them.
 */
const OPENROUTER_MODELS = (process.env.OPENROUTER_MODELS || 'nvidia/nemotron-3.5-super-vl:free,google/gemma-4-31b-it:free,dots-studio/dots-3-note-preview:free').split(',').map((m) => m.trim()).filter(Boolean);

/** OpenRouter answer (free backup). PDFs go through OpenRouter's free text reader. */
async function askOpenRouter(input: AiInput): Promise<AiResult> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AiError(BUSY, 503);
  const f = input.file;
  const filePart = (): Record<string, unknown>[] => {
    if (!f) return [];
    if (f.text !== null) return [{ type: 'text', text: f.text }];
    const data = toB64(f.bytes);
    if (f.mime === 'application/pdf') return [{ type: 'file', file: { filename: 'file.pdf', file_data: `data:application/pdf;base64,${data}` } }];
    if (f.mime.startsWith('image/')) return [{ type: 'image_url', image_url: { url: `data:${f.mime};base64,${data}` } }];
    return [];
  };
  const messages = [
    { role: 'system', content: input.system },
    ...input.messages.map((m, i) =>
      i === input.messages.length - 1 && m.role === 'user' && f ? { role: 'user', content: [...filePart(), { type: 'text', text: m.text }] } : { role: m.role, content: m.text },
    ),
  ];
  let res: Response;
  try {
    res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Booklit' },
      body: JSON.stringify({
        models: OPENROUTER_MODELS,
        messages,
        max_tokens: Math.min(input.maxTokens, 32000),
        ...(f?.mime === 'application/pdf' && f.text === null ? { plugins: [{ id: 'file-parser', pdf: { engine: 'pdf-text' } }] } : {}),
        ...(input.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: toJsonSchema(input.schema) } } } : {}),
      }),
    });
  } catch {
    throw new AiError(BUSY, 503);
  }
  if (res.status === 429 || res.status === 402 || res.status >= 500) throw new AiError(BUSY, 503, '', `HTTP ${res.status}`);
  if (!res.ok) throw new AiError(`Backup AI error (${res.status}).`, 502, '', `HTTP ${res.status}`);
  const data = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string }; finish_reason?: string }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };
  if (data.error || !data.choices?.length) throw new AiError(BUSY, 503, '', 'no answer');
  await countAi(input.kind, { promptTokenCount: data.usage?.prompt_tokens, candidatesTokenCount: data.usage?.completion_tokens }, { in: 0, out: 0 }, input.staff);
  const c = data.choices[0];
  let text = (c.message?.content ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  // Some free models wrap the JSON in a sentence: keep only the JSON object.
  if (input.schema && text && !text.startsWith('{')) {
    const a = text.indexOf('{');
    const b = text.lastIndexOf('}');
    if (a >= 0 && b > a) text = text.slice(a, b + 1);
  }
  return { text, finish: c.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP', provider: `openrouter:${data.model ?? ''}` };
}

/** Gemini response schema -> JSON Schema for Claude's structured outputs. */
function toJsonSchema(s: GSchema): Record<string, unknown> {
  const t = s.type.toLowerCase();
  const out: Record<string, unknown> = { type: t };
  if (s.description) out.description = s.description;
  if (s.enum) out.enum = s.enum;
  if (t === 'array' && s.items) out.items = toJsonSchema(s.items);
  if (t === 'object') {
    out.properties = Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, toJsonSchema(v)]));
    out.required = s.required ?? [];
    out.additionalProperties = false;
  }
  return out;
}

/** "401 invalid x-api-key" from an Anthropic SDK error (no raw JSON). */
function apiWhy(e: unknown) {
  const x = e as { status?: number; error?: { error?: { message?: string } }; message?: string };
  return `${x.status ?? 'network'} ${x.error?.error?.message ?? String(x.message ?? '').replace(/^\d+\s+/, '').slice(0, 60)}`.trim();
}

let claude: Anthropic | null = null;

/** Claude answer (only used when both Gemini models failed). */
async function askClaude(input: AiInput): Promise<AiResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new AiError(BUSY, 503);
  // maxRetries 0: each retry would be one more outgoing call, and the host allows only a few per request.
  claude ??= new Anthropic({ apiKey, maxRetries: 0 });

  if (simulateBusy(CLAUDE_MODEL)) throw new AiError(BUSY, 503);
  const fileBlock = async (): Promise<Anthropic.Beta.BetaContentBlockParam[]> => {
    const f = input.file;
    if (!f) return [];
    if (f.text !== null) return [{ type: 'text', text: f.text }];
    const isPdf = f.mime === 'application/pdf';
    const isImage = /^image\/(jpeg|png|gif|webp)$/.test(f.mime);
    if (!isPdf && !isImage) return [];
    // Big files go through Claude's file upload (no base64 work on this server, which the host's CPU limit punishes).
    if (f.bytes.length > 3 * 1024 * 1024) {
      const meta = await claude!.files.upload({ file: await toFile(f.bytes, isPdf ? 'file.pdf' : 'image', { type: f.mime }) });
      return isPdf ? [{ type: 'document', source: { type: 'file', file_id: meta.id } }] : [{ type: 'image', source: { type: 'file', file_id: meta.id } }];
    }
    const data = toB64(f.bytes);
    if (isPdf) return [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }];
    return [{ type: 'image', source: { type: 'base64', media_type: f.mime as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp', data } }];
  };
  let block: Anthropic.Beta.BetaContentBlockParam[];
  try {
    block = await fileBlock();
  } catch {
    throw new AiError(BUSY, 503);
  }
  const messages: Anthropic.Beta.BetaMessageParam[] = input.messages.map((m, i) => ({
    role: m.role,
    content: i === input.messages.length - 1 && m.role === 'user' ? [...block, { type: 'text', text: m.text }] : m.text,
  }));

  const params = {
    model: CLAUDE_MODEL,
    // Whole booklets: Claude can write up to 128K tokens in one answer (twice Gemini's limit).
    max_tokens: input.kind === 'import' ? Math.max(input.maxTokens, 128_000) : input.maxTokens,
    system: input.system,
    messages,
    output_config: {
      effort: input.effort ?? 'medium',
      ...(input.schema ? { format: { type: 'json_schema' as const, schema: toJsonSchema(input.schema) } } : {}),
    },
    // If Claude declines on a safety classifier, the API re-runs the request on a suitable model
    // (Opus, Sonnet and Fable only: Haiku has no server-side fallback).
    ...(/haiku/.test(CLAUDE_MODEL) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
  };
  let msg: Anthropic.Beta.BetaMessage;
  try {
    // Long answers (whole booklets) are streamed so the request does not time out.
    msg = params.max_tokens > 16000 ? await claude.beta.messages.stream(params).finalMessage() : await claude.beta.messages.create(params);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError) throw new AiError(BUSY, 503, '', apiWhy(e));
    // 401 = the key is invalid or was deleted; 400 = no credit left. Neither goes away by itself.
    if (e instanceof Anthropic.APIError) throw new AiError(`Backup AI error (${e.status ?? 'network'}).`, 502, '', apiWhy(e));
    throw new AiError(BUSY, 503, '', 'unexpected');
  }
  let prices = CLAUDE_PRICES[CLAUDE_MODEL] ?? CLAUDE_PRICES['claude-opus-5-5'];
  // Haiku 5.5 costs 5x more for prompts over 100K tokens.
  if (/haiku-5-5/.test(CLAUDE_MODEL) && msg.usage.input_tokens > 100_000) prices = { in: 0.5, out: 2.5 };
  await countAi(input.kind, { promptTokenCount: msg.usage.input_tokens, candidatesTokenCount: msg.usage.output_tokens }, prices, input.staff);
  const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  const finish = msg.stop_reason === 'max_tokens' ? 'MAX_TOKENS' : msg.stop_reason === 'refusal' ? 'SAFETY' : 'STOP';
  return { text, finish, provider: CLAUDE_MODEL };
}

function toB64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** An answer is usable when it has text and, if JSON was asked for, the text is valid JSON. */
function usable(r: AiResult, json: boolean) {
  if (r.finish === 'MAX_TOKENS') return true; // the caller explains "file too long"; another model would not help
  if (!r.text.trim()) return false;
  if (!json) return true;
  try {
    JSON.parse(r.text);
    return true;
  } catch {
    return false;
  }
}

/** Ask the AI: Gemini, then the backup Gemini model, then Claude. Throws AiError when all fail. */
export async function runAi(input: AiInput): Promise<AiResult> {
  const claudeKey = !!process.env.ANTHROPIC_API_KEY;
  if (claudeKey && process.env.AI_PRIMARY === 'claude' && !input.preferGemini) {
    // Claude first. Big files: Claude's upload + answer use the host's call budget, so only the main Gemini model after it.
    const steps: Step[] = [named('claude', () => askClaude(input)), named('gemini', () => askGemini(GEMINI_MODEL, input))];
    if (input.backup !== false) steps.push(named('gemini-backup', () => askGemini(GEMINI_BACKUP_MODEL, input)));
    if (input.backup !== false && process.env.OPENROUTER_API_KEY && !input.pagesAsImages) steps.push(named('openrouter', () => askOpenRouter(input)));
    return runSteps(steps, input);
  }
  const steps: Step[] = [named('gemini', () => askGemini(GEMINI_MODEL, input))];
  // Pages without a text layer: the backup Gemini model (it sees the pages) takes the place of OpenRouter.
  if (input.backup !== false || input.pagesAsImages) steps.push(named('gemini-backup', () => askGemini(GEMINI_BACKUP_MODEL, input)));
  const openRouter = !!process.env.OPENROUTER_API_KEY && !input.pagesAsImages;
  if (openRouter) steps.push(named('openrouter', () => askOpenRouter(input)));
  // Big files already used several of the host's ~8 outgoing calls on the upload: at most one backup provider then.
  if (process.env.ANTHROPIC_API_KEY && (input.backup !== false || !openRouter)) steps.push(named('claude', () => askClaude(input)));
  return runSteps(steps, input);
}

/** Try each provider in turn until one gives a usable answer. */
/** A provider step with its name (used in the failure trail). */
type Step = (() => Promise<AiResult>) & { stepName?: string };
const named = (stepName: string, run: () => Promise<AiResult>): Step => Object.assign(run, { stepName });

async function runSteps(steps: Step[], input: AiInput): Promise<AiResult> {
  let last: AiError = new AiError(BUSY, 503);
  let lastResult: AiResult | null = null;
  const trail: string[] = [];
  for (const step of steps) {
    const name = step.stepName ?? 'ai';
    try {
      const r = await step();
      if (usable(r, !!input.schema)) return r;
      lastResult = r;
      trail.push(`${name}: unusable (${r.finish || 'empty'})`);
      last = new AiError('The AI returned an unreadable result. Please try again.', 502, r.finish || 'BROKEN');
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError(BUSY, 503, '', 'unexpected');
      trail.push(`${name}: ${err.why || err.message}`);
      last = err;
    }
  }
  if (lastResult && lastResult.finish) last.finish = lastResult.finish;
  last.trail = trail;
  throw last;
}

/** The error text for the app: staff also see what each provider said, so the real cause is never hidden. */
export function explainAi(err: AiError, staff: boolean) {
  return staff && err.trail.length ? `${err.message} [${err.trail.join(' · ')}]` : err.message;
}

/** Ask for JSON in the given shape (translate, editor tools, question writing). */
export async function geminiJson<T>(opts: { system: string; parts: Record<string, unknown>[]; schema: unknown; maxTokens?: number; temperature?: number; kind?: AiKind; staff?: boolean }): Promise<T> {
  // Gemini -> backup Gemini model -> Claude.
  try {
    const r = await runAi({
      kind: opts.kind ?? 'edit',
      system: opts.system,
      messages: [{ role: 'user', text: opts.parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('\n\n') }],
      schema: opts.schema as GSchema,
      maxTokens: opts.maxTokens ?? 8192,
      temperature: opts.temperature,
      effort: 'low',
      staff: opts.staff,
    });
    return JSON.parse(r.text) as T;
  } catch (e) {
    if (e instanceof AiError) throw new GeminiError(e.message, e.status);
    throw new GeminiError('The AI returned an unreadable result. Please try again.', 502);
  }
}
