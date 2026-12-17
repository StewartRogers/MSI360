import { geminiRequestTimeoutMs } from "../../config/aiConfig";

const GEMINI_PROXY_PATH = "/api/gemini";

// Head start the proxy's failover deadline keeps over the browser timeout, so
// the server answers (or reports a clean error) before the browser aborts.
export const PROXY_BUDGET_MARGIN_MS = 3000;

export function getGeminiApiUrl(): string | null {
  if (import.meta.env.VITE_GEMINI_ENABLED) return GEMINI_PROXY_PATH;
  return null;
}

export async function postGeminiPrompt(apiUrl: string, prompt: string, temperature: number, timeoutMessage: string, timeoutMs = geminiRequestTimeoutMs): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({ prompt, temperature, budgetMs: Math.max(0, timeoutMs - PROXY_BUDGET_MARGIN_MS) })
    });
  } catch (error) {
    if (isAbortError(error)) throw new Error(timeoutMessage);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Reads the JSON text from a successful /api/gemini reply. The proxy returns
 * `{ text, model }` whichever provider in its failover chain answered.
 */
export async function readProxyText(result: Response): Promise<string | null> {
  const data = await result.json().catch(() => null);
  const text = data?.text;
  return typeof text === "string" && text.trim() ? text : null;
}

/**
 * Parses a Gemini JSON response, tolerating small amounts of surrounding text.
 */
export function parseGeminiJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Gemini response was not valid JSON");
    return JSON.parse(match[0]);
  }
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}
