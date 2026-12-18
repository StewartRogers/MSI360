// Origin rule shared by the serverless proxies (api/gemini.ts and
// api/send-report.ts). The leading underscore keeps Vercel from deploying this
// file as a function.

/** Parses the comma-separated ALLOWED_ORIGINS value into a clean list. */
export function parseAllowedOrigins(value: string | undefined): string[] {
  return value?.split(",").map((entry) => entry.trim()).filter(Boolean) ?? [];
}

/**
 * Decides whether a browser request may use a proxy.
 *
 * With an allowlist, only the listed origins pass. Without one the rule fails
 * closed: only same-origin requests pass (the Origin header's host must equal
 * the request host), and a request with no Origin header is refused, instead
 * of silently accepting requests from anywhere.
 */
export function isOriginAllowed(origin: string, host: string | string[] | undefined, allowedOrigins: string[]): boolean {
  if (allowedOrigins.length > 0) return allowedOrigins.includes(origin);
  const requestHost = normalizeHost(host);
  if (!origin || !requestHost) return false;
  try {
    const url = new URL(origin);
    return (url.protocol === "https:" || url.protocol === "http:") && url.host === requestHost;
  } catch {
    // "null" (sandboxed frames, file pages) and other non-URL origins.
    return false;
  }
}

/**
 * The public host the request was sent to. A header can arrive as a list, and
 * proxies append to X-Forwarded-Host (`public.example.com, internal`), so the
 * first entry is the one the browser used.
 */
function normalizeHost(host: string | string[] | undefined): string {
  const first = Array.isArray(host) ? host[0] : host;
  return (first ?? "").split(",")[0].trim().toLowerCase();
}
