# MSI360

MSI360 is a **React/TypeScript prototype** for a mobile-first musculoskeletal injury (MSI) risk assessment tool, deployed to Vercel. It is designed for phones and lays out as a wider desktop app on screens 768px and wider. It renders questions from local TypeScript data, keeps answers in browser memory, and uses the Gemini API (via a serverless proxy) for intelligent text-answer interpretation and pre-filling of follow-up questions. The app generates a comprehensive PDF report in the browser with risk scores, category analyses, and actionable guidance, which can optionally be emailed to the worker via Resend.

**There is no database in this version.** Assessment state lives in browser memory. Gemini API calls are proxied through a Vercel serverless function (`api/gemini.ts`) to keep the API key server-side; the PDF report email is sent through a second serverless function (`api/send-report.ts`) using Resend, keeping that API key server-side as well.

## Quick Start

### Prerequisites
- Node.js 24.x (24.22.1 or later)
- npm

### Development

```bash
npm install
npm run dev
```

Open: `http://127.0.0.1:5173/`

### Production Build

```bash
npm run build
```

### Testing

Run the full test suite (typecheck + automated tests):
```bash
npm test
```

Individual commands:
```bash
npm run typecheck           # TypeScript type checking
npm run test:automated     # Automated unit and integration tests
```

## Tech Stack

| Technology | Purpose |
|---|---|
| **React 18** | UI framework |
| **TypeScript 5** | Type-safe code |
| **Vite 8** | Fast build tool and dev server |
| **@react-pdf/renderer** | Browser-side PDF generation |
| **Gemini API** (Groq optional failover) | AI text interpretation, pre-answering, and report analysis |
| **Vercel serverless functions** | `api/` proxies that keep the AI and email API keys server-side |
| **Resend** | Emails the PDF report (optional) |
| **Vercel Analytics** | Page-visit analytics |
| **Azure Translator** | Planned for future language translation |

## Project Overview

### Architecture

MSI360 follows a component-driven architecture with clear separation of concerns:

- **`src/App.tsx`** — Root component managing the assessment flow state machine and AI coordination
- **`src/ui/screens/`** — Screen-level components (onboarding, assessment, results)
- **`src/ui/components/`** — Reusable UI components (buttons, controls, headers)
- **`src/logic/`** — Core business logic (scoring, routing, AI integration)
- **`src/data/`** — Static question catalog, translations, and configuration
- **`src/report/`** — PDF generation and report data modeling
- **`src/config/`** — Tunable prototype constants

### Assessment Flow

The assessment uses a **single-page progressive flow**:

1. **Prototype notice** (must be confirmed) → **Intro** → **Language Selection** → **Role** → **Time in Role** → **Description** (explains the questions that follow) → **Task Description**
2. AI interpretation runs after task description
3. **Height** → **Dynamic Assessment Questions** (routed by tags and previous answers)
4. **Score Summary** → **Email Entry** (optionally sends the PDF report via Resend) → **Report Download** → **Submit** → **Complete**

## Environment Variables

### Client-side (`.env.local`)

```env
VITE_GEMINI_ENABLED=true
# VITE_PREVIEW_TOGGLE=off   # hides the Desktop / Mobile preview bar (on by default)

# Planned for later (not currently integrated)
VITE_AZURE_TRANSLATOR_KEY=your_azure_translator_key_here
VITE_AZURE_TRANSLATOR_REGION=canadacentral
VITE_AZURE_TRANSLATOR_ENDPOINT=https://api.cognitive.microsofttranslator.com
```

### Server-side (Vercel project settings)

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google Gemini API key (never exposed to browser) |
| `GROQ_API_KEY` | No | Groq API key; adds Groq as a failover provider when Gemini is busy (never exposed to browser) |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `GEMINI_LAST_RESORT_MODELS`, `GROQ_MODEL` | No | Override the failover chain (defaults in `api/_providers.ts`: `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then Groq `qwen/qwen3.8-27b`, then `gemini-3.6-flash` as a last resort) |
| `ALLOWED_ORIGINS` | No | Comma-separated allowed origins for both proxies (e.g. `https://msi-360.vercel.app`). If unset, the proxies fall back to same-origin-only requests instead of accepting any origin. |
| `RESEND_API_KEY` | Yes (for email) | Resend API key (never exposed to browser) |
| `RESEND_FROM_EMAIL` | Yes (for email) | Sender address, e.g. `"Prototype <onboarding@resend.dev>"` for Resend's shared testing domain, or a `"Name <sam@example.com>"` address on a verified domain in production. While using the shared testing domain, Resend only delivers to the email address on the Resend account itself. |

⚠️ **Important:** The Gemini and Resend API keys are kept server-side in Vercel serverless proxies. `VITE_GEMINI_ENABLED` is a boolean flag only — do not put either real API key in any `VITE_` variable. **Never commit `.env.local`**.

## Project Structure

```
AGENTS.md                              # Development guidelines
README.md                              # This file
CLAUDE.md                              # Claude Code guidance
LICENSE                                # MIT license
.env.local.template                    # Copy to .env.local for local settings
.hintrc                                # webhint editor settings
image-list.txt                         # List of question image file names (reference only; not read by the app)
package.json                           # Dependencies and scripts
tsconfig.json                          # TypeScript configuration
vite.config.ts                         # Vite build configuration
vercel.json                            # Vercel deployment configuration
index.html                             # HTML entry point

api/
  _failover.ts                         # Provider-agnostic model failover loop (ported from Diamond Draft)
  _origin.ts                           # Shared ALLOWED_ORIGINS / same-origin check for both proxies
  _providers.ts                        # Gemini/Groq model chain built from env vars
  _vercel-types.ts                     # Local VercelRequest/VercelResponse types (no @vercel/node dependency)
  gemini.ts                            # Vercel serverless AI proxy (Gemini with model and Groq failover)
  send-report.ts                       # Vercel serverless proxy that emails the PDF report via Resend

docs/
  MSI360_Sprint_Test_Cases.md         # Automated and manual test coverage
  project-documents/                  # Course/client records (sprint plans, minutes, presentation, source spreadsheets); reference only
  translations/
    hur.csv                           # Halkomelem translator worksheet (test entry)

public/
  icons/                              # SVG and image icons
  images/
  msisafe-logo.svg                    # MSISafe header logo
  favicon.ico                         # Browser tab icon (16/32/48 px)
  favicon.svg                         # Scalable browser tab icon
  apple-touch-icon-180.png            # iPhone/iPad home-screen icon

scripts/
  run-tests.mjs                       # Test runner with esbuild
  translation-sheet.mjs               # Export/import translator CSV worksheets

src/
  App.tsx                             # Root component and state coordinator
  main.tsx                            # React entry point
  types.ts                            # Global TypeScript types
  vite-env.d.ts                       # Vite environment types
  
  app/
    questionAssets.ts                 # Onboarding and assessment question IDs
    types.ts                          # App-domain types
  
  config/
    aiConfig.ts                       # Gemini API defaults, timeouts, thresholds
    emailConfig.ts                    # Email report request timeout and subject
    scoringConfig.ts                  # Score interpretation thresholds
    uiConfig.ts                       # UI constants (toast duration, etc.)
  
  data/
    catalog.ts                        # Barrel: re-exports questions, languages, sections, risk factors, tags
    languages.ts                      # Supported languages and RTL metadata
    questions.ts                      # Question definitions: options, risk scores, routing tags
    reportReferences.ts               # Report generation reference data
    sections.ts                       # Assessment section groupings
    tags.ts                           # Risk factors, routing tags and taxonomy
    translationText.ts                # Localized question text with English fallback
    translations/
      index.ts                        # Translation index
      en.ts                           # English (primary language)
      hur.ts                          # Halkomelem test entry (generated, mostly English fallback)
      withEnglishFallback.ts          # Layers partial translations over English
      [other languages].ts            # Additional language translations
  
  logic/
    ai.ts                             # Public AI facade
    ai/
      fallbackToast.ts               # AI fallback notice logic
      geminiClient.ts                # Gemini API request handling
      valueUtils.ts                  # AI response parsing utilities
    
    questionnaire/
      aiTaskInterpretation.ts        # Task description → tags + missing details
      answerSelection.ts             # Answer commit and draft logic
      assessmentFlow.ts              # Assessment progression and routing
      flow.ts                        # Question visibility and progress
      preAnswering.ts                # Pre-fill suggestions from AI
      questionRouting.ts             # Tag-based routing logic
      taskFallbackRules.ts           # Fallback tag rules without AI
    
    scoring/
      scoreAssessment.ts             # Risk score calculation
      scorePresentation.ts           # Score display formatting
  
  report/
    BodyDiagramSvg.tsx              # Body diagram SVG component
    ReportDocument.tsx              # React PDF document structure
    reportActions.ts                # PDF download orchestration
    reportAnalysis.ts               # AI-generated analysis block
    reportAssets.ts                 # Report icons and assets
    reportData.ts                   # Report data model
    reportDocumentComponents.tsx    # PDF layout components
    reportDocumentStyles.ts         # PDF styling
    reportGuidance.ts               # Risk guidance and actions
    sendReportEmail.ts              # Emails the rendered PDF via /api/send-report
  
  ui/
    styles.css                      # Global styles
    styles/
      base.css                      # Base element styles
      components.css                # Component styles
      screens.css                   # Screen layout styles
      preview.css                   # Desktop / Mobile preview bar styles
    components/
      ActionButtons.tsx             # Next/Back/Continue buttons
      AnswerControls.tsx            # Answer input controls
      AppHeader.tsx                 # Header: MSISafe logo + MSI360 product name, and progress
      DisclaimerFooter.tsx          # "Not affiliated with WorkSafeBC" notice on every screen
      PrototypeNotice.tsx           # "Prototype only" dialog people must confirm on arrival
      prototypeNoticeState.ts       # Its wording and the preview-frame check
      PreviewToggle.tsx             # Prototype Desktop / Mobile preview bar
      previewToggleState.ts         # Preview devices, saved choice, phone scaling
    screens/
      AssessmentScreen.tsx          # Main assessment question screen
      OnboardingScreens.tsx         # Intro, language, role, task description
      ResultScreens.tsx             # Score, email, report, submit, complete

types/
  node-test.d.ts                     # Node test runner types

tests/
  integration/
    assessment-flow.test.ts         # End-to-end assessment logic
  unit/
    ai.test.ts                      # AI response parsing
    ai-failover.test.ts             # Proxy failover loop, model chain, budget clamping
    answer-selection.test.ts        # Answer commit logic
    disclaimer.test.ts              # Non-affiliation notice wording
    prototype-notice.test.ts        # Prototype dialog wording, skipped in our own preview frame
    loading-state.test.ts           # Loading state handling
    preview-toggle.test.ts          # Preview bar saved choice, phone scaling, same-origin frame path
    proxy-handlers.test.ts          # Both API proxies: origin, method, rate limit, validation, responses
    report-data.test.ts             # Report data generation
    report-document.test.ts         # PDF structure
    routing.test.ts                 # Tag-based routing
    score-presentation.test.ts      # Score display formatting
    scoring.test.ts                 # Risk calculation
    send-report.test.ts             # Email validation, size cap, escaping, rate limiting
    translations.test.ts            # Every language defines every English key
```

## Branding

MSISafe is the organization and MSI360 is the product. The header on every screen shows the MSISafe logo, a thin divider, and the product name **MSI360** (`BrandLockup` in `src/ui/components/AppHeader.tsx`, styles in `base.css`). The product name is always written **MSI360**, with no space, in every language; it is a brand and is not translated.

## Disclaimer

Every screen ends with a small footer: "MSISafe and MSI360 are not affiliated with, endorsed by, or sponsored by WorkSafeBC." It is one fixed English sentence (`src/ui/components/DisclaimerFooter.tsx`), deliberately kept out of the translation files so the legal wording is identical in every language.

On arrival, a **Prototype only** dialog (`src/ui/components/PrototypeNotice.tsx`, wording in `prototypeNoticeState.ts`) says the app is an unvalidated prototype that is not professional advice, and that business decisions or changes to work, equipment, or workplaces need a qualified professional first. It must be confirmed with **I understand**: there is no close button, Escape is ignored, and the page behind it is inert (native `<dialog>` with `showModal()`). It shows on every page load (a refresh, a new tab, a new visit); nothing is remembered. The copy of the app inside the Mobile preview frame skips it, since the page around the frame has already asked (`shouldShowPrototypeNotice`); a frame on another site still shows it. Like the footer it is English-only, since it appears before a language is chosen.

## Layout and Responsiveness

The app is one centered column (`.app-shell`), sized by the `--app-width` variable in `src/ui/styles/base.css`:

- **Phones and windows narrower than 768px:** a phone-width column, `min(100%, 440px)`. It uses `100%` of the body rather than `100vw`, because `100vw` includes a desktop browser's vertical scrollbar and made scrolling pages 15px too wide (with a horizontal scrollbar) in the phone preview.
- **768px and wider:** a desktop layout, one third of the window and never narrower than 600px (600px at 1440px wide, 640px at 1920px). Text blocks that have phone-sized fixed widths fill the wider column, and action buttons sit side by side (Back on the left, Continue on the right; the report screen's Download PDF, Email Report and Done share one row) instead of stacking (`src/ui/styles/screens.css`). Continue stays first in the DOM, so it is still first in keyboard order, and right-to-left languages mirror the order.
- **Screens 800px tall or less** (small Androids, and most phones once the browser's toolbars show): a `max-height: 800px` block in `screens.css` tightens the vertical spacing, so short screens (intro, language, single-choice questions, email, report ready) fit without scrolling at the preview's Phone 390x844, Small Android 360x740 and Large phone 430x932 sizes. Long questions still scroll.
- **Scroll position:** every new screen or question scrolls back to the top of the page (an effect in `App.tsx` on the step and question index).

### Touch Screens

Rules under `@media (pointer: coarse)` in `src/ui/styles/components.css` apply only on phones and tablets: text fields use 16px text (iOS Safari zooms into any field with smaller text and stays zoomed), and answer rows and the intro "What is an MSI?" link get larger tap areas through padding offset by negative margins, so the layout does not move. The email field uses `type="email"` with autocapitalize and autocorrect off. Checked at iPhone 16 (393x852), iPhone 17 / 16 Pro / 17 Pro (402x874), and Pro Max (440x956) sizes: no horizontal scrolling or clipped content on any screen.

## Desktop / Mobile Preview

On screens 768px and wider, a **Prototype preview** bar at the top switches between **Desktop** (the normal page) and **Mobile**, which loads the app into a phone-sized iframe (390, 360 or 430 px wide, scaled to fit the window) so the `max-width: 439px` breakpoint behaves as on a real device. The choice and phone size are remembered in `localStorage` (`msi360.preview`).

- The desktop app stays mounted under the phone, so its progress survives a trip to Mobile. The phone is a separate copy of the app that starts at the intro screen; switching back to Desktop asks before discarding answers entered there.
- The bar is hidden on phones and inside its own frame, is English-only team tooling, and Vercel Analytics only runs in the top-level page so previews don't double-count visits.
- If the window narrows below 768px while Mobile is on, the preview switches back to Desktop (the bar disappears at that width, so the phone could not be dismissed otherwise).
- While shown, the bar sets the `--preview-bar-height` CSS variable, which `.app-shell` subtracts from its full-window height so pages still fit without scrolling. `.app-shell` is a flex column: each screen's `.page-with-actions` grows to fill what the header and disclaimer footer leave.
- The phone frame only loads same-origin paths (`toFramePath`), so a link like `https://app//evil.example/` cannot pull another site into it.
- Turn it off for a deployment with `VITE_PREVIEW_TOGGLE=off` (read at build time).

## Question Data & Localization

### Question Structure

Question definitions live in `src/data/questions.ts` (application code imports them through the `src/data/catalog.ts` barrel) and include:

- Question IDs (mirrored from source doc: `question-1` through `question-42`)
- Question type (`multi_choice` or `text`)
- Section assignment
- Display condition tags (when to show the question)
- Option IDs and grouped structure
- Placeholder risk score mappings for each option
- AI instructions for text questions

Question IDs stay synchronized with the source questionnaire. When question order or labels change, update both the catalog and this documentation.

### Question Text & Translations

Language-specific content lives in `src/data/translations/*.ts`:

- `en.ts` is the primary reference language
- Other language files export hard-coded localized text for app labels, section names, and questions
- `getQuestionText()` falls back to English for missing fields, but ready languages should be complete

#### Adding a New Language

1. Create `src/data/translations/[lang-code].ts`
2. Export a `Translation` object matching the English structure
3. Add the language to `src/data/translations/index.ts`
4. Add it to `languages` in `src/data/languages.ts` with the native display name
5. If the language is written right to left, add its code to `rtlLanguageCodes` in `src/data/languages.ts`
6. Run `npm test`; `tests/unit/translations.test.ts` fails if any English key is missing from the new file

#### Translator Worksheets

For translators who do not edit code, export a CSV worksheet, have it filled in, and import it:

```bash
node scripts/translation-sheet.mjs export <lang-code> docs/translations/<lang-code>.csv
node scripts/translation-sheet.mjs import <lang-code> docs/translations/<lang-code>.csv <fileName>
```

Each row has the string key, where it appears, the English text, and a `translation` column. Blank translation cells fall back to English through `withEnglishFallback`, so a partly finished sheet still produces a working language. Then register the file in `translations/index.ts` and `languages.ts` as above. Languages with no national flag (such as Indigenous languages) omit `flag` and `flagCode` and show a neutral placeholder.

#### Halkomelem Test Entry

`hur` (Halkomelem) is a non-production test of hosting an Indigenous language. Only the language screen heading (the three dialect names: Hul'q'umi'num', hən̓q̓əmin̓əm̓, Halq'eméylem), a character check line, and "Huy ch q'u" on the completion screen are in Halkomelem; everything else is English until a fluent speaker completes `docs/translations/hur.csv`. hən̓q̓əmin̓əm̓ spelling uses tall combining marks (U+0313), so `base.css` gives headings more line spacing under `:lang(hur)` to stop them colliding with the line above.

The language screen, task-analysis messages, and "no additional questions" message are all translated. The intro screen appears before a language is chosen, so it stays in English, and the PDF report is English only by design. The page `lang` attribute follows the selected language for screen readers.

### Assessment Flow & Draft Answers

During the assessment, option selections are treated as **draft answers** until the worker clicks Continue. Routing tags and follow-up questions recompute only after that commit, preventing in-progress selections from triggering unwanted rerouting.

### Scored vs. Context-Only Factors

- **Current symptom/discomfort questions** (Q9, Q10) are kept for routing and report context but do **not** contribute to risk scores
- **Scored risk factors** (`riskFactors` in `src/data/tags.ts`): contact stress, force, awkward posture, repetition, and environmental factors (vibration, glare, seeing fine detail, cold, overtime, and tight deadlines)
- **Psychosocial questions** (Q7, Q8, Q41, Q42) feed a hidden multiplier on the composite score; Q41 and Q42 also score under environmental factors

## Gemini Integration

The AI code lives in these files:

| Location | Purpose |
|---|---|
| `src/logic/ai.ts` | Public AI facade |
| `src/logic/ai/geminiClient.ts` | Gemini API requests |
| `src/logic/questionnaire/aiTaskInterpretation.ts` | Task description → routing tags |
| `src/logic/questionnaire/preAnswering.ts` | Pre-fill answer suggestions |
| `src/report/reportAnalysis.ts` | Report analysis block |

### Task Description Workflow

After the worker enters a free-text task description (any language or mixed), Gemini processes it in two conservative passes:

#### Pass 1: Tag Extraction

Sends: worker's task description

Returns:
```json
{
  "normalized_answer_en": "string",
  "add_tags": ["manual_handling"],
  "missing_details": ["Approximate object weight"],
  "confidence": 0.8,
  "notes": "short explanation"
}
```

- Only predefined tags from `tagTaxonomy` are accepted (exact canonical IDs, never translated labels)
- High-confidence tags route to relevant follow-up questions
- On API failure or missing key: app uses local fallback rules from `taskFallbackRules.ts`

#### Pass 2: Pre-Answer Suggestions

Sends: worker's original description + eligible follow-up questions + valid option IDs

Returns:
```json
{
  "auto_answers": [
    {
      "question_id": "question-6",
      "value": "mostly_sit",
      "confidence": 0.92,
      "evidence": "Sitting at a desk",
      "notes": "The worker explicitly described sitting at a desk."
    }
  ]
}
```

- Client accepts only high-confidence matches (≥ threshold from `aiConfig.ts`)
- Suggestions must exactly match catalog question IDs, option IDs, and group IDs
- Evidence must be grounded in the worker's text
- Pre-answers never overwrite user-entered onboarding answers

#### UI Feedback

- After task submission: spinner and disabled nav buttons until both passes complete
- If either call fails/times out: app continues with fallback behavior and shows a semi-transparent toast notice
- Report analysis runs in the background after Q4 (height) and completes independently

### Proxy Hardening (`api/gemini.ts`)

- **Origin check**: requests must match `ALLOWED_ORIGINS` if set, otherwise same-origin only (fail closed, not open). The rule lives in `api/_origin.ts` and is shared with `api/send-report.ts`
- **Testable handlers**: each proxy is built by a factory (`createGeminiHandler`, `createSendReportHandler`) that takes its settings; the default export reads them from the environment at load, and `tests/unit/proxy-handlers.test.ts` passes its own settings plus a fake `fetch` / email sender
- **Rate limiting**: in-memory sliding window, 20 requests/60s per client IP; returns `429` with `Retry-After`. Best-effort only — state resets on cold start and isn't shared across instances/regions
- **Prompt size cap**: rejects prompts over 20000 characters with `413` (pre-answer prompts, which embed every eligible follow-up question's label/option text as JSON, routinely run 10-15k characters for a normal task description)
- **No `@vercel/node` dependency**: request/response types come from `api/_vercel-types.ts` (the leading underscore keeps Vercel from deploying it as a function); Vercel provides the runtime

### Model Failover (`api/_failover.ts`, `api/_providers.ts`)

Free-tier models can answer `429`/`503` at any moment, so the proxy walks a chain of models instead of failing fast: `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), then `GEMINI_FALLBACK_MODELS` (default both Flash-Lite models, duplicates dropped), then Groq when `GROQ_API_KEY` is set, all retried for up to three passes with short pauses. `gemini-3.6-flash` (slow, small daily cap) is tried only on the final pass, with time held back for it.

- **Deadline**: the browser sends its own timeout minus 3 s as `budgetMs` (30 s for task analysis and pre-answering, 60 s for the report paragraph); the proxy clamps it to 10-55 s, and `vercel.json` gives the function a 60 s `maxDuration`
- **Per failure**: busy, 5xx or a timed-out attempt moves on and is retried next pass; an unusable (non-JSON-object) reply or a `404` model is not asked again; a failing Groq call is skipped; any other Gemini `4xx` stops with `502`
- **Response**: `{ text, model }`, where `text` is the reply's JSON object re-serialized; failures return `{ error }` with a user-safe message and the status (`429`/`503` busy, `502` unavailable, `504` timeout), and the browser falls back to local rules as before
- **Keys**: the Gemini key goes in the `x-goog-api-key` header, not the URL, so it stays out of request logs

## Email Report Delivery

The worker can optionally enter an email address on the Email screen; on Continue, `src/report/sendReportEmail.ts` renders the same PDF used by "Download PDF", base64-encodes it in the browser, and POSTs it to `api/send-report.ts`, which sends it through Resend. The send is best-effort — if it fails or times out, the app still advances to the report-ready screen (where the PDF can always be downloaded directly) and shows a dismissible toast notice instead of blocking navigation.

### Proxy Hardening (`api/send-report.ts`)

- **Origin check**: same fail-closed logic as `api/gemini.ts`, reusing the `ALLOWED_ORIGINS` env var
- **Rate limiting**: in-memory sliding window, 5 requests/60s per client IP (stricter than the Gemini proxy since sending mail is costlier and more abusable); returns `429` with `Retry-After`
- **Recipient validation**: rejects malformed email addresses with `400`
- **Attachment size cap**: rejects base64 PDF payloads over 4,000,000 characters (~2.9MB raw) with `413`, leaving headroom under Vercel's ~4.5MB request body limit
- **PDF-only attachment**: rejects (`400`) an attachment that is not valid base64 starting with `%PDF-` (`JVBERi0`), so the proxy can't be used to mail arbitrary files under the report's file name. The subject still comes from the browser
- **HTML escaping**: task summary, score, and date fields interpolated into the email body are HTML-escaped before use
- **Testing-domain limitation**: while `RESEND_FROM_EMAIL` uses Resend's shared testing domain (`onboarding@resend.dev`), Resend only delivers to the email address on the Resend account itself — verify a custom domain in Resend before sending to arbitrary recipients in production

## Scoring System

### Score Calculation

Risk scores are calculated in `src/logic/scoring/scoreAssessment.ts`:

1. **Per-question:** Max selected option score (if multiple options, take the highest)
2. **Per-risk-factor:** Average of question scores within that factor
3. **Base composite:** Average of all applicable risk factors
4. **Psychosocial adjustment:** Average of Q7, Q8, Q41, Q42 (if answered in conditional flow)
   - Multiplier applied to base composite, capped at 4
5. **Final score:** Base composite × psychosocial multiplier (or ≤ 4)

### Risk Factor Interpretation

Thresholds (in `src/config/scoringConfig.ts`):

| Averaged Factor Score | Interpretation |
|---|---|
| < 1.5 | Currently low risk associated with that factor |
| 1.5–2.4 | Possible risk of discomfort from that factor |
| 2.4–3.5 | Likely risk of discomfort from that factor |
| ≥ 3.5 | Known risk of pain and/or injury |

### Psychosocial Multiplier (Hidden Modifier)

Not a standalone report category, but a hidden score modifier:

- **Q7/Q8 mappings:** great extent = 1, some extent = 2, rarely = 3, not at all = 4
- **Q41/Q42 mappings:** never = 1, rarely = 2, sometimes = 3, frequently = 4
- **Calculation:** Average of whichever of the four questions were answered; if none were answered, the multiplier is 1
- **Multiplier** (`src/config/scoringConfig.ts`): average below 1.5 = ×1 (no change); 1.5 to below 2.4 = ×1.3; 2.4 or higher = ×1.6. The result is capped at 4

### Score Display Format

- **Overall composite:** Displayed as `X.X out of 4` (with "out of 4" text)
- **Category scores:** Compact `X.X / 4` format (slash with no surrounding text)

## PDF Report Generation

### Architecture

- **Orchestration:** `src/report/reportActions.ts` (browser-side download)
- **Document model:** `src/report/ReportDocument.tsx` (React PDF structure)
- **Data model:** `src/report/reportData.ts` and `src/report/reportAnalysis.ts`
- **Components:** `src/report/reportDocumentComponents.tsx` (layout & styling)
- **Styling:** `src/report/reportDocumentStyles.ts` (PDF-specific CSS)
- **Guidance:** `src/report/reportGuidance.ts` (risk explanations & actions)

### Report Sections

1. **Intro Page** — Report context (date, responder, job/task, height) from Q1–Q4
2. **Overview Page** — AI-generated analysis (if available) + worker's job-specific notes
3. **Category Scores** — Visual summary by risk factor
4. **Category Details** — Risk interpretation and suggested actions for scores ≥ 2
5. **Response Record** — Full English question text + selected answers (unshortened)

### Report Context Block

Derived from Q1 (role) and Q2 (time in role):
- Example: "Warehouse worker for 2 years" or "Nursing aide for 6–12 months"

### AI-Generated Analysis Block

- Runs asynchronously after Q4 (height)
- Uses only Q1–Q4 data (role, time, task, height)
- Includes fixed disclaimer about prototype status
- Optional; PDF downloads without it if Gemini is unavailable or fails

### Category Risk Guidance

Derived from selected answers contributing ≥ 2 to a category score:

- Scores of 4 = high priority (red)
- Scores of 3 = medium priority (orange)
- Scores of 2 = emerging risk (yellow)

Guidance references `src/report/reportGuidance.ts` and includes:
- Plain-language risk description
- Suggested workplace controls and modifications
- Links to ergonomic resources

### Report Assets

- Icons are centralized in `src/report/reportAssets.ts`
- Icon files: `public/icons/`
- Hierarchy-of-controls diagram: `public/images/hierarchy-of-controls.png`
- Logo: `public/msisafe-logo.svg`; favicons: `public/favicon.ico`, `public/favicon.svg`, `public/apple-touch-icon-180.png` (linked from `index.html`)

### Response Record Appendix

- Uses full English question text from `src/data/translations/en.ts`
- Do **not** abbreviate question text in this detailed section

## Configuration & Tuning

Frequently adjusted prototype constants are centralized:

### `src/config/aiConfig.ts`

- Browser request timeouts (the model chain itself is configured server-side in `api/_providers.ts`)
- Prompt temperatures
- Pre-answer confidence threshold (default ≥ 0.9)
- Report-analysis length limits
- Fallback provider IDs and confidence levels

### `src/config/emailConfig.ts`

- Email report request timeout
- Email subject line

### `src/config/scoringConfig.ts`

- Risk factor interpretation thresholds
- Psychosocial multiplier logic
- Default score values

### `src/config/uiConfig.ts`

- AI fallback toast visibility duration

**Note:** Question structure, option risk mappings, routing tags, and fallback rules intentionally remain in their domain files (`src/data/`, `src/logic/questionnaire/`) for easier maintenance and testing.

## Testing

### Test Organization

Tests live in `tests/` and use Node's built-in test runner with esbuild bundling:

| Test File | Focus |
|---|---|
| `integration/assessment-flow.test.ts` | End-to-end assessment progression, routing, drafts, and scoring |
| `routing.test.ts` | Tag-based routing logic |
| `answer-selection.test.ts` | Answer commit and draft logic |
| `scoring.test.ts` | Risk calculation |
| `score-presentation.test.ts` | Score display formatting |
| `ai.test.ts` | AI prompts, local fallback rules, and validation of AI answers |
| `ai-failover.test.ts` | Proxy model failover loop, model chain, and deadline clamping |
| `proxy-handlers.test.ts` | Both API proxies: origin, method, rate limit, validation, and responses |
| `send-report.test.ts` | Email validation, attachment cap, escaping, and rate limiting |
| `report-data.test.ts` | Report data generation |
| `report-document.test.ts` | PDF structure integrity |
| `loading-state.test.ts` | Loading and async state handling |
| `translations.test.ts` | Translation completeness against `en.ts` |
| `preview-toggle.test.ts` | Preview bar saved choice, phone scaling, and same-origin frame path |
| `prototype-notice.test.ts` | Prototype dialog wording and preview-frame check |
| `disclaimer.test.ts` | Non-affiliation footer wording |

### Test Coverage Focus

Current automated tests emphasize:
- Routing tag computation
- Visible question filtering
- Selected option score application
- Answer draft/commit separation
- Score aggregation and interpretation

### Running Tests

```bash
npm test                  # Full test suite
npm run typecheck         # TypeScript type check
npm run test:automated    # Automated tests only
```

### Maintaining Test Coverage

The maintained list of automated and manual sprint test cases lives in **`docs/MSI360_Sprint_Test_Cases.md`**.

**Update that file whenever automated tests are added, removed, renamed, or materially change.**

## Development Guidelines

See **`AGENTS.md`** for detailed development practices:

- Write clear, easy-to-read code following project best practices
- Include thorough comments for future handoff clarity
- Use descriptive variable, function, and class names
- Read the README before making changes
- Update the README when behavior, setup, usage, or project expectations change
- Update README file hierarchy when files are created/removed
- Run full test suite before submitting changes
- Fix all test failures before completing work
- Add or update unit tests for each pull request
- Keep `docs/MSI360_Sprint_Test_Cases.md` accurate after test changes

## Known Limitations

- Translations cover every English string (checked by `translations.test.ts`), except the Halkomelem (`hur`) test entry, which is mostly English; the PDF report is English-only by design
- Azure Translator API is not yet integrated
- The proxies' rate limits are in memory, so they reset on a cold start and are not shared across instances
- Gemini API calls are proxied through a Vercel serverless function; local dev requires `vercel dev` for AI features
- Later survey/review result pages are functional placeholders pending final UI designs
- Question grading mappings are prototype placeholders (subject to final grading review)
