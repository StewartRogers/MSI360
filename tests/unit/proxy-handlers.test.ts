/**
 * Request-level coverage for the two serverless proxies (api/gemini.ts and
 * api/send-report.ts): method and origin checks, rate limits, body validation
 * and size caps, and the success and failure responses. Handlers are built
 * with createGeminiHandler / createSendReportHandler so each test supplies its
 * own settings; `fetch` and the email sender are faked, so nothing leaves the
 * machine.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { isOriginAllowed, parseAllowedOrigins } from "../../api/_origin";
import { createGeminiHandler, MAX_PROMPT_LENGTH } from "../../api/gemini";
import { createSendReportHandler, MAX_PDF_BASE64_LENGTH, MAX_SUBJECT_LENGTH, MAX_TEXT_FIELD_LENGTH, type ReportEmail } from "../../api/send-report";
import type { VercelRequest, VercelResponse } from "../../api/_vercel-types";

const HOST = "msi360.example.com";
const SAME_ORIGIN = `https://${HOST}`;

type Handler = (req: VercelRequest, res: VercelResponse) => Promise<void>;

type RecordedResponse = VercelResponse & {
  statusCode: number;
  body: unknown;
  headers: Record<string, string>;
};

function createResponse(): RecordedResponse {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name] = value;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    send(body: unknown) {
      res.body = body;
      return res;
    }
  };
  return res;
}

let clientCounter = 0;

/** Every request gets its own client IP so the shared rate limiters never interfere. */
function createRequest(overrides: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): VercelRequest {
  clientCounter += 1;
  return {
    method: overrides.method ?? "POST",
    headers: { host: HOST, origin: SAME_ORIGIN, "x-forwarded-for": `198.51.100.${clientCounter}`, ...overrides.headers },
    body: overrides.body
  };
}

async function call(handler: Handler, req: VercelRequest) {
  const res = createResponse();
  await handler(req, res);
  return res;
}

function withFakeFetch(fake: typeof fetch) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = fake;
  return () => {
    globalThis.fetch = realFetch;
  };
}

const validReport = {
  to: "sam@example.com",
  subject: "Your MSI360 report",
  pdfBase64: "JVBERi0xLjQK",
  taskSummary: "Lifting boxes",
  overallScoreDisplay: "2.5 out of 4",
  generatedDate: "18 December 2026"
};

/** Base64 that starts like a real PDF ("%PDF-"), padded to the given length. */
function pdfOfLength(length: number): string {
  return "JVBERi0" + "A".repeat(length - "JVBERi0".length);
}

function createEmailHandler(options: { apiKey?: string; fromEmail?: string; allowedOrigins?: string[] } = {}) {
  const sent: ReportEmail[] = [];
  const handler = createSendReportHandler({
    apiKey: "apiKey" in options ? options.apiKey : "test-resend-key",
    fromEmail: "fromEmail" in options ? options.fromEmail : "Prototype <reports@example.com>",
    allowedOrigins: options.allowedOrigins ?? [],
    sendEmail: async (email) => {
      sent.push(email);
      return { error: null };
    }
  });
  return { handler, sent };
}

// The Gemini handler with no keys answers every valid request with 503 "not
// configured", which shows the request got past the checks before it.
const geminiNoKeys = (allowedOrigins: string[] = []) => createGeminiHandler({ allowedOrigins, env: {} });
const promptBody = { prompt: "Return {}" };

test("parseAllowedOrigins trims entries and drops empty ones", () => {
  assert.deepEqual(parseAllowedOrigins(undefined), []);
  assert.deepEqual(parseAllowedOrigins(""), []);
  assert.deepEqual(parseAllowedOrigins(" https://a.example.com , ,https://b.example.com "), ["https://a.example.com", "https://b.example.com"]);
});

test("isOriginAllowed fails closed without an allowlist and matches exactly with one", () => {
  assert.equal(isOriginAllowed(SAME_ORIGIN, HOST, []), true);
  assert.equal(isOriginAllowed(`http://${HOST}`, HOST, []), true);
  assert.equal(isOriginAllowed("", HOST, []), false);
  assert.equal(isOriginAllowed("https://evil.example.net", HOST, []), false);
  assert.equal(isOriginAllowed(`https://${HOST}.evil.example.net`, HOST, []), false);
  assert.equal(isOriginAllowed(SAME_ORIGIN, undefined, []), false);
  assert.equal(isOriginAllowed("null", HOST, []), false);
  assert.equal(isOriginAllowed(`ftp://${HOST}`, HOST, []), false);
  // Headers can arrive as a list, or as a proxy-appended comma list, in any case.
  assert.equal(isOriginAllowed(SAME_ORIGIN, [HOST, "internal"], []), true);
  assert.equal(isOriginAllowed(SAME_ORIGIN, `${HOST}, internal`, []), true);
  assert.equal(isOriginAllowed(SAME_ORIGIN, HOST.toUpperCase(), []), true);
  assert.equal(isOriginAllowed("https://evil.example.net", `evil.example.net, ${HOST}`, []), true, "only the first (public) host counts");
  assert.equal(isOriginAllowed("http://127.0.0.1:5173", "127.0.0.1:5173", []), true);
  assert.equal(isOriginAllowed("http://127.0.0.1:5173", "127.0.0.1:4173", []), false);

  assert.equal(isOriginAllowed("https://app.example.com", HOST, ["https://app.example.com"]), true);
  assert.equal(isOriginAllowed(SAME_ORIGIN, HOST, ["https://app.example.com"]), false);
  assert.equal(isOriginAllowed("https://app.example.com/", HOST, ["https://app.example.com"]), false);
});

for (const [name, makeHandler, validBody] of [
  ["gemini", () => geminiNoKeys(), promptBody],
  ["send-report", () => createEmailHandler().handler, validReport]
] as const) {
  test(`${name} proxy rejects non-POST methods with 405`, async () => {
    const res = await call(makeHandler(), createRequest({ method: "GET", body: validBody }));
    assert.equal(res.statusCode, 405);
  });

  test(`${name} proxy without ALLOWED_ORIGINS accepts same-origin requests only`, async () => {
    const handler = makeHandler();

    for (const origin of ["", "https://evil.example.net", `https://${HOST}.evil.example.net`]) {
      const res = await call(handler, createRequest({ headers: { origin }, body: validBody }));
      assert.equal(res.statusCode, 403, `origin "${origin}" should be refused`);
    }

    const sameOrigin = await call(handler, createRequest({ body: validBody }));
    assert.notEqual(sameOrigin.statusCode, 403);
    assert.equal(sameOrigin.headers["Access-Control-Allow-Origin"], undefined);

    // Behind a proxy the forwarded host is the public one.
    const forwarded = await call(
      handler,
      createRequest({ headers: { host: "internal:3000", "x-forwarded-host": HOST }, body: validBody })
    );
    assert.notEqual(forwarded.statusCode, 403);
  });

  test(`${name} proxy request with no body is rejected with 400`, async () => {
    const res = await call(makeHandler(), createRequest());
    assert.equal(res.statusCode, 400);
  });
}

test("gemini proxy with ALLOWED_ORIGINS accepts listed origins only and echoes them", async () => {
  const handler = geminiNoKeys(["https://app.example.com"]);

  const listed = await call(handler, createRequest({ headers: { origin: "https://app.example.com" }, body: promptBody }));
  assert.notEqual(listed.statusCode, 403);
  assert.equal(listed.headers["Access-Control-Allow-Origin"], "https://app.example.com");

  const sameHostButUnlisted = await call(handler, createRequest({ body: promptBody }));
  assert.equal(sameHostButUnlisted.statusCode, 403);
});

test("send-report proxy with ALLOWED_ORIGINS accepts listed origins only", async () => {
  const { handler, sent } = createEmailHandler({ allowedOrigins: ["https://app.example.com"] });

  const unlisted = await call(handler, createRequest({ headers: { origin: "https://evil.example.net" }, body: validReport }));
  assert.equal(unlisted.statusCode, 403);
  assert.equal(sent.length, 0);

  const listed = await call(handler, createRequest({ headers: { origin: "https://app.example.com" }, body: validReport }));
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.headers["Access-Control-Allow-Origin"], "https://app.example.com");
});

test("gemini proxy rate-limits each client to 20 requests a minute", async () => {
  const handler = geminiNoKeys();
  const headers = { "x-forwarded-for": `203.0.113.10, 10.0.0.1` };

  for (let i = 0; i < 20; i++) {
    const res = await call(handler, createRequest({ headers, body: promptBody }));
    assert.notEqual(res.statusCode, 429, `request ${i + 1} should not be limited`);
  }
  const limited = await call(handler, createRequest({ headers, body: promptBody }));
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.headers["Retry-After"], "60");

  const otherClient = await call(handler, createRequest({ body: promptBody }));
  assert.notEqual(otherClient.statusCode, 429);
});

test("gemini proxy validates the prompt and enforces the length cap", async () => {
  const handler = geminiNoKeys();

  for (const body of [{}, { prompt: "" }, { prompt: 42 }]) {
    const res = await call(handler, createRequest({ body }));
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { error: "Missing prompt" });
  }

  const atCap = await call(handler, createRequest({ body: { prompt: "a".repeat(MAX_PROMPT_LENGTH) } }));
  assert.equal(atCap.statusCode, 503, "a prompt at the cap is accepted and reaches the model chain");

  const overCap = await call(handler, createRequest({ body: { prompt: "a".repeat(MAX_PROMPT_LENGTH + 1) } }));
  assert.equal(overCap.statusCode, 413);
});

test("gemini proxy reports 'not configured' with Retry-After when no AI key is set", async () => {
  const res = await call(geminiNoKeys(), createRequest({ body: promptBody }));

  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, { error: "AI is not configured." });
  assert.equal(res.headers["Retry-After"], "60");
});

test("gemini proxy returns the model's JSON text and model id on success", async () => {
  const requests: Array<{ url: string; body: { messages?: Array<{ content: string }>; temperature?: number } }> = [];
  const restoreFetch = withFakeFetch(async (input, init) => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Sure: {"add_tags":["tool_use"]}' } }] }), { status: 200 });
  });

  try {
    const handler = createGeminiHandler({ allowedOrigins: [], env: { GROQ_API_KEY: "test-groq-key", GROQ_MODEL: "test-model" } });
    const res = await call(handler, createRequest({ body: { prompt: "Classify this task", temperature: 0.3 } }));

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { text: '{"add_tags":["tool_use"]}', model: "groq:test-model" });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.temperature, 0.3);
    assert.ok(requests[0].body.messages?.some((message) => message.content === "Classify this task"));
  } finally {
    restoreFetch();
  }
});

test("send-report proxy reports missing Resend settings with 500", async () => {
  for (const options of [{ apiKey: undefined }, { fromEmail: undefined }]) {
    const { handler, sent } = createEmailHandler(options);
    const res = await call(handler, createRequest({ body: validReport }));
    assert.equal(res.statusCode, 500);
    assert.equal(sent.length, 0);
  }
});

test("send-report proxy rate-limits each client to 5 emails a minute", async () => {
  const { handler, sent } = createEmailHandler();
  const headers = { "x-forwarded-for": "203.0.113.20" };

  for (let i = 0; i < 5; i++) {
    const res = await call(handler, createRequest({ headers, body: validReport }));
    assert.equal(res.statusCode, 200, `email ${i + 1} should be sent`);
  }
  const limited = await call(handler, createRequest({ headers, body: validReport }));
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.headers["Retry-After"], "60");
  assert.equal(sent.length, 5);
});

test("send-report proxy validates recipient, attachment and subject before sending", async () => {
  const { handler, sent } = createEmailHandler();
  const cases: Array<[string, Record<string, unknown>, number]> = [
    ["missing recipient", { ...validReport, to: undefined }, 400],
    ["malformed recipient", { ...validReport, to: "not-an-email" }, 400],
    ["recipient list", { ...validReport, to: ["sam@example.com"] }, 400],
    ["missing attachment", { ...validReport, pdfBase64: "" }, 400],
    ["attachment over the cap", { ...validReport, pdfBase64: pdfOfLength(MAX_PDF_BASE64_LENGTH + 1) }, 413],
    ["attachment that is not a PDF (a zip file)", { ...validReport, pdfBase64: "UEsDBBQAAAAI" }, 400],
    ["attachment that is not base64", { ...validReport, pdfBase64: "JVBERi0<script>" }, 400],
    ["missing subject", { ...validReport, subject: "" }, 400],
    ["subject over the cap", { ...validReport, subject: "s".repeat(MAX_SUBJECT_LENGTH + 1) }, 400]
  ];

  for (const [label, body, expectedStatus] of cases) {
    const res = await call(handler, createRequest({ body }));
    assert.equal(res.statusCode, expectedStatus, label);
  }
  assert.equal(sent.length, 0);

  const atCaps = await call(
    handler,
    createRequest({ body: { ...validReport, pdfBase64: pdfOfLength(MAX_PDF_BASE64_LENGTH), subject: "s".repeat(MAX_SUBJECT_LENGTH) } })
  );
  assert.equal(atCaps.statusCode, 200, "values at the caps are accepted");
});

test("send-report proxy sends one escaped, truncated email with the PDF attached", async () => {
  const { handler, sent } = createEmailHandler();
  const longSummary = `<script>alert("x")</script>${"b".repeat(MAX_TEXT_FIELD_LENGTH)}`;

  const res = await call(handler, createRequest({ body: { ...validReport, taskSummary: longSummary, overallScoreDisplay: 4 } }));

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { ok: true });
  assert.equal(sent.length, 1);
  const [email] = sent;
  assert.equal(email.from, "Prototype <reports@example.com>");
  assert.deepEqual(email.to, ["sam@example.com"]);
  assert.equal(email.subject, validReport.subject);
  assert.deepEqual(email.attachments, [{ filename: "MSI360-Risk-Score-Report.pdf", content: validReport.pdfBase64 }]);
  assert.ok(!email.html.includes("<script>"));
  assert.ok(email.html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
  assert.ok(!email.html.includes("b".repeat(MAX_TEXT_FIELD_LENGTH)), "task summary is cut to the field limit");
  assert.ok(email.html.includes("<strong>Overall score:</strong> </li>"), "a non-string field is left blank");
  assert.ok(email.html.includes(validReport.generatedDate));
});

test("send-report proxy answers 502 when Resend reports an error or cannot be reached", async () => {
  const rejected = createSendReportHandler({
    apiKey: "test-resend-key",
    fromEmail: "reports@example.com",
    allowedOrigins: [],
    sendEmail: async () => ({ error: { message: "domain not verified" } })
  });
  const unreachable = createSendReportHandler({
    apiKey: "test-resend-key",
    fromEmail: "reports@example.com",
    allowedOrigins: [],
    sendEmail: async () => {
      throw new Error("network down");
    }
  });

  const rejectedRes = await call(rejected, createRequest({ body: validReport }));
  assert.equal(rejectedRes.statusCode, 502);
  assert.deepEqual(rejectedRes.body, { error: "Failed to send email" });

  const unreachableRes = await call(unreachable, createRequest({ body: validReport }));
  assert.equal(unreachableRes.statusCode, 502);
  assert.deepEqual(unreachableRes.body, { error: "Failed to reach Resend API" });
});
