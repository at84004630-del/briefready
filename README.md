# BriefReady

Browser-local project scoping workbench that converts unstructured client requests (emails, Slack messages, call transcripts, or short prompts) into quote-verified gap audits, editable project briefs, deliverables checklists, 60-second Client Decision Cards, and Baseline v1 scope-creep checks.

## Problem & Core Invariant

Short intake messages often omit page counts, user flows, asset ownership, hosting responsibility, and firm dates. Traditional proposals or unconstrained AI summaries frequently guess defaults silently.

BriefReady enforces **quote-backed scoping**:

1. Confirmed requirements, exclusions, and vague phrasing are linked by character offset to verbatim client quotes.
2. Unsettled decisions remain explicitly marked **`To be confirmed`** until the client signs off.
3. Optional AI extractions pass through a deterministic verbatim-quote check (`verifyAndMergeHybridClaims`); claims without an exact match in the client's message are rejected.

## Architecture

```text
src/
├── App.tsx                       Main workspace layout and mode switching (Scope vs Follow-up)
├── hooks/
│   ├── useBriefWorkspace.ts      Workspace state, localStorage persistence, baseline lock & exports
│   └── useModalDialog.ts         Native <dialog> lifecycle and outside-backdrop dismissal
├── utils/
│   └── browser.ts                Clipboard, file download, and pointer hit-testing helpers
├── components/
│   ├── AuditPanel.tsx            Priority-sorted gaps, 9-point scope check breakdown, domain selector
│   ├── BriefEditor.tsx           Inline editable brief fields, TBC toggles, Markdown export & v1 lock
│   ├── ChecklistPanel.tsx        Actionable deliverables & discovery-gate checklist
│   ├── QuestionsPanel.tsx        Prioritised client questions, email preview, mailto export
│   ├── DecisionCardView.tsx      60-second client sign-off modal that updates & locks Baseline v1
│   ├── ScopeCreepPanel.tsx       Follow-up diff against Baseline v1 + Change-Order reply generator
│   ├── ImportModal.tsx           Inbound .eml / Slack JSON / .vtt importer & optional AI/webhook setup
│   └── VerbatimViewer.tsx        Interactive quote-highlighted view of the raw request
└── engine/
    ├── sanitizer.ts              Email reply/signature stripping & local PII masking
    ├── lexicon.ts                Domain rubrics & ambiguity detection rules
    ├── extractors.ts             Sentence/span extraction with negation and question filtering
    ├── briefBuilder.ts           Decision evaluation, brief/checklist/question generation & sign-off
    ├── riskAndDiff.ts            Ambiguity spread, contradiction detection & Baseline v1 scope diffing
    ├── analyzer.ts               Main deterministic pipeline & span aggregator
    ├── hybridClient.ts           Optional Gemini Interactions cascade with verbatim-quote verification
    ├── exporters.ts              Markdown, JSON webhook, and mailto export builders
    ├── samples.ts                Built-in evaluation requests
    └── types.ts                  Shared TypeScript contracts
```

## Getting Started

Prerequisites: Node.js 18+ and npm.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173/`. All core parsing, diffing, and storage run offline in the browser with no backend required.

## Verification

```bash
npm run typecheck
npm test
npm run build
```

## Project Documentation (CodeAstra India 2026)

- **Live Demo:** https://briefready-opal.vercel.app/
- [Pitch Deck (12-Slide PDF)](docs/BriefReady_CodeAstra2026_Pitch_Deck.pdf) · [Speaker Outline](docs/BriefReady_CodeAstra2026_Pitch_Deck.md)
- [Submission Plan (Markdown)](docs/BriefReady_Round1_Submission_Plan.md)
- [Submission Plan (PDF)](docs/BriefReady_Round1_Submission_Plan.pdf)

## Stack & Tooling Disclosure

In accordance with CodeAstra India 2026 guidelines:

- **Core Frameworks & Libraries:** React 18, TypeScript 5.6, Vite 5.4, Vitest 2.1, Lucide React (`lucide-react`), Google Fonts (`Figtree`, `EB Garamond`, `JetBrains Mono`).
- **Optional External AI API:** Supports user-supplied Gemini API or proxy integration for supplemental requirement extraction behind local PII masking and strict verbatim-quote verification; the application operates 100% deterministically offline by default.
- **License:** [MIT](LICENSE)
