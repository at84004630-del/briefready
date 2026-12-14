# BriefReady — Zero-Assumption Request-to-Brief Studio

BriefReady converts messy client emails, Slack messages, meeting transcripts, PDFs, DOCX files, and short prompts into **quote-verified project briefs**, **structured deliverables checklists**, **60-second client sign-off links**, and **change-order defenses**—without silently guessing missing project decisions.

- **Live Web App:** [https://briefready-opal.vercel.app/](https://briefready-opal.vercel.app/)
- **Source Repository:** [https://github.com/at84004630-del/briefready](https://github.com/at84004630-del/briefready)
- **Final Product Deck (12 Slides):** [`docs/BriefReady_CodeAstra2026_Pitch_Deck.pdf`](docs/BriefReady_CodeAstra2026_Pitch_Deck.pdf) · [`Speaker Notes`](docs/BriefReady_CodeAstra2026_Pitch_Deck.md)

---

## Why BriefReady Exists

When a client writes *"Build a modern website quickly"*, two costly failures happen:

1. **Manual guesswork under quoting pressure:** Builders silently assume page count, assets, timeline, and hosting terms.
2. **Unconstrained AI hallucination:** Generic LLMs invent a plausible 5-page brief cleanly formatting assumptions that the client never agreed to.

BriefReady enforces **quote-backed clarity**:
- Every confirmed deliverable, exclusion, and ambiguous phrase links directly by character offset to exact client wording.
- Unsettled items stay explicitly labeled **`To be confirmed`** until resolved by the builder or signed off by the client.
- Optional Hybrid AI extraction runs behind client-side PII masking (`[EMAIL_n]`, `[PHONE_n]`, `[SECRET_n]`) and passes through a deterministic verbatim-quote gate (`verifyAndMergeHybridClaims`) that rejects any claim missing a real client quote.

---

## Three Round-2 Improvements Delivered in Full

| # | Committed Improvement | Implemented Behavior & Files |
|---|---|---|
| **1** | **Hosted Shareable Client Card Links & Asynchronous Sign-Off Sync** | `POST /api/cards` creates a sanitized 7-day `/card/<token>` URL stored via `@vercel/blob` (`api/_lib/cardStore.ts`). Clients open `ClientCardPage.tsx` on mobile or desktop without signing in, tap option pills, enter an approval name, and submit (`409` conflict-guarded). Clicking **Check Status** syncs signed answers straight into the brief and saves the agreed plan (`src/components/DecisionCardView.tsx`, `api/_lib/cardHandler.ts`). |
| **2** | **Server-Side Relay for Zero-CORS Webhooks & Keyless Hybrid AI (With Quote Gate Preserved)** | `POST /api/webhook-push` forwards structured project summaries to Slack, Linear, Zapier, or n8n without browser CORS blocks while blocking HTTP, localhost, private RFC1918, metadata IPs, and IPv6-mapped SSRF targets (`api/_lib/webhookRelay.ts`). `POST /api/analyze-hybrid` runs rate-limited Gemini & Groq cascades cleanly (`api/_lib/hybridRelay.ts`) with local PII redaction and verbatim-quote validation preserved (`src/engine/hybridClient.ts`). |
| **3** | **Portable Workspace Snapshots, Custom Domain Checklists & Multi-Format Export** | Export/restore full `.briefready.json` project backups stripping `manageSecret` (`src/engine/snapshot.ts`), author and persist custom 9-point domain checklists (`src/components/CustomRubricModal.tsx`, `src/engine/customDomains.ts`), and export binary Project Brief PDFs, editable 16:9 App-Themed Slide Deck PDFs (`src/components/SlideDeckModal.tsx`, `src/engine/pdfWriter.ts`), Word `.doc`, Markdown `.md`, and plain text `.txt`. |

Plus post-Round-2 polish & judge-readiness additions:
- **Split-Screen Login Experience & Studio Session Auth:** HMAC-SHA256 signed `HttpOnly` session cookies (`api/auth/[action].ts`), interactive product showcase + login-page-only Demo Account (`src/components/LoginPage.tsx`), Google ID-token backend verification (`handleGoogleLoginRequest`, automatically shown in the UI when `GOOGLE_CLIENT_ID` is configured), and zero-auth bypass kept intact for `/card/<token>`.
- **Reliable Multi-Channel Brief Delivery:** Smart line-boundary URL fitting so Gmail/Outlook/Mail App retain the actual brief instead of dropping text, synchronous clipboard backup, popup-block detection, and the **Preview & Edit Message** modal (`src/components/SendMessagePreviewModal.tsx`).

---

## Complete Feature List

- **Guided Entry & Ingestion:** Editorial split-screen login with 1-click Demo Studio entry, drag-and-drop file ingestion (`.eml`, `.pdf`, `.docx`, `.txt`, `.md`, `.vtt`, `.srt`, `.html`, `.briefready.json`), email header/signature/quote-reply hygiene (`src/engine/sanitizer.ts`), and 4 built-in realistic examples.
- **Interactive Verbatim Inspector:** Color-coded source highlights (`Confirmed`, `Unclear`, `Excluded`), **Focus Risks** vs **All Quotes** toggle, and click-to-jump finding citations (`src/components/VerbatimViewer.tsx`).
- **9-Point Scope Check & Inline Resolution:** Domain rubrics (`Website`, `SaaS`, `E-Commerce`, `Internal Tool`, plus custom saved checklists), conflict/contradiction detector (`Schedule vs Complexity`, `Budget vs Scope`), quick option chips + custom inline answer box (`src/components/AuditPanel.tsx`).
- **60-Second Client Sign-Off (Live & Hosted Links):** Step-by-step client flow (`DecisionCardStepper.tsx`) running locally during calls or shared remotely via `/card/<token>`.
- **Final Brief, Project Checklist & Multi-Format Export:** Inline editing, `Save Agreed Plan`, interactive `ChecklistPanel.tsx`, and one-click export to **Brief PDF**, **16:9 Slide Deck PDF**, **Word (.doc)**, **Print**, **Plain Text (.txt)**, **Markdown (.md)**, and **`.briefready.json`**.
- **2. Check Extra Work (Scope-Creep Shield):** Compares follow-up client requests against the saved plan into 3 tiers (**Included**, **Needs Clarification**, **Extra Work — Quote Separately**) and drafts editable pushback replies (`ScopeCreepPanel.tsx`) sendable via Gmail, Outlook, Mail App, WhatsApp, or SMS.

---

## Architecture

```text
briefready/
├── api/
│   ├── auth/[action].ts          Unified session, demo login, Google ID-token & logout endpoint
│   ├── cards/                    Create (POST) & Read/Submit/Revoke (GET/POST/DELETE) card routes
│   ├── analyze-hybrid.ts         Serverless AI extraction relay (Gemini + Groq failover)
│   ├── webhook-push.ts           Zero-CORS webhook forwarder with SSRF protections
│   └── _lib/                     Pure Web-Standard handlers, HMAC session cookies, Blob store, rate limiter
├── src/
│   ├── App.tsx                   Auth gate + Studio shell (1. Check a Request / 2. Check Extra Work)
│   ├── main.tsx                  Public /card/<token> route + main app mount
│   ├── components/               Modular UI panels & native <dialog> modals
│   ├── engine/                   Deterministic analyzer, sanitizer, extractors, rubric, PDF/slide writers
│   ├── hooks/                    useAuthSession, useBriefWorkspace, useModalDialog, usePopoverMenu
│   ├── services/                 Typed fetch clients (authApi, shareCardApi, relayApi)
│   ├── shared/                   Request/response & state TypeScript contracts
│   └── utils/                    Clipboard/popup-safe dispatchers & canvas PDF rasterizer
├── tests/                        10 Vitest suites (67 tests) covering analyzer, sanitizer, auth, APIs, edge cases & exports
├── docs/                         Pitch Deck PDF & submission architecture records
├── vercel.json                   SPA + /api/(.*) routing config
└── vite.config.ts                Vite 5 build + local API dev/preview middleware parity
```

---

## Getting Started (Clone & Run Locally)

### Prerequisites
- **Node.js 18+** (tested on Node 20 in CI) and **npm**

### Quick Start

```bash
git clone https://github.com/at84004630-del/briefready.git
cd briefready
npm install
npm run dev
```

Open **`http://127.0.0.1:5173/`**.

> Local dev works immediately with zero `.env` secrets required: Vite mounts the exact same `/api/auth/*`, `/api/cards/*`, `/api/analyze-hybrid`, and `/api/webhook-push` middleware locally (with an in-memory card store when `BLOB_READ_WRITE_TOKEN` is unset) and displays demo credentials directly on the login screen.

### Optional Environment Configuration

Copy `.env.example` to `.env.local` (for local runs) or configure in Vercel Project Settings:

| Variable | Purpose | Required? |
|---|---|---|
| `AUTH_SESSION_SECRET` | Signs `HttpOnly` auth cookies via HMAC-SHA256 | Recommended in production |
| `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` | Enables Google Identity Services sign-in (shown in UI when set) | Optional |
| `BLOB_READ_WRITE_TOKEN` | Persists 7-day `/card/<token>` sign-off cards in Vercel Blob | Required in production for hosted links |
| `GEMINI_API_KEY` / `GROQ_API_KEY` | Enables keyless Hybrid AI review (`/api/analyze-hybrid`) | Optional |

### Scripts & Automated Checks

```bash
npm run typecheck   # Strict TypeScript compilation check (`tsc --noEmit`)
npm test            # Runs all Vitest test suites (tests/*.test.ts)
npm run build       # Production TypeScript + Vite bundle verification
npm run preview     # Serves production dist/ locally with API middleware
```

---

## Roadmap (Post-Hackathon)

1. **Workspace Cloud Sync & Team Library:** Store saved project briefs and custom checklists per user/organization in Postgres/KV alongside the current portable `.briefready.json` format.
2. **E-Signature & Stripe Deposit Handoff:** Attach deposit links and tamper-evident audit receipts once a client signs `/card/<token>`.
3. **Bi-Directional Linear / Jira Issue Creation:** Promote checked brief deliverables directly into sprint tickets using scoped OAuth connections.

---

## License & Tooling Disclosure

- Built cleanly with React 18, TypeScript 5.6, Vite 5.4, Vitest 2.1, `@vercel/blob`, and `lucide-react`.
- Released under the [MIT License](LICENSE).
