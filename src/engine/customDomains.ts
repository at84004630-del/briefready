import { DECISION_CATALOG, DOMAIN_PACKS } from './lexicon';
import type { AmbiguitySpread, CustomDomainPack, DecisionDimensionKey, DomainPackKey } from './types';

export const CUSTOM_DOMAINS_STORAGE_KEY = 'briefready_custom_domains_v1';

const VALID_BUILTIN_DOMAINS = new Set<DomainPackKey>(['website', 'saas', 'ecommerce', 'internal_tool']);
const VALID_DECISION_KEYS = new Set<DecisionDimensionKey>(DECISION_CATALOG.map((d) => d.key));

export interface CustomRubricTemplate {
  templateId: string;
  baseDomain: DomainPackKey;
  label: string;
  shortLabel: string;
  description: string;
  minimalInterpretation: string;
  maximalInterpretation: string;
  domainOverrides: Partial<Record<DecisionDimensionKey, { label: string; defaultQuestion: string }>>;
}

/**
 * Ready-to-use studio templates beyond the 4 built-in packs so agencies can adapt BriefReady
 * for Mobile Apps, Brand Identity systems, or bespoke discovery gates in one click.
 */
export const CUSTOM_RUBRIC_TEMPLATES: CustomRubricTemplate[] = [
  {
    templateId: 'mobile_app',
    baseDomain: 'saas',
    label: 'Mobile App (iOS & Android)',
    shortLabel: 'Mobile App',
    description: 'Platform targets, offline sync, push notifications, app store review & maintenance.',
    minimalInterpretation: 'single-platform MVP build (e.g. iOS only) with standard auth & basic API integration',
    maximalInterpretation: 'dual-platform iOS + Android release with offline caching, push notifications, deep links & store ops',
    domainOverrides: {
      scope_pages: {
        label: 'Target platforms & core screens',
        defaultQuestion: 'Is v1 iOS-only, Android-only, or cross-platform (both), and roughly how many core screens?',
      },
      functionality: {
        label: 'App flows, push & device APIs',
        defaultQuestion: 'Which native capabilities are in v1 (login, offline mode, push notifications, payments, camera)?',
      },
      content_ownership: {
        label: 'App copy, icons & store listings',
        defaultQuestion: 'Will your team supply app copy, onboarding assets, and App Store/Play Store screenshots?',
      },
      timeline_dates: {
        label: 'TestFlight & App Store deadline',
        defaultQuestion: 'What date do you need TestFlight/beta testing live vs public App Store submission?',
      },
      audience_goal: {
        label: 'Target mobile users & activation',
        defaultQuestion: 'Who are the primary mobile users and what key action defines an activated user in week one?',
      },
      design_direction: {
        label: 'UI system (Human Interface / Material)',
        defaultQuestion: 'Do you have Figma screens, a design system, or should we follow native OS conventions?',
      },
      budget_commercial: {
        label: 'Build budget & developer accounts',
        defaultQuestion: 'What is your approved budget range, and do you already hold Apple/Google developer accounts?',
      },
      tech_hosting: {
        label: 'Stack (React Native / Flutter / Native)',
        defaultQuestion: 'Do you require React Native, Flutter, or Swift/Kotlin, and does an existing backend API exist?',
      },
      maintenance_revisions: {
        label: 'Store approver & OS update SLA',
        defaultQuestion: 'Who signs off TestFlight builds, and do you want ongoing OS-compatibility & crash-fix support?',
      },
    },
  },
  {
    templateId: 'brand_identity',
    baseDomain: 'website',
    label: 'Brand Identity & Design System',
    shortLabel: 'Brand Identity',
    description: 'Logo deliverables, typography/color tokens, collateral usage rights & approval gates.',
    minimalInterpretation: 'focused primary wordmark/logomark + mini color/type guide with client-supplied positioning',
    maximalInterpretation: 'full visual identity exploration + multi-format brand book, social templates & custom Figma UI kit',
    domainOverrides: {
      scope_pages: {
        label: 'Brand deliverables & applications',
        defaultQuestion: 'Which exact deliverables are needed (primary/secondary marks, social templates, deck, packaging)?',
      },
      functionality: {
        label: 'File formats & interactive usage',
        defaultQuestion: 'Where will the identity live first (Figma design tokens, print CMYK, SVG web pack, motion)?',
      },
      content_ownership: {
        label: 'Brand brief, naming & photography',
        defaultQuestion: 'Is the business name and verbal positioning finalized, and who provides product photography?',
      },
      timeline_dates: {
        label: 'Reveal & campaign launch date',
        defaultQuestion: 'When is your hard brand launch or campaign cutoff date, allowing trademark & stakeholder review?',
      },
      audience_goal: {
        label: 'Market positioning & ideal customer',
        defaultQuestion: 'Who is the target buyer and how should the brand stand apart from direct competitors?',
      },
      design_direction: {
        label: 'Visual territory, tone & references',
        defaultQuestion: 'Can you share 2-3 visual references capturing the mood (and any styles to avoid)?',
      },
      budget_commercial: {
        label: 'Commercial usage rights & fee cap',
        defaultQuestion: 'What is the approved investment ceiling, including full commercial usage & font licensing?',
      },
      tech_hosting: {
        label: 'Handoff tools (Figma / Illustrator)',
        defaultQuestion: 'Do your internal teams or vendors need final files in Figma, Adobe Illustrator, or Canva?',
      },
      maintenance_revisions: {
        label: 'Sign-off committee & concept rounds',
        defaultQuestion: 'Who holds final creative sign-off, and is a 2-concept / 2-revision structure aligned with your team?',
      },
    },
  },
];

export function isBuiltinDomainKey(value: unknown): value is DomainPackKey {
  return typeof value === 'string' && VALID_BUILTIN_DOMAINS.has(value as DomainPackKey);
}

function clampString(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function sanitizeCustomId(rawId: unknown, fallbackLabel: string): string {
  if (typeof rawId === 'string') {
    const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    if (cleaned && !isBuiltinDomainKey(cleaned)) {
      return cleaned.startsWith('custom_') ? cleaned : `custom_${cleaned}`;
    }
  }
  const slug =
    fallbackLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || 'rubric';
  return `custom_${slug}_${Date.now().toString(36)}`;
}

/**
 * Validates and normalizes an untrusted custom domain pack (from localStorage or imported snapshot).
 */
export function normalizeCustomDomainPack(raw: unknown): CustomDomainPack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const label = clampString(obj.label, 80);
  if (!label) return null;

  const baseDomain: DomainPackKey = isBuiltinDomainKey(obj.baseDomain) ? obj.baseDomain : 'website';
  const shortLabel = clampString(obj.shortLabel, 40) || label.slice(0, 32);
  const description = clampString(obj.description, 220) || DOMAIN_PACKS[baseDomain].description;

  const domainOverrides: CustomDomainPack['domainOverrides'] = {};
  if (obj.domainOverrides && typeof obj.domainOverrides === 'object') {
    for (const [k, entry] of Object.entries(obj.domainOverrides as Record<string, unknown>)) {
      const key = k as DecisionDimensionKey;
      if (!VALID_DECISION_KEYS.has(key) || !entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const dimLabel = clampString(item.label, 90);
      const dimQuestion = clampString(item.defaultQuestion, 240);
      const baseCatalogItem = DECISION_CATALOG.find((d) => d.key === key);
      const baseOverride = DOMAIN_PACKS[baseDomain].domainOverrides[key];
      const fallbackLabel = baseOverride?.label ?? baseCatalogItem?.label ?? key;
      const fallbackQuestion = baseOverride?.defaultQuestion ?? baseCatalogItem?.defaultQuestion ?? '';
      if (dimLabel || dimQuestion) {
        domainOverrides[key] = {
          label: dimLabel || fallbackLabel,
          defaultQuestion: dimQuestion || fallbackQuestion,
        };
      }
    }
  }

  const minimalInterpretation = clampString(obj.minimalInterpretation, 220) || undefined;
  const maximalInterpretation = clampString(obj.maximalInterpretation, 220) || undefined;

  return {
    id: sanitizeCustomId(obj.id, label),
    baseDomain,
    label,
    shortLabel,
    description,
    domainOverrides,
    minimalInterpretation,
    maximalInterpretation,
    updatedAt: clampString(obj.updatedAt, 48) || new Date().toISOString(),
  };
}

/** Builds an editable 9-point custom rubric draft seeded from a built-in pack or starter template. */
export function createCustomPackDraft(options: {
  baseDomain?: DomainPackKey;
  templateId?: string;
  existing?: CustomDomainPack;
  label?: string;
}): CustomDomainPack {
  if (options.existing) {
    const filledOverrides: CustomDomainPack['domainOverrides'] = {};
    const basePack = DOMAIN_PACKS[options.existing.baseDomain];
    for (const dim of DECISION_CATALOG) {
      const existingOv = options.existing.domainOverrides[dim.key];
      const baseOv = basePack.domainOverrides[dim.key];
      filledOverrides[dim.key] = {
        label: existingOv?.label ?? baseOv?.label ?? dim.label,
        defaultQuestion: existingOv?.defaultQuestion ?? baseOv?.defaultQuestion ?? dim.defaultQuestion,
      };
    }
    return {
      ...options.existing,
      domainOverrides: filledOverrides,
    };
  }

  const tpl = options.templateId
    ? CUSTOM_RUBRIC_TEMPLATES.find((t) => t.templateId === options.templateId)
    : undefined;
  const baseDomain: DomainPackKey = tpl?.baseDomain ?? options.baseDomain ?? 'website';
  const basePack = DOMAIN_PACKS[baseDomain];
  const label = options.label?.trim() || tpl?.label || `${basePack.label} (Studio Custom)`;

  const overrides: CustomDomainPack['domainOverrides'] = {};
  for (const dim of DECISION_CATALOG) {
    const tplOv = tpl?.domainOverrides[dim.key];
    const baseOv = basePack.domainOverrides[dim.key];
    overrides[dim.key] = {
      label: tplOv?.label ?? baseOv?.label ?? dim.label,
      defaultQuestion: tplOv?.defaultQuestion ?? baseOv?.defaultQuestion ?? dim.defaultQuestion,
    };
  }

  return {
    id: sanitizeCustomId(undefined, label),
    baseDomain,
    label,
    shortLabel: tpl?.shortLabel ?? `${basePack.shortLabel} Custom`,
    description: tpl?.description ?? basePack.description,
    domainOverrides: overrides,
    minimalInterpretation: tpl?.minimalInterpretation,
    maximalInterpretation: tpl?.maximalInterpretation,
    updatedAt: new Date().toISOString(),
  };
}

export function resolveDomainRubric(
  selectedKey: string | undefined,
  customPacks: CustomDomainPack[],
  fallbackBuiltin: DomainPackKey = 'website'
): {
  baseDomain: DomainPackKey;
  rubricId: string;
  rubricLabel: string;
  customPack: CustomDomainPack | null;
} {
  if (selectedKey && !isBuiltinDomainKey(selectedKey)) {
    const matched = customPacks.find((p) => p.id === selectedKey);
    if (matched) {
      return {
        baseDomain: matched.baseDomain,
        rubricId: matched.id,
        rubricLabel: matched.label,
        customPack: matched,
      };
    }
  }

  const builtin: DomainPackKey = isBuiltinDomainKey(selectedKey) ? selectedKey : fallbackBuiltin;
  return {
    baseDomain: builtin,
    rubricId: builtin,
    rubricLabel: DOMAIN_PACKS[builtin].label,
    customPack: null,
  };
}

export function loadCustomDomainPacks(): CustomDomainPack[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_DOMAINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const normalized: CustomDomainPack[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const clean = normalizeCustomDomainPack(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        normalized.push(clean);
      }
    }
    return normalized;
  } catch {
    return [];
  }
}

export function saveCustomDomainPacks(packs: CustomDomainPack[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CUSTOM_DOMAINS_STORAGE_KEY, JSON.stringify(packs));
  } catch {
    // Ignore storage quota / private mode failures gracefully.
  }
}

export function upsertCustomDomainPack(
  packs: CustomDomainPack[],
  draft: CustomDomainPack
): CustomDomainPack[] {
  const normalized = normalizeCustomDomainPack({
    ...draft,
    updatedAt: new Date().toISOString(),
  });
  if (!normalized) return packs;
  const idx = packs.findIndex((p) => p.id === normalized.id);
  if (idx === -1) {
    return [...packs, normalized];
  }
  return packs.map((p, i) => (i === idx ? normalized : p));
}

export function deleteCustomDomainPack(packs: CustomDomainPack[], id: string): CustomDomainPack[] {
  return packs.filter((p) => p.id !== id);
}

/** Applies custom minimal/maximal scope-fork phrasing over deterministic spread output. */
export function applyCustomSpreadOverrides(
  spread: AmbiguitySpread,
  customPack?: CustomDomainPack | null
): AmbiguitySpread {
  if (!customPack) return spread;
  const minimal = customPack.minimalInterpretation?.trim();
  const maximal = customPack.maximalInterpretation?.trim();
  if (!minimal && !maximal) return spread;
  return {
    ...spread,
    minimalInterpretation: minimal || spread.minimalInterpretation,
    maximalInterpretation: maximal || spread.maximalInterpretation,
  };
}
