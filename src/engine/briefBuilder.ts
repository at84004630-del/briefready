import type {
  AuditFinding,
  BriefField,
  BriefItem,
  ChecklistItem,
  Citation,
  ClientQuestion,
  ClientSubmission,
  CustomDomainPack,
  DecisionCardQuestion,
  DecisionDimension,
  DecisionDimensionKey,
  DomainPackKey,
  DraftBrief,
} from './types';
import { DECISION_CATALOG, DOMAIN_PACKS } from './lexicon';

const TBC = 'To be confirmed';

function uniqueCitations(findings: AuditFinding[]): Citation[] {
  const seen = new Set<string>();
  const list: Citation[] = [];
  for (const f of findings) {
    if (f.citation) {
      const k = `${f.citation.start}:${f.citation.end}`;
      if (!seen.has(k)) {
        seen.add(k);
        list.push(f.citation);
      }
    }
  }
  return list;
}

export function evaluateDecisions(
  findings: AuditFinding[],
  domain: DomainPackKey = 'website',
  customOverrides?: CustomDomainPack['domainOverrides']
): {
  decisions: DecisionDimension[];
  missingFindings: AuditFinding[];
} {
  const decisions: DecisionDimension[] = [];
  const missingFindings: AuditFinding[] = [];
  const overrides = customOverrides
    ? { ...DOMAIN_PACKS[domain].domainOverrides, ...customOverrides }
    : DOMAIN_PACKS[domain].domainOverrides;
  let missingIdx = 1;

  for (const dim of DECISION_CATALOG) {
    const label = overrides[dim.key]?.label ?? dim.label;
    const defaultQuestion = overrides[dim.key]?.defaultQuestion ?? dim.defaultQuestion;
    const hasCustomLabel = Boolean(
      customOverrides?.[dim.key]?.label &&
        customOverrides[dim.key]!.label.trim() !== dim.label
    );
    const missingHeading = hasCustomLabel ? `${label} missing` : dim.missingTitle;
    const related = findings.filter((f) => f.decisionKey === dim.key);
    const confirmed = related.filter((f) => f.status === 'Confirmed');
    const unclear = related.filter((f) => f.status === 'Unclear');

    const hasConfirmedScope =
      dim.key === 'scope_pages'
        ? confirmed.some((c) => /Quantified scope|Named page structure/i.test(c.title))
        : confirmed.length > 0;

    const hasUnsettledChoice =
      dim.key === 'tech_hosting' &&
      unclear.some((u) => /Unsettled platform choice|Explicitly unsettled item/i.test(u.title));

    if (hasConfirmedScope && !hasUnsettledChoice) {
      const primary = confirmed[0];
      decisions.push({
        key: dim.key,
        label,
        status: 'Confirmed',
        summary: primary.title,
        citation: primary.citation,
      });
    } else if (unclear.length > 0) {
      const primaryUnclear = unclear[0];
      decisions.push({
        key: dim.key,
        label,
        status: 'Unclear',
        summary: primaryUnclear.title,
        citation: primaryUnclear.citation,
      });
    } else {
      decisions.push({
        key: dim.key,
        label,
        status: 'Missing',
        summary: missingHeading,
        citation: null,
      });
      missingFindings.push({
        id: `m-${missingIdx++}`,
        status: 'Missing',
        category: 'Decision',
        title: missingHeading,
        detail: dim.missingDetail,
        citation: null,
        decisionKey: dim.key,
        suggestedQuestion: defaultQuestion,
        priority: dim.priority,
        sourceEngine: 'deterministic',
      });
    }
  }

  return { decisions, missingFindings };
}

export function buildDraftBrief(
  rawRequest: string,
  findings: AuditFinding[],
  decisions: DecisionDimension[]
): DraftBrief {
  const confirmed = findings.filter((f) => f.status === 'Confirmed');
  const excluded = findings.filter((f) => f.status === 'OutOfScope');
  const byCategory = (cat: AuditFinding['category']) => confirmed.filter((f) => f.category === cat);

  const deliverablesRaw = byCategory('Deliverable');
  const featuresRaw = byCategory('Feature');
  const constraintsRaw = byCategory('Constraint');
  const responsibilitiesRaw = byCategory('Responsibility');
  const timelineRaw = byCategory('Timeline');
  const audienceRaw = byCategory('AudienceGoal');

  const stripPrefix = (s: string) =>
    s.replace(
      /^(Confirmed feature|Core deliverable artifact|Technical \/ quality standard|Technology preference|Budget constraint|Confirmed ownership|Quantified scope|Named page structure|Brand assets available|Explicitly excluded):\s*/i,
      ''
    );

  const toBriefItems = (list: AuditFinding[]): BriefItem[] =>
    list.map((f, idx) => ({
      id: `bi-${f.id}-${idx}`,
      text: stripPrefix(f.title),
      citation: f.citation,
      source: 'parsed',
    }));

  const deliverables = toBriefItems(deliverablesRaw);
  const features = toBriefItems(featuresRaw);
  const constraints = toBriefItems(constraintsRaw);
  const responsibilities = toBriefItems(responsibilitiesRaw);
  const exclusions = toBriefItems(excluded);

  const cleanAudienceText = (rawQuote: string): string => {
    const stripped = rawQuote.replace(/^for\s+(?:our|an?|the|my)\s+/i, '').replace(/^for\s+/i, '').trim();
    if (!stripped) return rawQuote;
    return stripped.charAt(0).toUpperCase() + stripped.slice(1);
  };

  const formatTitleCase = (s: string) =>
    s
      .trim()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase());

  const quantifiedArtifact = deliverablesRaw.find((d) => /Quantified scope/i.test(d.title));
  const namedArtifact = deliverablesRaw.find((d) => /Core deliverable artifact/i.test(d.title));
  const primaryDeliverableLabel = [
    quantifiedArtifact?.citation?.quote,
    namedArtifact?.citation?.quote,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  const unsettledDecisionLabels = decisions
    .filter((d) => d.status !== 'Confirmed')
    .map((d) => d.label.toLowerCase());

  const summaryText =
    rawRequest.trim().length === 0
      ? TBC
      : primaryDeliverableLabel || namedArtifact
        ? unsettledDecisionLabels.length === 0
          ? `Confirmed project scope: ${primaryDeliverableLabel || namedArtifact?.citation?.quote}. All key scope areas are settled.`
          : `Requested deliverable: ${primaryDeliverableLabel || namedArtifact?.citation?.quote}. Remaining open areas (${unsettledDecisionLabels.slice(0, 3).join(', ')}) stay marked "${TBC}".`
        : TBC;

  const techFindings = constraintsRaw.filter((c) => c.decisionKey === 'tech_hosting');
  const techUnclear = findings.some((f) => f.status === 'Unclear' && f.decisionKey === 'tech_hosting');
  const techValue =
    techFindings.length > 0 && !techUnclear
      ? techFindings.map((t) => t.citation?.quote ?? t.title).join(', ')
      : TBC;

  const budgetFindings = constraintsRaw.filter((c) => c.decisionKey === 'budget_commercial');
  const budgetValue =
    budgetFindings.length > 0
      ? budgetFindings.map((b) => b.citation?.quote ?? b.title).join('; ')
      : TBC;

  const designFindings = constraintsRaw.filter((c) => c.decisionKey === 'design_direction');
  const designValue =
    designFindings.length > 0
      ? designFindings.map((d) => d.citation?.quote ?? d.title).join('; ')
      : TBC;

  const timelineValue =
    timelineRaw.length > 0
      ? timelineRaw.map((t) => t.citation?.quote ?? t.title).join('; ')
      : TBC;

  const audienceValue =
    audienceRaw.length > 0
      ? audienceRaw.map((a) => cleanAudienceText(a.citation?.quote ?? a.title)).join('; ')
      : TBC;

  const postLaunchDecision = decisions.find((d) => d.key === 'maintenance_revisions');
  const postLaunchValue =
    postLaunchDecision?.status === 'Confirmed' ? postLaunchDecision.summary : TBC;

  const overviewCitations = [
    ...(quantifiedArtifact?.citation ? [quantifiedArtifact.citation] : []),
    ...(namedArtifact?.citation ? [namedArtifact.citation] : []),
  ];

  const fields: BriefField[] = [
    {
      key: 'projectSummary',
      label: 'Project Overview',
      value: summaryText,
      isTbc: summaryText === TBC,
      citations: overviewCitations,
      edited: false,
    },
    {
      key: 'targetAudience',
      label: 'Target Audience & Primary Goal',
      value: audienceValue,
      isTbc: audienceValue === TBC,
      citations: uniqueCitations(audienceRaw),
      edited: false,
    },
    {
      key: 'visualDirection',
      label: 'Visual Direction & Brand Assets',
      value: designValue,
      isTbc: designValue === TBC,
      citations: uniqueCitations(designFindings),
      edited: false,
    },
    {
      key: 'timeline',
      label: 'Target Timeline & Dates',
      value: timelineValue,
      isTbc: timelineValue === TBC,
      citations: uniqueCitations(timelineRaw),
      edited: false,
    },
    {
      key: 'budgetTerms',
      label: 'Budget & Commercial Terms',
      value: budgetValue,
      isTbc: budgetValue === TBC,
      citations: uniqueCitations(budgetFindings),
      edited: false,
    },
    {
      key: 'techHosting',
      label: 'Platform, Tech Stack & Hosting',
      value: techValue,
      isTbc: techValue === TBC,
      citations: techUnclear ? [] : uniqueCitations(techFindings),
      edited: false,
    },
    {
      key: 'postLaunch',
      label: 'Approvals & Post-Launch Support',
      value: postLaunchValue,
      isTbc: postLaunchValue === TBC,
      citations: postLaunchDecision?.citation ? [postLaunchDecision.citation] : [],
      edited: false,
    },
  ];

  const cleanContextSuffix =
    audienceRaw[0]?.citation?.quote ? ` (${formatTitleCase(cleanAudienceText(audienceRaw[0].citation.quote))})` : '';
  const title = primaryDeliverableLabel
    ? `Project Brief — ${formatTitleCase(primaryDeliverableLabel)}${cleanContextSuffix}`
    : namedArtifact?.citation
      ? `Project Brief — ${formatTitleCase(namedArtifact.citation.quote)}${cleanContextSuffix}`
      : 'Project Brief (Draft — To be confirmed)';

  return {
    title,
    fields,
    deliverables,
    features,
    constraints,
    responsibilities,
    exclusions,
  };
}

export function buildChecklist(
  findings: AuditFinding[],
  decisions: DecisionDimension[]
): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const confirmed = findings.filter((f) => f.status === 'Confirmed');

  let idx = 1;
  for (const f of confirmed) {
    if (f.category === 'Deliverable' || f.category === 'Feature' || f.category === 'Constraint') {
      items.push({
        id: `chk-${idx++}`,
        title: f.title.replace(
          /^(Confirmed feature|Core deliverable artifact|Technical \/ quality standard|Technology preference|Budget constraint|Quantified scope|Named page structure|Brand assets available):\s*/i,
          ''
        ),
        status: 'Confirmed',
        category: f.category,
        citation: f.citation,
        checked: false,
        source: 'parsed',
      });
    }
  }

  for (const d of decisions) {
    if (d.status !== 'Confirmed') {
      const qualifier = d.citation ? ` (clarify "${d.citation.quote}")` : '';
      items.push({
        id: `chk-${idx++}`,
        title: `Confirm ${d.label.toLowerCase()}${qualifier}`,
        status: 'To be confirmed',
        category: 'Discovery Gate',
        citation: d.citation,
        checked: false,
        source: 'parsed',
      });
    }
  }

  return items;
}

export function buildClientQuestions(
  findings: AuditFinding[],
  decisions: DecisionDimension[]
): ClientQuestion[] {
  const questions: ClientQuestion[] = [];
  const coveredKeys = new Set<string>();
  let idx = 1;

  const priorityLabelMap: Record<'P1' | 'P2' | 'P3', 'Blocker' | 'Clarify' | 'Logistics'> = {
    P1: 'Blocker',
    P2: 'Clarify',
    P3: 'Logistics',
  };

  // Unclear quoted questions first (most persuasive because they quote the client verbatim)
  const unclear = findings.filter((f) => f.status === 'Unclear' && f.suggestedQuestion);
  for (const f of unclear) {
    if (f.decisionKey && coveredKeys.has(`unclear:${f.decisionKey}`)) continue;
    if (f.decisionKey) coveredKeys.add(`unclear:${f.decisionKey}`);
    const p = f.priority ?? 'P2';
    questions.push({
      id: `q-${idx++}`,
      priority: p,
      priorityLabel: priorityLabelMap[p],
      topic: f.decisionKey
        ? decisions.find((d) => d.key === f.decisionKey)?.label ?? f.category
        : f.category,
      decisionKey: f.decisionKey,
      question: f.suggestedQuestion!,
      reason: f.detail,
      citation: f.citation,
      included: true,
      source: 'parsed',
    });
  }

  const missing = findings.filter((f) => f.status === 'Missing' && f.suggestedQuestion);
  const p3Buffer: AuditFinding[] = [];

  for (const f of missing) {
    if (f.decisionKey && coveredKeys.has(`unclear:${f.decisionKey}`)) continue;
    const p = f.priority ?? 'P2';
    if (p === 'P3') {
      p3Buffer.push(f);
      continue;
    }
    questions.push({
      id: `q-${idx++}`,
      priority: p,
      priorityLabel: priorityLabelMap[p],
      topic: f.decisionKey
        ? decisions.find((d) => d.key === f.decisionKey)?.label ?? f.category
        : f.category,
      decisionKey: f.decisionKey,
      question: f.suggestedQuestion!,
      reason: f.detail,
      citation: null,
      included: true,
      source: 'parsed',
    });
  }

  // Group P3 logistics gaps cleanly instead of silently dropping items
  if (p3Buffer.length === 1) {
    const f = p3Buffer[0];
    questions.push({
      id: `q-${idx++}`,
      priority: 'P3',
      priorityLabel: 'Logistics',
      topic: f.decisionKey
        ? decisions.find((d) => d.key === f.decisionKey)?.label ?? f.category
        : f.category,
      decisionKey: f.decisionKey,
      question: f.suggestedQuestion!,
      reason: f.detail,
      citation: null,
      included: true,
      source: 'parsed',
    });
  } else if (p3Buffer.length > 1) {
    questions.push({
      id: `q-${idx++}`,
      priority: 'P3',
      priorityLabel: 'Logistics',
      topic: 'Hosting, Approvals & Post-Launch',
      decisionKey: p3Buffer[0].decisionKey,
      question:
        'For launch logistics: do you have a preferred platform/CMS, existing domain/hosting access, a single final approver, and any post-launch maintenance needs?',
      reason: `Groups ${p3Buffer.length} operational logistics decisions into one quick confirmation.`,
      citation: null,
      included: true,
      source: 'parsed',
    });
  }

  const rank = { P1: 1, P2: 2, P3: 3 };
  questions.sort((a, b) => rank[a.priority] - rank[b.priority]);
  return questions;
}

export const DECISION_CARD_TEMPLATES: Record<
  DecisionDimensionKey,
  {
    briefFieldKey?: BriefField['key'];
    inputType: 'chips' | 'date' | 'text';
    options: DecisionCardQuestion['options'];
    disclaimer: string;
  }
> = {
  scope_pages: {
    briefFieldKey: 'projectSummary',
    inputType: 'chips',
    options: [
      { label: 'Single Landing Page (1 page)', value: '1-page landing site (Hero, Benefits, Proof, CTA)', hint: 'Fastest launch path' },
      { label: 'Standard Business Site (4–5 pages)', value: '5-page website (Home, About, Services, Pricing, Contact)', hint: 'Classic multi-page' },
      { label: 'Web App / Portal (Auth + Views)', value: 'Interactive web application with custom screens', hint: 'Requires technical spec' },
    ],
    disclaimer: 'Final sitemap locked upon confirmation; additional pages quoted separately.',
  },
  functionality: {
    inputType: 'chips',
    options: [
      { label: 'Contact / Lead Form', value: 'Contact inquiry form with email notifications' },
      { label: 'Calendar Booking (Calendly)', value: 'Appointment scheduling integration (Calendly/Cal.com)' },
      { label: 'User Login + Payments / Dashboard', value: 'Authenticated accounts, checkout, or admin dashboard' },
    ],
    disclaimer: 'Only confirmed interactive workflows are included in v1 build scope.',
  },
  content_ownership: {
    inputType: 'chips',
    options: [
      { label: 'Client Provides Copy & Photos', value: 'Client provides all final copy, logos, and imagery prior to build' },
      { label: 'Agency / Builder Writes Copy', value: 'Delivery team drafts copy & sources stock assets (scoped separately)' },
      { label: 'Hybrid (Client Notes → Polish)', value: 'Client supplies raw bullet notes; builder edits into launch copy' },
    ],
    disclaimer: 'Build schedule depends on timely delivery of client-owned assets.',
  },
  timeline_dates: {
    briefFieldKey: 'timeline',
    inputType: 'date',
    options: [
      { label: 'Sprint MVP (2 Weeks)', value: 'Target v1 launch in 2 weeks (MVP scope only)' },
      { label: 'Standard Build (4–6 Weeks)', value: 'Target launch in 4–6 weeks with design review milestone' },
      { label: 'Flexible / Milestone-Driven', value: 'Schedule anchored after final asset handoff' },
    ],
    disclaimer: 'Target launch date assumes prompt feedback within 48 hours at each review gate.',
  },
  audience_goal: {
    briefFieldKey: 'targetAudience',
    inputType: 'chips',
    options: [
      { label: 'Generate Inbound Leads / Bookings', value: 'Primary goal: capture qualified leads and demo/call bookings' },
      { label: 'Sell Products Online', value: 'Primary goal: direct online product checkout & order conversion' },
      { label: 'Internal Team Operations', value: 'Primary goal: internal staff workflow speed & reporting' },
    ],
    disclaimer: 'Page hierarchy and CTAs will optimize around this primary conversion goal.',
  },
  design_direction: {
    briefFieldKey: 'visualDirection',
    inputType: 'chips',
    options: [
      { label: 'Clean Editorial / Minimal', value: 'Minimal editorial aesthetic with generous whitespace & clear typography' },
      { label: 'Bold Modern SaaS', value: 'High-contrast modern product UI with structured feature cards' },
      { label: 'Follow Existing Brand Book', value: 'Strictly match existing brand guidelines, logo, and palette' },
    ],
    disclaimer: 'Style selection sets visual direction; custom 3D illustrations or bespoke photography are out of scope unless specified.',
  },
  budget_commercial: {
    briefFieldKey: 'budgetTerms',
    inputType: 'chips',
    options: [
      { label: 'Starter Scope ($1.5k – $3k)', value: 'Budget tier: $1,500 – $3,000 (focused MVP scope)' },
      { label: 'Growth Scope ($3k – $7.5k)', value: 'Budget tier: $3,000 – $7,500 (multi-page / light integrations)' },
      { label: 'Custom Scope ($7.5k+)', value: 'Budget tier: $7,500+ (custom engineering & integrations)' },
    ],
    disclaimer: 'Indicative alignment band — formal proposal confirms fixed price and included revision rounds.',
  },
  tech_hosting: {
    briefFieldKey: 'techHosting',
    inputType: 'chips',
    options: [
      { label: 'React / Modern Static (Vercel/Netlify)', value: 'React / TypeScript static build hosted on Vercel or Netlify' },
      { label: 'Self-Editable CMS (Webflow / WordPress)', value: 'No-code / CMS platform for non-technical team edits' },
      { label: 'Open to Builder Recommendation', value: 'Builder recommends optimal stack after scope confirmation' },
    ],
    disclaimer: 'Client retains ownership of domain registrar and hosting subscription unless stated otherwise.',
  },
  maintenance_revisions: {
    briefFieldKey: 'postLaunch',
    inputType: 'chips',
    options: [
      { label: '2 Revision Rounds + Handoff Only', value: 'Includes 2 structured design/copy revision rounds; clean handoff at launch' },
      { label: 'Monthly Care Retainer Needed', value: 'Client requests ongoing monthly updates, monitoring, & backups post-launch' },
      { label: 'Single Stakeholder Sign-Off', value: 'One designated approver signs off at wireframe and pre-launch gates' },
    ],
    disclaimer: 'Additional revision cycles beyond confirmed rounds are billed as change requests.',
  },
};

export function getContextualDecisionOptions(
  decisionKey: DecisionDimensionKey,
  findings: AuditFinding[]
): DecisionCardQuestion['options'] {
  const baseOptions = DECISION_CARD_TEMPLATES[decisionKey].options;
  const excludedText = findings
    .filter((f) => f.status === 'OutOfScope')
    .map((f) => `${f.citation?.quote ?? ''} ${f.title}`.toLowerCase())
    .join(' ');

  if (!excludedText) return baseOptions;

  if (decisionKey === 'tech_hosting') {
    const noWordPress = /\bwordpress\b/.test(excludedText);
    const noWebflow = /\bwebflow\b/.test(excludedText);
    if (!noWordPress && !noWebflow) return baseOptions;

    return baseOptions.map((opt) => {
      if (!opt.label.includes('WordPress') && !opt.label.includes('Webflow')) return opt;
      if (noWordPress && !noWebflow) {
        return {
          label: 'Self-Editable CMS (Webflow)',
          value: 'No-code / CMS platform (Webflow)',
          hint: 'Visual CMS without excluded stack',
        };
      }
      if (noWebflow && !noWordPress) {
        return {
          label: 'Self-Editable CMS (WordPress)',
          value: 'Managed CMS platform (WordPress)',
          hint: 'Managed CMS without excluded stack',
        };
      }
      return {
        label: 'Headless / Light Admin Panel',
        value: 'Lightweight content editor without WordPress or Webflow',
        hint: 'Respects platform exclusions',
      };
    });
  }

  return baseOptions;
}

export function applyBuilderResolutionsToBrief(
  brief: DraftBrief,
  resolutions: Partial<Record<DecisionDimensionKey, { value: string; label: string }>>
): DraftBrief {
  const entries = Object.entries(resolutions) as Array<
    [DecisionDimensionKey, { value: string; label: string } | undefined]
  >;
  if (entries.length === 0) return brief;

  const nextFields = brief.fields.map((field) => {
    if (field.signedOffBy || (field.edited && !field.draftByBuilder)) return field;
    const matchEntry = entries.find(([key, val]) => val && DECISION_CARD_TEMPLATES[key].briefFieldKey === field.key);
    if (!matchEntry || !matchEntry[1]) return field;
    const [decKey, val] = matchEntry;
    if (decKey === 'scope_pages' && !field.isTbc) {
      return {
        ...field,
        value: `${field.value.replace(/\s*(?:Unresolved scope|Draft scope:).*$/i, '')} Draft scope: ${val.value}.`,
        draftByBuilder: true,
      };
    }
    return {
      ...field,
      value: `${val.value} (Drafted — needs client sign-off)`,
      isTbc: false,
      draftByBuilder: true,
    };
  });

  return {
    ...brief,
    fields: nextFields,
  };
}

export function buildDecisionCardQuestions(
  decisions: DecisionDimension[],
  findings: AuditFinding[]
): DecisionCardQuestion[] {
  return decisions
    .filter((d) => d.status !== 'Confirmed')
    .map((d) => {
      const tpl = DECISION_CARD_TEMPLATES[d.key];
      const relatedFinding = findings.find(
        (f) => f.decisionKey === d.key && (f.status === 'Unclear' || f.status === 'Missing')
      );
      return {
        id: `dc-${d.key}`,
        decisionKey: d.key,
        briefFieldKey: tpl.briefFieldKey,
        topic: d.label,
        prompt:
          relatedFinding?.suggestedQuestion ??
          `Please confirm your preference for ${d.label.toLowerCase()}.`,
        triggeredByQuote: d.citation?.quote,
        inputType: tpl.inputType,
        options: getContextualDecisionOptions(d.key, findings),
        scopeDisclaimer: tpl.disclaimer,
      };
    });
}

export function mergeSignedOffState(
  findings: AuditFinding[],
  decisions: DecisionDimension[],
  brief: DraftBrief,
  signedResolutions: Partial<Record<DecisionDimensionKey, { value: string; signedOffBy: string }>> = {}
): {
  decisions: DecisionDimension[];
  openBlockers: AuditFinding[];
  polishNotes: AuditFinding[];
  resolvedFindings: AuditFinding[];
} {
  const signedByDecision = new Map<DecisionDimensionKey, { value: string; signedOffBy: string }>();
  for (const [k, v] of Object.entries(signedResolutions)) {
    if (v?.signedOffBy) {
      signedByDecision.set(k as DecisionDimensionKey, v);
    }
  }
  for (const field of brief.fields) {
    if (field.key === 'projectSummary' || !field.signedOffBy) continue;
    const decEntry = (Object.keys(DECISION_CARD_TEMPLATES) as DecisionDimensionKey[]).find(
      (k) => DECISION_CARD_TEMPLATES[k].briefFieldKey === field.key
    );
    if (decEntry && !signedByDecision.has(decEntry)) {
      signedByDecision.set(decEntry, { value: field.value, signedOffBy: field.signedOffBy });
    }
  }

  const mergedDecisions = decisions.map((d) => {
    const signed = signedByDecision.get(d.key);
    if (!signed) return d;
    return {
      ...d,
      status: 'Confirmed' as const,
      summary: `${signed.value} (Signed off by ${signed.signedOffBy})`,
    };
  });

  const decisionStatus = new Map(mergedDecisions.map((d) => [d.key, d.status]));
  const allCoreSettled = mergedDecisions.every((d) => d.status === 'Confirmed');

  const openBlockers: AuditFinding[] = [];
  const polishNotes: AuditFinding[] = [];
  const resolvedFindings: AuditFinding[] = [];

  for (const f of findings) {
    if (f.status === 'Confirmed' || f.status === 'OutOfScope') {
      resolvedFindings.push(f);
      continue;
    }

    const signed = f.decisionKey ? signedByDecision.get(f.decisionKey) : undefined;
    if (signed) {
      resolvedFindings.push({
        ...f,
        status: 'Confirmed',
        detail: `Resolved & signed off by ${signed.signedOffBy}: ${signed.value}`,
        suggestedQuestion: undefined,
      });
      continue;
    }

    const decAlreadyConfirmed = f.decisionKey ? decisionStatus.get(f.decisionKey) === 'Confirmed' : false;
    if (allCoreSettled && decAlreadyConfirmed) {
      polishNotes.push(f);
    } else {
      openBlockers.push(f);
    }
  }

  return { decisions: mergedDecisions, openBlockers, polishNotes, resolvedFindings };
}

export function applyClientSubmission(
  brief: DraftBrief,
  checklist: ChecklistItem[],
  submission: ClientSubmission
): {
  updatedBrief: DraftBrief;
  updatedChecklist: ChecklistItem[];
  resolvedKeys: DecisionDimensionKey[];
} {
  const resolvedKeys: DecisionDimensionKey[] = [];
  const answerByField = new Map<BriefField['key'], ClientSubmission['answers'][number]>();
  const answerByDecision = new Map<DecisionDimensionKey, ClientSubmission['answers'][number]>();

  for (const ans of submission.answers) {
    if (!ans.selectedValue.trim()) continue;
    resolvedKeys.push(ans.decisionKey);
    answerByDecision.set(ans.decisionKey, ans);
    if (ans.briefFieldKey) {
      answerByField.set(ans.briefFieldKey, ans);
    }
  }

  const nextFields = brief.fields.map((field) => {
    const ans = answerByField.get(field.key);
    if (!ans) return field;
    const combined = ans.note?.trim()
      ? `${ans.selectedValue} — Note: ${ans.note.trim()}`
      : ans.selectedValue;
    return {
      ...field,
      value:
        field.key === 'projectSummary' && !field.isTbc
          ? `${field.value.replace(/\s*(?:Unresolved scope|Draft scope:).*$/i, '')} Scope confirmed: ${combined}.`
          : combined,
      isTbc: false,
      edited: true,
      draftByBuilder: false,
      signedOffBy: submission.respondentName,
      signedOffAt: submission.submittedAt,
    };
  });

  const stillOpenCount = nextFields.filter((f) => f.key !== 'projectSummary' && (f.isTbc || f.draftByBuilder)).length;
  const scopePagesAnswered = answerByDecision.has('scope_pages');
  const refreshedFields = nextFields.map((field) => {
    if (field.key !== 'projectSummary') return field;
    const baseText = field.value.replace(/\s*(?:Unresolved scope|Remaining open areas|All key scope areas).*$/i, '').trim();
    const updatedSummary =
      stillOpenCount === 0
        ? `${baseText} All key scope fields signed off (${submission.respondentName}).`.trim()
        : `${baseText} ${stillOpenCount} ${stillOpenCount === 1 ? 'item remains' : 'items remain'} "To be confirmed".`.trim();
    return {
      ...field,
      value: updatedSummary,
      isTbc: false,
      signedOffBy:
        scopePagesAnswered || stillOpenCount === 0 ? submission.respondentName : field.signedOffBy,
      signedOffAt:
        scopePagesAnswered || stillOpenCount === 0 ? submission.submittedAt : field.signedOffAt,
    };
  });

  const appendSignedItem = (
    items: DraftBrief['deliverables'],
    decisionKey: DecisionDimensionKey,
    prefix: string
  ) => {
    const ans = answerByDecision.get(decisionKey);
    if (!ans) return items;
    return [
      ...items,
      {
        id: `bi-client-${prefix}-${Date.now()}`,
        text: `${ans.selectedValue} (Signed off by ${submission.respondentName})`,
        citation: null,
        source: 'client_card' as const,
      },
    ];
  };

  const nextDeliverables = appendSignedItem(brief.deliverables, 'scope_pages', 'scope');
  const nextFeatures = appendSignedItem(brief.features, 'functionality', 'feat');
  const nextResponsibilities = appendSignedItem(brief.responsibilities, 'content_ownership', 'owner');

  const nextChecklist = checklist.map((item) => {
    if (item.status === 'Confirmed') return item;
    for (const ans of submission.answers) {
      if (!ans.selectedValue.trim()) continue;
      if (item.title.toLowerCase().includes(ans.topic.toLowerCase().split('&')[0].trim())) {
        return {
          ...item,
          title: `${ans.topic}: ${ans.selectedValue}`,
          status: 'Confirmed' as const,
          checked: true,
          source: 'client_card' as const,
        };
      }
    }
    return item;
  });

  return {
    updatedBrief: {
      ...brief,
      fields: refreshedFields,
      deliverables: nextDeliverables,
      features: nextFeatures,
      responsibilities: nextResponsibilities,
    },
    updatedChecklist: nextChecklist,
    resolvedKeys,
  };
}
