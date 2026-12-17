// Provider-agnostic model failover, ported from Diamond Draft
// (src/lib/server/ai/failover.ts, which follows the same loop as SpotSafe).
// The leading underscore keeps Vercel from deploying this file as a function;
// api/gemini.ts imports it.
//
// Free-tier models only get spare capacity, so any of them can answer 503 "high
// demand" at any moment. Rather than fail fast, walk a chain of models several
// times with growing pauses, all inside one deadline that ends before the
// caller gives up. Slow or low-cap models are kept for the final pass, with
// time held back for them.
//
// Per failure:
//  - busy (429/503), other 5xx, or a stuck attempt   -> next model (retried next pass)
//  - unusable reply (empty / not JSON / wrong shape)  -> next model, not asked again
//  - 404 (model ID unknown to this key)               -> next model, not asked again
//  - an optional model (a failover) fails otherwise   -> skip it for this request
//  - a required model fails otherwise (4xx, network)  -> stop with 502

export type Model = {
  /** Shown in logs, e.g. "gemini:gemini-3.5-flash-lite". */
  id: string;
  /** Cap for one attempt. */
  timeoutMs: number;
  /** A failover: never the reason a request fails. */
  optional?: boolean;
  /** Returns the raw reply text. Errors should carry `status` when they come from HTTP. */
  call: (signal: AbortSignal) => Promise<string | undefined>;
};

/** A failure whose message is safe to show users, with the HTTP status to return. */
export class AiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "AiError";
  }
}

export type FailoverOptions<T> = {
  /** Tried on every pass, in order. */
  regular: Model[];
  /** Slow or low daily cap: final pass only. */
  lastResort: Model[];
  /** Whole-call deadline. Keep under the route's maxDuration. */
  budgetMs: number;
  /** Held back at the end of the budget for the last-resort models. */
  reserveMs: number;
  /** Pauses before passes 2..n; passes = pausesMs.length + 1. */
  pausesMs: number[];
  /** Parse and check a reply. Return undefined if it is unusable. */
  parse: (text: string) => T | undefined;
  /** Prefix for log lines. */
  label?: string;
};

export const MIN_ATTEMPT_MS = 5_000;

export const AI_MESSAGES = {
  notConfigured: "AI is not configured.",
  busy: "AI is busy right now. Wait a minute and try again.",
  unavailable: "AI is unavailable right now. Please try again later.",
  timeout: "AI took too long. Please try again.",
} as const;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

export async function generateWithFailover<T>(
  opts: FailoverOptions<T>,
): Promise<{ value: T; model: string; ms: number }> {
  const label = opts.label ?? "AI";
  const start = Date.now();
  const deadline = start + opts.budgetMs;
  const regularDeadline = deadline - (opts.lastResort.length ? opts.reserveMs : 0);
  const skipped = new Set<string>();
  let busy: number | undefined;
  let fault = false;

  if (opts.regular.length === 0 && opts.lastResort.length === 0) {
    throw new AiError(503, AI_MESSAGES.notConfigured);
  }

  async function attempt(m: Model, until: number): Promise<T | undefined> {
    const room = until - Date.now();
    if (skipped.has(m.id) || room < MIN_ATTEMPT_MS) return undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(m.timeoutMs, room));
    try {
      const text = await m.call(ctrl.signal);
      const value = text ? opts.parse(text) : undefined;
      if (value !== undefined) return value;
      // Same input would likely get the same reply: move on, don't ask this model again.
      fault = true;
      skipped.add(m.id);
      console.warn(`${label}: ${m.id} gave an unusable reply; not asking it again`);
    } catch (err) {
      const status = statusOf(err);
      if (ctrl.signal.aborted) {
        console.warn(`${label}: ${m.id} timed out`);
      } else if (status === 429 || status === 503) {
        busy = status;
        console.warn(`${label}: ${m.id} busy (${status})`);
      } else if (status !== undefined && status >= 500) {
        fault = true;
        console.warn(`${label}: ${m.id} server error (${status})`);
      } else if (status === 404 || m.optional) {
        // A model ID this key can't reach, or a broken failover: the problem
        // belongs to this model only, so the rest of the chain carries on.
        fault = true;
        skipped.add(m.id);
        console.error(`${label}: ${m.id} failed; skipping it for this request`, err);
      } else {
        console.error(`${label}: ${m.id} failed`, err);
        throw new AiError(502, AI_MESSAGES.unavailable);
      }
    } finally {
      clearTimeout(timer);
    }
    return undefined;
  }

  const left = (ms: Model[]) => ms.some((m) => !skipped.has(m.id));
  const passes = opts.pausesMs.length + 1;
  for (let pass = 0; pass < passes; pass++) {
    if (!left(opts.regular) && !left(opts.lastResort)) break;
    const finalPass = pass === passes - 1;
    if (pass > 0 && left(opts.regular)) {
      // Never pause into the last-resort reserve.
      await sleep(Math.min(opts.pausesMs[pass - 1], Math.max(0, regularDeadline - Date.now())));
    }
    const tries: Array<readonly [Model, number]> = opts.regular.map((m) => [m, regularDeadline] as const);
    if (finalPass) tries.push(...opts.lastResort.map((m) => [m, deadline] as const));
    for (const [m, until] of tries) {
      const value = await attempt(m, until);
      if (value !== undefined) {
        const ms = Date.now() - start;
        console.info(`${label}: answered by ${m.id} (pass ${pass + 1}, ${ms} ms)`);
        return { value, model: m.id, ms };
      }
    }
  }

  if (busy !== undefined) throw new AiError(busy, AI_MESSAGES.busy);
  if (fault) throw new AiError(502, AI_MESSAGES.unavailable);
  throw new AiError(504, AI_MESSAGES.timeout);
}
