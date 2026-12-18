# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev              # Vite dev server at http://127.0.0.1:5173/
npm run build            # tsc + vite build (run before commits)
npm test                 # typecheck + automated tests
npm run typecheck        # TypeScript only
npm run test:automated   # Node test runner + esbuild (no Jest/Vitest)
```

No linter is configured. Code quality relies on TypeScript strict mode and tests.

## Architecture

**React 18 / TypeScript 5 / Vite 8 prototype** deployed to Vercel. No database, no router, no state library. All UI state lives in `App.tsx` via `useState`. Gemini API calls are proxied through a Vercel serverless function (`api/gemini.ts`) to keep the API key server-side. The app is a single-page progressive flow: onboarding -> assessment questions -> scoring -> PDF report download (optionally emailed via Resend, proxied through `api/send-report.ts`).

### Key directories

- **`api/`** -- Vercel serverless functions (`gemini.ts` proxies the AI chain with model and Groq failover via `_failover.ts`/`_providers.ts`, `send-report.ts` emails the PDF report via Resend). Request/response types live in `_vercel-types.ts` (no `@vercel/node` package). `_origin.ts` holds the shared origin check. Each proxy's default export is built by a factory (`createGeminiHandler`, `createSendReportHandler`) so `tests/unit/proxy-handlers.test.ts` can pass its own settings and fakes. `api/` is outside `tsconfig.json`; only the files the unit tests import (`send-report.ts`, `gemini.ts`, `_origin.ts`, `_failover.ts`, `_providers.ts`) get typechecked
- **`src/data/`** -- Question definitions (`questions.ts`, imported through the `catalog.ts` barrel), risk factors and tag taxonomy (`tags.ts`), 40+ translation files (`translations/`)
- **`src/logic/`** -- Business logic: `questionnaire/` (routing, AI interpretation, pre-answering), `scoring/` (risk calculation), `ai/` (Gemini client)
- **`src/report/`** -- PDF generation with `@react-pdf/renderer`. Entry: `reportActions.ts` -> `ReportDocument.tsx`
- **`src/config/`** -- Tunable constants: AI thresholds (`aiConfig.ts`), scoring bands (`scoringConfig.ts`), UI timing (`uiConfig.ts`)
- **`src/ui/`** -- React screens and components. `components/PreviewToggle.tsx` is the prototype Desktop / Mobile preview bar (phone-sized iframe, desktop 768px+ only, mounted in `main.tsx` outside `App`; off with `VITE_PREVIEW_TOGGLE=off`). `components/PrototypeNotice.tsx` is the English-only "Prototype only" dialog that must be confirmed on every page load (nothing is stored); the copy of the app in the Mobile preview frame skips it so it is asked once. `components/DisclaimerFooter.tsx` is the English-only "not affiliated with WorkSafeBC" footer on every screen, kept out of the translation files on purpose
- **`tests/`** -- Unit and integration tests using Node built-in `test` module

### Core data flow

1. User answers are drafted, then committed on Continue click (draft/commit separation in `answerSelection.ts`)
2. Committed answers recompute routing tags -> new questions become visible (`questionRouting.ts`)
3. After task description (Q3), Gemini interprets text into routing tags + pre-fills high-confidence answers
4. Scoring averages per-factor question scores, applies psychosocial multiplier, caps at 4 (`scoreAssessment.ts`)
5. PDF report assembles scores + guidance + AI analysis into downloadable document

### AI integration

AI calls go through a Vercel serverless proxy at `api/gemini.ts`. The API keys stay server-side. The proxy walks a failover chain (Gemini primary, Gemini fallbacks, Groq if `GROQ_API_KEY` is set, then a slow last-resort Gemini model) inside a deadline the browser sends as `budgetMs`, and returns `{ text, model }`. Three workflows:
- **Task interpretation** (`aiTaskInterpretation.ts`): free text -> routing tags + missing details
- **Pre-answering** (`preAnswering.ts`): auto-fill answers at >= 0.9 confidence
- **Report analysis** (`reportAnalysis.ts`): background paragraph for PDF

All AI is optional -- local fallback rules in `taskFallbackRules.ts` handle failures.

The proxy is hardened: same-origin fallback when `ALLOWED_ORIGINS` is unset (fails closed, not open), a 20 req/60s per-IP in-memory rate limit, and a 20000-character prompt cap (pre-answer prompts routinely run 10-15k characters, so this only guards against pathological input).

### Email report delivery

`src/report/sendReportEmail.ts` renders the same client-side PDF used by "Download PDF", base64-encodes it, and POSTs it to `api/send-report.ts`, which sends it via Resend (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`). Triggered from the Email screen's Continue action only when an address was entered; the send is best-effort and never blocks navigation to the report screen on failure. The proxy reuses the same hardening pattern as `api/gemini.ts` (same-origin fallback, `ALLOWED_ORIGINS`), plus a stricter 5 req/60s per-IP rate limit, a 4,000,000-character base64 attachment cap, and a PDF-only attachment check (base64 must start with `JVBERi0`, i.e. `%PDF-`). While `RESEND_FROM_EMAIL` points at Resend's shared testing domain (`onboarding@resend.dev`), delivery is restricted to the Resend account's own email address until a custom domain is verified.

## Key conventions

- The product is always written **MSI360** (no space; never "MSI 360" or the old name "ErgoCheck") and is not translated. MSISafe is the organization: the header shows the MSISafe logo beside "MSI360"
- Question IDs match source questionnaire (`question-1` through `question-42`)
- `VITE_GEMINI_ENABLED` is a boolean flag only -- the real API key is server-side (`GEMINI_API_KEY`)
- Translations: `en.ts` is the reference; other languages fall back to English
- Partial translations use `withEnglishFallback`; translator CSVs round-trip via `scripts/translation-sheet.mjs` (`hur` Halkomelem is a test entry)
- In `api/`, runtime imports of sibling files must end in `.js` (`from "./_failover.js"`): `package.json` is `"type": "module"` and Vercel compiles each file without bundling, so an extensionless import crashes the function with `ERR_MODULE_NOT_FOUND` even though tests and the build pass
- Layout: the column width is the `--app-width` variable in `src/ui/styles/base.css` (phones `min(100%, 440px)`; 768px+ one third of the window, min 600px). Use `100%`, not `100vw`, for widths: `100vw` includes the scrollbar and causes horizontal scrolling. Desktop-only rules go in `@media (min-width: 768px)`, short-screen spacing in `@media (max-height: 800px)` (both in `screens.css`)
- After changing tests, update `docs/MSI360_Sprint_Test_Cases.md`
- After changing behavior/structure, update `README.md` (including file hierarchy)
- See `AGENTS.md` for development guidelines

## Environment

Client-side (`.env.local`):
```
VITE_GEMINI_ENABLED=true
# VITE_PREVIEW_TOGGLE=off   # optional: hide the Desktop / Mobile preview bar
```

Server-side (Vercel project settings):
```
GEMINI_API_KEY=your_real_key
GEMINI_MODEL=gemini-3.5-flash-lite        # optional; also GEMINI_FALLBACK_MODELS, GEMINI_LAST_RESORT_MODELS
GROQ_API_KEY=your_real_key                # optional failover provider; also GROQ_MODEL
ALLOWED_ORIGINS=https://your-domain.vercel.app
RESEND_API_KEY=your_real_key
RESEND_FROM_EMAIL="Prototype <onboarding@resend.dev>"
```
