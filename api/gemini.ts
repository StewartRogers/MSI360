import type { VercelRequest, VercelResponse } from "./_vercel-types";
import { AiError, AI_MESSAGES, generateWithFailover } from "./_failover.js";
import { isOriginAllowed, parseAllowedOrigins } from "./_origin.js";
import { modelChain } from "./_providers.js";

// api/ has no @types/node, so `process` needs an ambient type here -- otherwise
// Vercel's function type-check reports TS2591 (same as api/send-report.ts).
declare const process: { env: Record<string, string | undefined> };

// Pre-answer prompts (preAnswering.ts) embed full label/option text for every
// eligible follow-up question as JSON, which routinely runs 10-15k characters
// for a normal task description -- comfortably below Vercel's request body
// limit, so the cap here only needs to guard against pathological input.
export const MAX_PROMPT_LENGTH = 20000;

// Best-effort per-instance limiter (state resets on cold start and isn't
// shared across regions/instances), but it still blocks the common case of a
// single client hammering a warm function and costs nothing to run.
const RATE_LIMIT_MAX_REQUESTS = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;
const requestLog = new Map<string, number[]>();

// Whole-call deadline for the failover chain. The browser sends its own
// timeout minus a margin as `budgetMs` (30 s for task analysis and
// pre-answering, 60 s for the report paragraph); it is clamped so the
// function always finishes inside vercel.json's maxDuration of 60 s.
export const DEFAULT_BUDGET_MS = 25_000;
export const MIN_BUDGET_MS = 10_000;
export const MAX_BUDGET_MS = 55_000;
const PAUSES_MS = [1_000, 3_000];

export function resolveBudgetMs(requested: unknown): number {
  if (typeof requested !== "number" || !Number.isFinite(requested)) return DEFAULT_BUDGET_MS;
  return Math.min(MAX_BUDGET_MS, Math.max(MIN_BUDGET_MS, Math.round(requested)));
}

/** Time held back for the slow last-resort model on the final pass. */
export function reserveFor(budgetMs: number): number {
  return Math.round(budgetMs * 0.35);
}

/**
 * Accepts a reply only if it holds a JSON object, tolerating stray text around
 * it (the same leniency as the browser's parseGeminiJson). Returns the object
 * re-serialized, so callers always get clean JSON whichever model answered.
 */
export function parseJsonObjectText(text: string): string | undefined {
  const tryParse = (candidate: string) => {
    try {
      const value: unknown = JSON.parse(candidate);
      return value && typeof value === "object" && !Array.isArray(value) ? JSON.stringify(value) : undefined;
    } catch {
      return undefined;
    }
  };
  const direct = tryParse(text);
  if (direct !== undefined) return direct;
  const match = text.match(/\{[\s\S]*\}/);
  return match ? tryParse(match[0]) : undefined;
}

export function isRateLimited(clientId: string): boolean {
  const now = Date.now();
  const timestamps = (requestLog.get(clientId) ?? []).filter(t => now - t < RATE_LIMIT_WINDOW_MS);
  timestamps.push(now);
  requestLog.set(clientId, timestamps);
  return timestamps.length > RATE_LIMIT_MAX_REQUESTS;
}

export function getClientId(req: VercelRequest): string {
  const forwardedFor = req.headers["x-forwarded-for"];
  const ip = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor?.split(",")[0].trim();
  return ip || req.socket?.remoteAddress || "unknown";
}

export type GeminiHandlerOptions = {
  /** Parsed ALLOWED_ORIGINS; empty means same-origin only. */
  allowedOrigins: string[];
  /** Where the model chain reads its keys and model names (process.env when deployed). */
  env?: Record<string, string | undefined>;
};

/**
 * Builds the proxy handler from its settings. Deployed, the default export
 * below reads them from the environment once at load; tests pass their own.
 */
export function createGeminiHandler({ allowedOrigins, env = process.env }: GeminiHandlerOptions) {
  return async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const origin = req.headers.origin ?? "";
    if (!isOriginAllowed(origin, req.headers["x-forwarded-host"] ?? req.headers.host, allowedOrigins)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if (allowedOrigins.length > 0) res.setHeader("Access-Control-Allow-Origin", origin);

    if (isRateLimited(getClientId(req))) {
      res.setHeader("Retry-After", String(RATE_LIMIT_WINDOW_MS / 1000));
      res.status(429).json({ error: "Too many requests" });
      return;
    }

    const { prompt, temperature, budgetMs } = req.body ?? {};

    if (typeof prompt !== "string" || !prompt) {
      res.status(400).json({ error: "Missing prompt" });
      return;
    }

    if (prompt.length > MAX_PROMPT_LENGTH) {
      res.status(413).json({ error: "Prompt too long" });
      return;
    }

    const chain = modelChain({ text: prompt, temperature: typeof temperature === "number" ? temperature : 0.1 }, env);
    const budget = resolveBudgetMs(budgetMs);

    try {
      const { value, model } = await generateWithFailover({
        ...chain,
        budgetMs: budget,
        reserveMs: reserveFor(budget),
        pausesMs: PAUSES_MS,
        parse: parseJsonObjectText,
        label: "MSI360 AI"
      });
      res.status(200).json({ text: value, model });
    } catch (err) {
      if (err instanceof AiError) {
        if (err.status === 429 || err.status === 503) res.setHeader("Retry-After", "60");
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error("MSI360 AI: unexpected failure", err);
      res.status(502).json({ error: AI_MESSAGES.unavailable });
    }
  };
}

export default createGeminiHandler({ allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS) });
