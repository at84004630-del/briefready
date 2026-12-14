import type { DecisionDimensionKey, DomainPackKey, FindingCategory } from './types';

export interface VagueTermRule {
  id: string;
  pattern: RegExp;
  label: string;
  category: FindingCategory;
  decisionKey: DecisionDimensionKey;
  priority: 'P1' | 'P2' | 'P3';
  reason: string;
  questionTemplate: (quote: string) => string;
}

export interface DomainPackInfo {
  key: DomainPackKey;
  label: string;
  shortLabel: string;
  description: string;
  domainOverrides: Partial<Record<DecisionDimensionKey, { label: string; defaultQuestion: string }>>;
}

export const DOMAIN_PACKS: Record<DomainPackKey, DomainPackInfo> = {
  website: {
    key: 'website',
    label: 'Marketing Website',
    shortLabel: 'Website',
    description: 'Brochure sites, landing pages, portfolios, and local business sites.',
    domainOverrides: {},
  },
  saas: {
    key: 'saas',
    label: 'SaaS / Web App',
    shortLabel: 'SaaS App',
    description: 'Authenticated web apps, client portals, dashboards, and interactive workflows.',
    domainOverrides: {
      scope_pages: {
        label: 'Core Screens & User Roles',
        defaultQuestion:
          'What user roles exist (e.g., Admin vs. Member), and which core views/screens are required for v1?',
      },
      functionality: {
        label: 'Auth, Data Flows & APIs',
        defaultQuestion:
          'Which login method (email/password, SSO), database/API integrations, and core workflows must work in v1?',
      },
      tech_hosting: {
        label: 'Stack, Cloud & Environments',
        defaultQuestion:
          'Do you have existing backend/auth providers (e.g., Supabase, Firebase, AWS) or staging/compliance constraints?',
      },
    },
  },
  ecommerce: {
    key: 'ecommerce',
    label: 'E-Commerce Store',
    shortLabel: 'E-Commerce',
    description: 'Online stores, catalogs, checkout flows, and order notifications.',
    domainOverrides: {
      scope_pages: {
        label: 'Catalog Size & Storefront Pages',
        defaultQuestion:
          'How many products/SKUs are launching in v1, and do items have variants (size, color) or custom bundles?',
      },
      functionality: {
        label: 'Payments, Shipping & Tax Rules',
        defaultQuestion:
          'Which payment gateways (Stripe, UPI, PayPal), shipping zones/rates, and tax rules must checkout support?',
      },
      content_ownership: {
        label: 'Product CSV, Photos & Copy',
        defaultQuestion:
          'Who is providing the product catalog CSV, pricing, SKU photos, and return/shipping policy pages?',
      },
    },
  },
  internal_tool: {
    key: 'internal_tool',
    label: 'Internal Ops Tool',
    shortLabel: 'Ops / Internal',
    description: 'Admin panels, ops trackers, reporting dashboards, and workflow automations.',
    domainOverrides: {
      content_ownership: {
        label: 'Upstream Data Sources & Access',
        defaultQuestion:
          'Where does the live operational data reside today (Sheets, Postgres, ERP, CSV), and who can grant API/read access?',
      },
      functionality: {
        label: 'Permissions, Exports & Alerts',
        defaultQuestion:
          'Should users only view/export reports (CSV/PDF), or also edit records with audit logs and Slack/email alerts?',
      },
    },
  },
};

export function detectDomainPack(rawText: string): DomainPackKey {
  const lower = rawText.toLowerCase();
  if (/\b(e-?commerce|online\s+store|shopping\s+cart|checkout|sku|shopify|products?\s+to\s+sell|whatsapp\s+order)\b/i.test(lower)) {
    return 'ecommerce';
  }
  if (/\b(internal\s+dashboard|ops\s+team|operations\s+team|admin\s+panel|internal\s+tool|weekly\s+shipments|csv\s+reports?)\b/i.test(lower)) {
    return 'internal_tool';
  }
  if (/\b(saas|web\s+app(?:lication)?|client\s+portal|user\s+login|google\s+sso|rbac|multi-?tenant|subscription)\b/i.test(lower)) {
    return 'saas';
  }
  return 'website';
}

export const VAGUE_TERM_RULES: VagueTermRule[] = [
  {
    id: 'vague-modern',
    pattern: /\b(modern|contemporary|fresh|sleek|trendy|cutting-edge|next-gen)\b/gi,
    label: 'Subjective visual style',
    category: 'Constraint',
    decisionKey: 'design_direction',
    priority: 'P2',
    reason: 'Aesthetic adjectives do not define layout style, color palette, typography, or whether brand assets exist.',
    questionTemplate: (q) =>
      `You mentioned wanting a "${q}" look — could you share 2–3 reference websites you like and let us know if you have existing brand guidelines?`,
  },
  {
    id: 'vague-clean',
    pattern: /\b(clean|minimal|minimalist|nice|polished|professional|attractive|stunning|cool|engaging|sleek-looking)\b/gi,
    label: 'Unquantified aesthetic expectation',
    category: 'Constraint',
    decisionKey: 'design_direction',
    priority: 'P2',
    reason: 'Subjective design terms mean different things to different stakeholders and invite revision loops if not anchored with examples.',
    questionTemplate: (q) =>
      `To make sure our interpretation of "${q}" matches yours, do you have brand assets (logo, fonts, colors) or example sites we should use as visual benchmarks?`,
  },
  {
    id: 'vague-ux',
    pattern: /\b(user-friendly|intuitive|easy to use|seamless|smooth)\b/gi,
    label: 'Unspecified usability criteria',
    category: 'Feature',
    decisionKey: 'functionality',
    priority: 'P2',
    reason: 'Usability goals need concrete user flows, accessibility targets (e.g., WCAG AA), or key tasks defined.',
    questionTemplate: (q) =>
      `What are the top 1–2 actions a visitor must complete smoothly for the experience to feel "${q}" (and are there specific accessibility standards required)?`,
  },
  {
    id: 'vague-simple',
    pattern: /\b(simple|basic|standard|lightweight|small|straightforward|barebones|mvp-ish)\b/gi,
    label: 'Unbounded scope qualifier',
    category: 'Deliverable',
    decisionKey: 'scope_pages',
    priority: 'P1',
    reason: '"Simple" or "basic" hides crucial scope boundaries: exact page count, interactive states, CMS editing, and integrations.',
    questionTemplate: (q) =>
      `When you describe this as "${q}", how many pages or screens do you expect in v1, and what core actions must work on launch day?`,
  },
  {
    id: 'vague-complete',
    pattern: /\b(full|complete|everything|all-in-one|comprehensive|end-to-end|etc\.?|and stuff|and more|similar things)\b/gi,
    label: 'Open-ended scope phrase',
    category: 'Deliverable',
    decisionKey: 'scope_pages',
    priority: 'P1',
    reason: 'Open-ended phrasing leaves feature and deliverable boundaries undefined, creating high risk of scope creep.',
    questionTemplate: (q) =>
      `You noted "${q}" — could we lock down the exact list of v1 deliverables and defer anything optional to a Phase 2 list?`,
  },
  {
    id: 'vague-like-brand',
    pattern: /\b(?:like|similar to)\s+(?:airbnb|uber|amazon|apple|stripe|notion|shopify|netflix)\b/gi,
    label: 'Broad product comparison',
    category: 'Feature',
    decisionKey: 'functionality',
    priority: 'P1',
    reason: 'Comparing to a large platform does not specify which specific subset of features or workflows is actually needed.',
    questionTemplate: (q) =>
      `Which specific feature or user flow from "${q}" do you actually need in this release, and which parts are out of scope?`,
  },
  {
    id: 'vague-quickly',
    pattern: /\b(quickly|asap|as soon as possible|fast|urgent|urgently|right away|immediately|soon|shortly|in a rush|rush job)\b/gi,
    label: 'Unpinned urgency / timeline',
    category: 'Timeline',
    decisionKey: 'timeline_dates',
    priority: 'P1',
    reason: 'Urgency labels have no calendar anchor and do not settle launch date, content handoff deadline, or review turnaround.',
    questionTemplate: (q) =>
      `You mentioned needing this "${q}" — what specific calendar launch date are you targeting, and is there an external event driving it?`,
  },
  {
    id: 'vague-flexible-time',
    pattern: /\b(whenever|no rush|next month sometime|few weeks|couple of weeks|tbd)\b/gi,
    label: 'Tentative or unsettled schedule',
    category: 'Timeline',
    decisionKey: 'timeline_dates',
    priority: 'P2',
    reason: 'Approximate timing prevents locking sprint schedules and client review milestones.',
    questionTemplate: (q) =>
      `Since the schedule is currently "${q}", what target window and feedback turnaround time works best for your team?`,
  },
  {
    id: 'vague-budget',
    pattern: /\b(cheap|affordable|budget-friendly|low cost|low-cost|tight budget|budget is tight|reasonable price|cost-effective|minimal budget)\b/gi,
    label: 'Unquantified budget expectation',
    category: 'Constraint',
    decisionKey: 'budget_commercial',
    priority: 'P1',
    reason: 'Relative cost terms cannot validate whether scope expectations match available budget.',
    questionTemplate: (q) =>
      `You mentioned "${q}" — what target budget range are you working within so we can align scope and milestones to fit?`,
  },
  {
    id: 'vague-content',
    pattern: /\b(we(?:'ll| will)? figure out (?:content|copy|photos|details) later|(?:content|copy|copywriting|photos|images|media|branding)\s+tbd|re-?use some old (?:text|content))\b/gi,
    label: 'Deferred content or asset decision',
    category: 'Responsibility',
    decisionKey: 'content_ownership',
    priority: 'P1',
    reason: 'Unassigned or deferred copy and media frequently delay launch and force placeholder layouts.',
    questionTemplate: (q) =>
      `Regarding "${q}", who will own writing the final copy and supplying images/logos, and by what date can they be delivered?`,
  },
  {
    id: 'vague-audience',
    pattern: /\b(for everyone|all users|general public|get more traffic|grow (?:the )?business|look better|improve our presence)\b/gi,
    label: 'Broad audience or success goal',
    category: 'AudienceGoal',
    decisionKey: 'audience_goal',
    priority: 'P2',
    reason: 'Generic business goals do not establish the primary user persona or measurable conversion action.',
    questionTemplate: (q) =>
      `You mentioned wanting to "${q}" — who is your #1 target audience, and what primary action should they take on the site/product?`,
  },
];

export const DECISION_CATALOG: Array<{
  key: DecisionDimensionKey;
  label: string;
  missingTitle: string;
  missingDetail: string;
  priority: 'P1' | 'P2' | 'P3';
  defaultQuestion: string;
}> = [
  {
    key: 'scope_pages',
    label: 'Pages & Deliverable Scope',
    missingTitle: 'Page / screen count & sitemap missing',
    missingDetail: 'The request does not state how many pages, screens, or core sections are required for launch.',
    priority: 'P1',
    defaultQuestion:
      'How many pages or core screens are needed for launch, and what should each page cover (e.g., Home, About, Services, Contact)?',
  },
  {
    key: 'functionality',
    label: 'Core Functionality',
    missingTitle: 'Required interactive functionality missing',
    missingDetail: 'The request does not state what users must be able to do (forms, booking, login, checkout, content editing, search, etc.).',
    priority: 'P1',
    defaultQuestion:
      'What must the site or product actively do for users (e.g., contact form, appointment booking, user login, payments, or editable pages)?',
  },
  {
    key: 'content_ownership',
    label: 'Content & Asset Ownership',
    missingTitle: 'Content, copy & media provider missing',
    missingDetail: 'The request does not specify who will write the copy, provide photos/logos, or supply existing data.',
    priority: 'P1',
    defaultQuestion:
      'Who will write the final text/copy and provide images or product assets, and are any materials ready now?',
  },
  {
    key: 'timeline_dates',
    label: 'Launch Date & Milestones',
    missingTitle: 'Target launch date & milestones missing',
    missingDetail: 'No concrete launch deadline, phase date, or client review turnaround is specified.',
    priority: 'P1',
    defaultQuestion:
      'What is your target launch date, and are there any fixed milestones or external events driving the schedule?',
  },
  {
    key: 'audience_goal',
    label: 'Target Audience & Goal',
    missingTitle: 'Target audience & primary goal missing',
    missingDetail: 'The request does not identify who the intended users are or the main outcome the project must achieve.',
    priority: 'P2',
    defaultQuestion:
      'Who is the primary target audience, and what single key action or business outcome defines success after launch?',
  },
  {
    key: 'design_direction',
    label: 'Visual Direction & Brand Assets',
    missingTitle: 'Brand guidelines & visual references missing',
    missingDetail: 'No brand book, color/typography standard, or reference websites are provided to guide design.',
    priority: 'P2',
    defaultQuestion:
      'Do you have existing brand guidelines (logo, fonts, colors), or 2–3 reference examples that capture the look you want?',
  },
  {
    key: 'budget_commercial',
    label: 'Budget & Commercial Scope',
    missingTitle: 'Budget range & commercial bounds missing',
    missingDetail: 'No budget ceiling, pricing model, or included revision round limit is mentioned.',
    priority: 'P2',
    defaultQuestion:
      'What budget range or commercial constraint should guide our scope options and included revision rounds?',
  },
  {
    key: 'tech_hosting',
    label: 'Platform, Tech Stack & Hosting',
    missingTitle: 'Tech platform, domain & hosting owner missing',
    missingDetail: 'Does not specify preferred platform or stack, domain access, or where the project will be hosted.',
    priority: 'P3',
    defaultQuestion:
      'Do you have a preferred platform or tech stack, and who owns the domain name and hosting account?',
  },
  {
    key: 'maintenance_revisions',
    label: 'Approvals & Post-Launch Support',
    missingTitle: 'Sign-off authority & maintenance plan missing',
    missingDetail: 'Does not settle who approves milestones or whether ongoing updates/maintenance are needed post-launch.',
    priority: 'P3',
    defaultQuestion:
      'Who has final sign-off on designs and launch, and do you expect ongoing maintenance after handoff?',
  },
];
