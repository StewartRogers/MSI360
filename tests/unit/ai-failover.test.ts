/**
 * Unit coverage for the /api/gemini failover chain: the provider-agnostic loop
 * (api/_failover.ts), the env-driven model chain (api/_providers.ts) and the
 * proxy's pure helpers (api/gemini.ts). Live Gemini/Groq calls are exercised
 * manually per docs/MSI360_Sprint_Test_Cases.md.
 */
import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { AiError, AI_MESSAGES, generateWithFailover, type Model } from "../../api/_failover";
import { DEFAULT_MODELS, GROQ_API_URL, modelChain } from "../../api/_providers";
import { DEFAULT_BUDGET_MS, MAX_BUDGET_MS, MIN_BUDGET_MS, parseJsonObjectText, reserveFor, resolveBudgetMs } from "../../api/gemini";

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

type CountedModel = Model & { calls: number };

function model(id: string, reply: () => Promise<string | undefined>, extra: Partial<Model> = {}): CountedModel {
  const m: CountedModel = {
    id,
    timeoutMs: 20_000,
    calls: 0,
    async call() {
      m.calls++;
      return reply();
    },
    ...extra
  };
  return m;
}

const ok = (text = '{"ok":true}') => async () => text;
const fail = (status: number) => async () => {
  throw httpError(status);
};

const base = {
  lastResort: [] as Model[],
  budgetMs: 60_000,
  reserveMs: 20_000,
  pausesMs: [0, 0],
  parse: parseJsonObjectText
};

beforeEach(() => {
  mock.method(console, "warn", () => {});
  mock.method(console, "info", () => {});
  mock.method(console, "error", () => {});
});

afterEach(() => {
  mock.restoreAll();
});

test("failover returns the first usable answer", async () => {
  const a = model("a", ok());
  const result = await generateWithFailover({ ...base, regular: [a] });
  assert.equal(result.model, "a");
  assert.equal(result.value, '{"ok":true}');
  assert.equal(a.calls, 1);
});

test("failover moves to the next model when one is busy or has a server error", async () => {
  for (const status of [429, 503, 500]) {
    const a = model("a", fail(status));
    const b = model("b", ok());
    const result = await generateWithFailover({ ...base, regular: [a, b] });
    assert.equal(result.model, "b", `status ${status}`);
  }
});

test("failover retries a busy model on the next pass", async () => {
  let attempts = 0;
  const a = model("a", async () => {
    attempts++;
    if (attempts === 1) throw httpError(503);
    return '{"ok":true}';
  });
  const result = await generateWithFailover({ ...base, regular: [a] });
  assert.equal(result.model, "a");
  assert.equal(a.calls, 2);
});

test("failover never asks a model again after an unusable reply or a 404", async () => {
  const notJson = model("not-json", ok("not json at all"));
  const unknown = model("unknown", fail(404));
  const busy = model("busy", fail(503));
  await assert.rejects(generateWithFailover({ ...base, regular: [notJson, unknown, busy] }), (err: unknown) => err instanceof AiError && err.status === 503);
  assert.equal(notJson.calls, 1);
  assert.equal(unknown.calls, 1);
  assert.equal(busy.calls, 3);
});

test("failover skips a failing optional model but stops on a failing required one", async () => {
  const groq = model("groq", fail(401), { optional: true });
  const b = model("b", ok());
  assert.equal((await generateWithFailover({ ...base, regular: [groq, b] })).model, "b");

  const required = model("required", fail(401));
  const never = model("never", ok());
  await assert.rejects(
    generateWithFailover({ ...base, regular: [required, never] }),
    (err: unknown) => err instanceof AiError && err.status === 502 && err.message === AI_MESSAGES.unavailable
  );
  assert.equal(never.calls, 0);
});

test("failover keeps last-resort models for the final pass", async () => {
  const a = model("a", fail(503));
  const last = model("last", ok());
  const result = await generateWithFailover({ ...base, regular: [a], lastResort: [last] });
  assert.equal(result.model, "last");
  assert.equal(a.calls, 3);
  assert.equal(last.calls, 1);
});

test("failover reports 503 when no model is configured and 502 when every reply was unusable", async () => {
  await assert.rejects(generateWithFailover({ ...base, regular: [] }), (err: unknown) => err instanceof AiError && err.status === 503 && err.message === AI_MESSAGES.notConfigured);
  await assert.rejects(generateWithFailover({ ...base, regular: [model("a", ok("[1,2]"))] }), (err: unknown) => err instanceof AiError && err.status === 502);
});

test("model chain orders Gemini primary, fallbacks, Groq, then last resort", () => {
  const chain = modelChain({ text: "Return JSON", temperature: 0.1 }, { GEMINI_API_KEY: "g", GROQ_API_KEY: "q" });
  assert.deepEqual(
    chain.regular.map((m) => m.id),
    ["gemini:gemini-3.5-flash-lite", "gemini:gemini-3.1-flash-lite", `groq:${DEFAULT_MODELS.groq}`]
  );
  assert.deepEqual(chain.lastResort.map((m) => m.id), [`gemini:${DEFAULT_MODELS.lastResort}`]);
  assert.equal(chain.regular[2].optional, true);
});

test("model chain honours env overrides, drops duplicates and leaves out missing providers", () => {
  const overridden = modelChain(
    { text: "x", temperature: 0 },
    { GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini-3.1-flash-lite", GEMINI_LAST_RESORT_MODELS: "" }
  );
  assert.deepEqual(overridden.regular.map((m) => m.id), ["gemini:gemini-3.1-flash-lite", "gemini:gemini-3.5-flash-lite"]);
  assert.deepEqual(overridden.lastResort, []);

  const groqOnly = modelChain({ text: "x", temperature: 0 }, { GROQ_API_KEY: "q", GROQ_MODEL: "llama-test" });
  assert.deepEqual(groqOnly.regular.map((m) => m.id), ["groq:llama-test"]);
  assert.deepEqual(modelChain({ text: "x", temperature: 0 }, {}), { regular: [], lastResort: [] });
});

test("providers send the key in a header and return the reply text", async () => {
  const requests: Array<{ url: string; init: RequestInit }> = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    const body = url === GROQ_API_URL
      ? { choices: [{ message: { content: '{"from":"groq"}' } }] }
      : { candidates: [{ content: { parts: [{ text: '{"from":"gemini"}' }] } }] };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const chain = modelChain({ text: "Return JSON", temperature: 0.3 }, { GEMINI_API_KEY: "gem-key", GROQ_API_KEY: "groq-key", GEMINI_FALLBACK_MODELS: "" });
  const signal = new AbortController().signal;

  assert.equal(await chain.regular[0].call(signal), '{"from":"gemini"}');
  assert.ok(!requests[0].url.includes("gem-key"), "Gemini key must not be in the URL");
  assert.equal((requests[0].init.headers as Record<string, string>)["x-goog-api-key"], "gem-key");

  assert.equal(await chain.regular[1].call(signal), '{"from":"groq"}');
  assert.equal((requests[1].init.headers as Record<string, string>).Authorization, "Bearer groq-key");
  const groqBody = JSON.parse(String(requests[1].init.body));
  assert.equal(groqBody.temperature, 0.3);
  assert.match(groqBody.messages[0].content, /JSON/);
});

test("providers surface the HTTP status so the loop can tell busy from broken", async () => {
  mock.method(globalThis, "fetch", async () => new Response("overloaded", { status: 503 }));
  const [gemini] = modelChain({ text: "x", temperature: 0 }, { GEMINI_API_KEY: "g" }).regular;
  await assert.rejects(gemini.call(new AbortController().signal), (err: unknown) => (err as { status?: number }).status === 503);
});

test("parseJsonObjectText accepts JSON objects, tolerates stray text and rejects the rest", () => {
  assert.equal(parseJsonObjectText('{"a":1}'), '{"a":1}');
  assert.equal(parseJsonObjectText('Here you go:\n```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(parseJsonObjectText("[1,2]"), undefined);
  assert.equal(parseJsonObjectText("no json"), undefined);
  assert.equal(parseJsonObjectText(""), undefined);
});

test("resolveBudgetMs clamps the browser's budget and reserveFor leaves room for the last resort", () => {
  assert.equal(resolveBudgetMs(undefined), DEFAULT_BUDGET_MS);
  assert.equal(resolveBudgetMs("27000"), DEFAULT_BUDGET_MS);
  assert.equal(resolveBudgetMs(27_000), 27_000);
  assert.equal(resolveBudgetMs(1_000), MIN_BUDGET_MS);
  assert.equal(resolveBudgetMs(600_000), MAX_BUDGET_MS);
  assert.ok(reserveFor(27_000) >= 5_000);
  assert.ok(reserveFor(MAX_BUDGET_MS) < MAX_BUDGET_MS);
});

test("api/ runtime imports of sibling files end in .js so Vercel's ESM loader can resolve them", () => {
  // package.json sets "type": "module", and Vercel compiles each api/ file to
  // its own .js without bundling, so `from "./_failover"` fails at runtime with
  // ERR_MODULE_NOT_FOUND even though bundled tests and the build pass.
  for (const file of readdirSync("api").filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(`api/${file}`, "utf8");
    for (const match of source.matchAll(/^import (?!type )[^;]*?from "(\.[^"]+)";/gm)) {
      assert.ok(match[1].endsWith(".js"), `api/${file} imports "${match[1]}" without a .js extension`);
    }
  }
});
