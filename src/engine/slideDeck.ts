import type { BaselineSnapshot, ClientQuestion, DraftBrief } from './types';

export type SlideThemeKey = 'cream' | 'emerald' | 'crisp';

export type SlideLayoutKind = 'cover' | 'two_column' | 'key_values' | 'bullets';

export interface SlideColumnSection {
  heading: string;
  items: string[];
  tone?: 'emerald' | 'cobalt' | 'amber' | 'slate';
}

export interface SlideKeyValueRow {
  label: string;
  value: string;
  badge?: string;
}

export interface BriefSlide {
  id: string;
  layout: SlideLayoutKind;
  eyebrow: string;
  title: string;
  subtitle: string;
  statusBadge?: string;
  /** Used in 'two_column' and 'cover' metric cards */
  leftSection?: SlideColumnSection;
  rightSection?: SlideColumnSection;
  /** Used in 'key_values' and 'cover' summary pills */
  rows?: SlideKeyValueRow[];
  /** Used in 'bullets' custom slides */
  bullets?: string[];
  footerNote: string;
}

export interface SlideThemePalette {
  key: SlideThemeKey;
  label: string;
  bg: string;
  surface: string;
  surfaceSoft: string;
  border: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  secondaryAccent: string;
  secondarySoft: string;
}

export const SLIDE_THEMES: Record<SlideThemeKey, SlideThemePalette> = {
  cream: {
    key: 'cream',
    label: 'App Cream',
    bg: '#faf9f2',
    surface: '#ffffff',
    surfaceSoft: '#f6f4ea',
    border: '#e3decb',
    ink: '#191918',
    inkMuted: '#656358',
    accent: '#034f46',
    accentSoft: '#edf6f3',
    accentBorder: '#b3dcd0',
    secondaryAccent: '#4d65ff',
    secondarySoft: '#eff2ff',
  },
  emerald: {
    key: 'emerald',
    label: 'Deep Emerald',
    bg: '#033c35',
    surface: '#064e45',
    surfaceSoft: '#05443c',
    border: '#1c6d63',
    ink: '#fffff3',
    inkMuted: '#cbe0da',
    accent: '#9cf0da',
    accentSoft: '#0a5e54',
    accentBorder: '#288a7d',
    secondaryAccent: '#a5b4fc',
    secondarySoft: '#164552',
  },
  crisp: {
    key: 'crisp',
    label: 'Crisp White',
    bg: '#ffffff',
    surface: '#f8fafc',
    surfaceSoft: '#f1f5f9',
    border: '#e2e8f0',
    ink: '#0f172a',
    inkMuted: '#475569',
    accent: '#034f46',
    accentSoft: '#edf6f3',
    accentBorder: '#b3dcd0',
    secondaryAccent: '#4d65ff',
    secondarySoft: '#eff2ff',
  },
};

function stripDraftTag(val: string): string {
  return val.replace(/\s*\(Drafted\s*[—-]\s*needs client sign-off\)\s*$/i, '').trim();
}

function capitalizeText(s: string): string {
  const t = s.trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = capitalizeText(item);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function buildEditableSlidesFromBrief(
  brief: DraftBrief,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = []
): BriefSlide[] {
  const openFieldsCount = brief.fields.filter((f) => f.isTbc || f.draftByBuilder).length;
  const overviewField = brief.fields.find((f) => f.key === 'projectSummary');
  const detailFields = brief.fields.filter((f) => f.key !== 'projectSummary');

  const statusText = baseline
    ? `Agreed Scope · Locked ${baseline.lockedAt}${baseline.respondentName ? ` · Signed off by ${baseline.respondentName}` : ''}`
    : openFieldsCount === 0
      ? 'Scope Ready · Pending Final Lock'
      : `Draft Scope · ${openFieldsCount} Open Item${openFieldsCount === 1 ? '' : 's'} TBC`;

  const footer = brief.title || 'BriefReady Project Brief';

  const getFieldValue = (key: string) => {
    const f = brief.fields.find((item) => item.key === key);
    if (!f || f.isTbc) return 'To be confirmed';
    return stripDraftTag(f.value);
  };

  // Slide 1: Cover & Key Highlights
  const coverSlide: BriefSlide = {
    id: 'slide-cover',
    layout: 'cover',
    eyebrow: 'BriefReady · Scope Deck',
    title: brief.title.trim() || 'Project Brief',
    subtitle: overviewField?.value?.trim() || 'Client-verified project scope and delivery plan.',
    statusBadge: statusText,
    rows: [
      { label: 'Target Timeline', value: getFieldValue('timeline') },
      { label: 'Budget Terms', value: getFieldValue('budgetTerms') },
      { label: 'Audience / Goal', value: getFieldValue('targetAudience') },
      { label: 'Tech & Hosting', value: getFieldValue('techHosting') },
    ],
    footerNote: footer,
  };

  // Slide 2: Deliverables & Interactive Features
  const deliverables = dedupeStrings(brief.deliverables.map((d) => d.text));
  const features = dedupeStrings(brief.features.map((f) => f.text));

  const scopeSlide: BriefSlide = {
    id: 'slide-scope',
    layout: 'two_column',
    eyebrow: 'Scope & Architecture',
    title: 'What We Are Building',
    subtitle: 'Confirmed deliverables and interactive functionality traced directly to client requirements.',
    leftSection: {
      heading: 'Confirmed Deliverables',
      items: deliverables.length > 0 ? deliverables : ['To be confirmed with client'],
      tone: 'emerald',
    },
    rightSection: {
      heading: 'Interactive Features',
      items: features.length > 0 ? features : ['No custom interactive workflows specified yet'],
      tone: 'cobalt',
    },
    footerNote: footer,
  };

  // Slide 3: Delivery Parameters, Tech Stack & Responsibilities
  const paramRows: SlideKeyValueRow[] = detailFields.map((f) => ({
    label: f.label,
    value: f.isTbc ? 'To be confirmed' : stripDraftTag(f.value),
    badge: f.signedOffBy
      ? `Signed by ${f.signedOffBy}`
      : f.draftByBuilder
        ? 'Builder Draft'
        : f.isTbc
          ? 'TBC'
          : 'Confirmed',
  }));

  const nonBudgetConstraints = brief.constraints.filter(
    (c) =>
      !/^[$£€₹]|^(?:under|up to|max|around)\s+[$£€₹\d]/i.test(c.text.trim()) &&
      !/\b(logo|brand\s+(?:colors|guidelines|kit|book))\b/i.test(c.text)
  );
  for (const c of nonBudgetConstraints) {
    paramRows.push({ label: 'Standard / Constraint', value: capitalizeText(c.text), badge: 'Constraint' });
  }
  for (const r of brief.responsibilities) {
    paramRows.push({ label: 'Team / Client Duty', value: capitalizeText(r.text), badge: 'Responsibility' });
  }

  const paramsSlide: BriefSlide = {
    id: 'slide-params',
    layout: 'key_values',
    eyebrow: 'Execution Plan',
    title: 'Timeline, Tech & Responsibilities',
    subtitle: 'Commercial constraints, ownership duties, and technical sign-offs for v1 delivery.',
    rows: paramRows,
    footerNote: footer,
  };

  // Slide 4: Out of Scope Boundaries & Next Steps / Open Questions
  const exclusions = dedupeStrings(brief.exclusions.map((e) => e.text));
  const activeQuestions = openQuestions
    .filter((q) => q.included)
    .map((q) => `${q.topic}: ${q.question}`);

  const boundariesSlide: BriefSlide = {
    id: 'slide-boundaries',
    layout: 'two_column',
    eyebrow: 'Guardrails & Sign-Off',
    title: 'Boundaries & Open Confirmations',
    subtitle: 'Explicit v1 exclusions keep estimates predictable; unresolved questions block scope lock.',
    leftSection: {
      heading: 'Explicitly Out of Scope',
      items: exclusions.length > 0 ? exclusions : ['None stated — add phase exclusions if needed'],
      tone: 'slate',
    },
    rightSection: {
      heading: activeQuestions.length > 0 ? 'Questions Before Final Lock' : 'Scope Sign-Off Status',
      items:
        activeQuestions.length > 0
          ? activeQuestions
          : ['All core scope decisions confirmed — ready to build and review follow-ups in Check Extra Work.'],
      tone: activeQuestions.length > 0 ? 'amber' : 'emerald',
    },
    footerNote: footer,
  };

  return [coverSlide, scopeSlide, paramsSlide, boundariesSlide];
}

export function createBlankSlide(footerNote: string, indexNum: number): BriefSlide {
  return {
    id: `slide-custom-${Date.now()}`,
    layout: 'bullets',
    eyebrow: `Custom Slide · ${String(indexNum).padStart(2, '0')}`,
    title: 'Key Takeaways & Next Steps',
    subtitle: 'Add milestone notes, pricing tiers, or client review checkpoints here.',
    bullets: [
      'Review wireframe layout within 48 hours of handoff',
      'Client delivers brand assets & copy prior to staging review',
      'Additional requested features after lock quoted as Change Order',
    ],
    footerNote,
  };
}
