// Model chain for api/gemini.ts, ported from Diamond Draft
// (src/lib/server/ai/providers.ts). Gemini is called with plain fetch rather
// than the @google/genai SDK, so the proxy keeps its zero-dependency footprint.
// The leading underscore keeps Vercel from deploying this file as a function.

import type { Model } from "./_failover.js";

// api/ has no @types/node, so `process` needs an ambient type here.
declare const process: { env: Record<string, string | undefined> };

/**
 * Model chain from environment variables, with code defaults. Keep the defaults
 * in step with what is deployed: if a variable goes missing, the default is
 * what silently takes over.
 *
 *  GEMINI_MODEL              primary, tried first on every pass
 *  GEMINI_FALLBACK_MODELS    comma-separated, tried after the primary on every pass
 *  GROQ_MODEL                failover on a different provider (only when GROQ_API_KEY is set)
 *  GEMINI_LAST_RESORT_MODELS comma-separated, slow or low daily cap: final pass only
 *
 * The fallback default lists both Flash-Lite models, so whichever one
 * GEMINI_MODEL names, the other still backs it up (duplicates are dropped).
 */
export const DEFAULT_MODELS = {
  primary: "gemini-3.5-flash-lite",
  fallback: "gemini-3.5-flash-lite,gemini-3.1-flash-lite",
  lastResort: "gemini-3.6-flash",
  groq: "qwen/qwen3.8-27b"
} as const;

// Shorter than Diamond Draft's 20 s / 50 s: MSI360's browser waits 30 s for
// task analysis and pre-answering, so several attempts must fit inside that.
export const REGULAR_ATTEMPT_TIMEOUT_MS = 10_000;
export const LAST_RESORT_ATTEMPT_TIMEOUT_MS = 25_000;

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

// MSI360 prompts carry their own JSON instructions in one string. Groq's JSON
// mode also needs the word "JSON" in the messages, which this guarantees.
const GROQ_SYSTEM_MESSAGE = "Reply with a single JSON object only, exactly as the user's instructions describe. No prose, no code fences.";

export type Prompt = {
  text: string;
  temperature: number;
};

/** An HTTP failure from a provider; `status` lets the failover loop tell "busy" from "broken". */
export class ProviderHttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "ProviderHttpError";
  }
}

const list = (value: string | undefined, fallback: string) =>
  (value ?? fallback)
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

async function failIfNotOk(res: Response, provider: string) {
  if (res.ok) return;
  const detail = await res.text().catch(() => "");
  throw new ProviderHttpError(res.status, `${provider} ${res.status}: ${detail.slice(0, 300)}`);
}

function geminiModel(model: string, apiKey: string, prompt: Prompt, timeoutMs: number): Model {
  return {
    id: `gemini:${model}`,
    timeoutMs,
    async call(signal) {
      const res = await fetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        // Key in a header, not the URL, so it stays out of request logs.
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt.text }] }],
          generationConfig: { temperature: prompt.temperature, responseMimeType: "application/json" }
        }),
        signal
      });
      await failIfNotOk(res, "Gemini");
      const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      return typeof text === "string" ? text : "";
    }
  };
}

/** Groq is OpenAI-compatible, so plain fetch is the whole client. */
function groqModel(model: string, apiKey: string, prompt: Prompt): Model {
  return {
    id: `groq:${model}`,
    timeoutMs: REGULAR_ATTEMPT_TIMEOUT_MS,
    optional: true,
    async call(signal) {
      const res = await fetch(GROQ_API_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: prompt.temperature,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: GROQ_SYSTEM_MESSAGE },
            { role: "user", content: prompt.text }
          ]
        }),
        signal
      });
      await failIfNotOk(res, "Groq");
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
      const content = data.choices?.[0]?.message?.content;
      return typeof content === "string" ? content : "";
    }
  };
}

export function modelChain(prompt: Prompt, env: Record<string, string | undefined> = process.env): { regular: Model[]; lastResort: Model[] } {
  const regular: Model[] = [];
  const lastResort: Model[] = [];
  const seen = new Set<string>();
  const add = (into: Model[], m: Model) => {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    into.push(m);
  };

  const geminiKey = env.GEMINI_API_KEY;
  if (geminiKey) {
    for (const id of [env.GEMINI_MODEL || DEFAULT_MODELS.primary, ...list(env.GEMINI_FALLBACK_MODELS, DEFAULT_MODELS.fallback)]) {
      add(regular, geminiModel(id, geminiKey, prompt, REGULAR_ATTEMPT_TIMEOUT_MS));
    }
  }
  const groqKey = env.GROQ_API_KEY;
  if (groqKey) add(regular, groqModel(env.GROQ_MODEL || DEFAULT_MODELS.groq, groqKey, prompt));
  if (geminiKey) {
    for (const id of list(env.GEMINI_LAST_RESORT_MODELS, DEFAULT_MODELS.lastResort)) {
      add(lastResort, geminiModel(id, geminiKey, prompt, LAST_RESORT_ATTEMPT_TIMEOUT_MS));
    }
  }
  return { regular, lastResort };
}
