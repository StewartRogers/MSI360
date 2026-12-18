import type { VercelRequest, VercelResponse } from "./_vercel-types";
import { Resend } from "resend";
import { isOriginAllowed, parseAllowedOrigins } from "./_origin.js";

// api/ is outside tsconfig.json's `include` (Vercel bundles these functions with
// its own build, not `tsc`), so `process` normally has no ambient type here --
// same as api/gemini.ts. This file needs one because tests/unit/send-report.test.ts
// imports its pure helpers directly, pulling it into the `npm run typecheck` graph.
declare const process: { env: Record<string, string | undefined> };

export const MAX_PDF_BASE64_LENGTH = 4_000_000;
export const MAX_TEXT_FIELD_LENGTH = 300;
export const MAX_SUBJECT_LENGTH = 200;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Best-effort per-instance limiter (state resets on cold start and isn't
// shared across regions/instances), but it still blocks the common case of a
// single client hammering a warm function and costs nothing to run.
// Stricter than api/gemini.ts's limit since sending mail is costlier and more
// abusable (spam-relay risk) than a text prompt.
const RATE_LIMIT_MAX_REQUESTS = 5;
const RATE_LIMIT_WINDOW_MS = 60_000;
const requestLog = new Map<string, number[]>();

export function isRateLimited(clientId: string): boolean {
  const now = Date.now();
  const timestamps = (requestLog.get(clientId) ?? []).filter(t => now - t < RATE_LIMIT_WINDOW_MS);
  timestamps.push(now);
  requestLog.set(clientId, timestamps);
  return timestamps.length > RATE_LIMIT_MAX_REQUESTS;
}

function getClientId(req: VercelRequest): string {
  const forwardedFor = req.headers["x-forwarded-for"];
  const ip = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor?.split(",")[0].trim();
  return ip || req.socket?.remoteAddress || "unknown";
}

export function isValidEmail(email: string): boolean {
  return typeof email === "string" && email.length <= 254 && EMAIL_PATTERN.test(email);
}

export function isWithinPdfSizeCap(pdfBase64: string): boolean {
  return typeof pdfBase64 === "string" && pdfBase64.length > 0 && pdfBase64.length <= MAX_PDF_BASE64_LENGTH;
}

// Every PDF starts with "%PDF-", which is "JVBERi0" in base64.
const PDF_BASE64_PREFIX = "JVBERi0";
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * True when the attachment is base64 for a PDF, so the proxy cannot be used to
 * send arbitrary files under the report's PDF file name.
 */
export function isPdfBase64(pdfBase64: string): boolean {
  return typeof pdfBase64 === "string" && pdfBase64.startsWith(PDF_BASE64_PREFIX) && BASE64_PATTERN.test(pdfBase64);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);
}

export type ReportEmail = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  attachments: Array<{ filename: string; content: string }>;
};

/** Sends one email; resolves with Resend's `error` field (null on success). */
export type SendEmail = (email: ReportEmail) => Promise<{ error: unknown }>;

export type SendReportHandlerOptions = {
  apiKey?: string;
  fromEmail?: string;
  /** Parsed ALLOWED_ORIGINS; empty means same-origin only. */
  allowedOrigins: string[];
  /** Defaults to Resend; tests pass a fake so no real email is sent. */
  sendEmail?: SendEmail;
};

/**
 * Builds the proxy handler from its settings. Deployed, the default export
 * below reads them from the environment once at load; tests pass their own.
 */
export function createSendReportHandler({ apiKey, fromEmail, allowedOrigins, sendEmail }: SendReportHandlerOptions) {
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

    if (!apiKey || !fromEmail) {
      res.status(500).json({ error: "Resend environment variables not configured" });
      return;
    }

    const { to, subject, pdfBase64, taskSummary, overallScoreDisplay, generatedDate } = req.body ?? {};

    if (typeof to !== "string" || !isValidEmail(to)) {
      res.status(400).json({ error: "Missing or invalid recipient email" });
      return;
    }

    if (typeof pdfBase64 !== "string" || !pdfBase64) {
      res.status(400).json({ error: "Missing report attachment" });
      return;
    }

    if (!isWithinPdfSizeCap(pdfBase64)) {
      res.status(413).json({ error: "Report attachment too large" });
      return;
    }

    if (!isPdfBase64(pdfBase64)) {
      res.status(400).json({ error: "Report attachment must be a PDF" });
      return;
    }

    if (typeof subject !== "string" || !subject || subject.length > MAX_SUBJECT_LENGTH) {
      res.status(400).json({ error: "Missing or invalid subject" });
      return;
    }

    const safeTaskSummary = escapeHtml(typeof taskSummary === "string" ? taskSummary.slice(0, MAX_TEXT_FIELD_LENGTH) : "");
    const safeOverallScoreDisplay = escapeHtml(typeof overallScoreDisplay === "string" ? overallScoreDisplay.slice(0, MAX_TEXT_FIELD_LENGTH) : "");
    const safeGeneratedDate = escapeHtml(typeof generatedDate === "string" ? generatedDate.slice(0, MAX_TEXT_FIELD_LENGTH) : "");

    const html = `
    <div>
      <p>Your MSI 360 risk report is attached as a PDF.</p>
      <ul>
        <li><strong>Date:</strong> ${safeGeneratedDate}</li>
        <li><strong>Job/task analyzed:</strong> ${safeTaskSummary}</li>
        <li><strong>Overall score:</strong> ${safeOverallScoreDisplay}</li>
      </ul>
    </div>
  `;

    try {
      const send: SendEmail = sendEmail ?? ((email) => new Resend(apiKey).emails.send(email));
      const { error } = await send({
        from: fromEmail,
        to: [to],
        subject,
        html,
        attachments: [{ filename: "MSI360-Risk-Score-Report.pdf", content: pdfBase64 }]
      });

      if (error) {
        res.status(502).json({ error: "Failed to send email" });
        return;
      }

      res.status(200).json({ ok: true });
    } catch {
      res.status(502).json({ error: "Failed to reach Resend API" });
    }
  };
}

export default createSendReportHandler({
  apiKey: process.env.RESEND_API_KEY,
  fromEmail: process.env.RESEND_FROM_EMAIL,
  allowedOrigins: parseAllowedOrigins(process.env.ALLOWED_ORIGINS)
});
