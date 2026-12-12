import type {
  AmbiguitySpread,
  AuditFinding,
  BaselineSnapshot,
  ContradictionItem,
  DecisionDimension,
  DomainPackKey,
  ScopeDiffItem,
  ScopeDiffResult,
} from './types';
import { extractConfirmedAndUnclear } from './extractors';

/**
 * Computes structural architectural spread from unsettled decisions without inventing dollar estimates.
 */
export function assessAmbiguitySpread(
  decisions: DecisionDimension[],
  findings: AuditFinding[],
  domain: DomainPackKey
): AmbiguitySpread {
  const unsettled = decisions.filter((d) => d.status !== 'Confirmed');
  const count = unsettled.length;

  const riskLevel: AmbiguitySpread['riskLevel'] =
    count >= 6 ? 'High' : count >= 3 ? 'Moderate' : 'Low';

  const hasConfirmedFeature = findings.some((f) => f.status === 'Confirmed' && f.category === 'Feature');

  let minimalInterpretation = '1 focused single-page / minimal v1 workflow with client-supplied assets';
  let maximalInterpretation = 'Multi-screen custom build + CMS/integrations + copywriting & ongoing support';

  if (domain === 'saas') {
    minimalInterpretation = 'Single-role MVP flow with email auth and pre-existing API';
    maximalInterpretation = 'Multi-tenant RBAC, SSO, custom billing, analytics & SLA infrastructure';
  } else if (domain === 'ecommerce') {
    minimalInterpretation = 'Single-product checkout page with 1 payment gateway';
    maximalInterpretation = 'Multi-category SKU catalog, variants, shipping/tax automation & ERP sync';
  } else if (domain === 'internal_tool') {
    minimalInterpretation = 'Read-only viewer over clean CSV/Sheet source';
    maximalInterpretation = 'Role-gated CRUD ops portal with live DB sync, audit logs & automated alerts';
  } else if (hasConfirmedFeature && count <= 3) {
    minimalInterpretation = 'Tightly bounded scope around stated features with minor asset alignment';
    maximalInterpretation = 'Expanded page count + extra revision rounds if ownership stays unpinned';
  }

  return {
    unsettledCount: count,
    forkRangeLabel:
      count === 0
        ? '0 unresolved architectural forks — ready to lock baseline'
        : `${count} unresolved architectural fork${count === 1 ? '' : 's'} (do not lock fixed quote yet)`,
    minimalInterpretation,
    maximalInterpretation,
    riskLevel,
  };
}

/**
 * Detects clashes inside a request: urgent timeline vs. heavy scope, tight budget vs. complex features,
 * or explicit exclusions conflicting with positive feature requests.
 */
export function detectContradictions(
  findings: AuditFinding[],
  _rawText: string
): ContradictionItem[] {
  const contradictions: ContradictionItem[] = [];
  let idx = 1;

  const urgentFinding = findings.find(
    (f) =>
      f.status === 'Unclear' &&
      f.category === 'Timeline' &&
      f.citation &&
      /\b(quickly|asap|as soon as possible|immediately|right away|urgent|rush)\b/i.test(f.citation.quote)
  );

  const shortDurationFinding = findings.find(
    (f) =>
      f.status === 'Confirmed' &&
      f.category === 'Timeline' &&
      f.citation &&
      /\b(?:within|in)\s+[1-5]\s+days?\b|\bnext\s+(?:monday|tuesday|wednesday|thursday|friday)\b/i.test(
        f.citation.quote
      )
  );

  const timeConstraint = urgentFinding ?? shortDurationFinding;

  const heavyFeature = findings.find(
    (f) =>
      f.status === 'Confirmed' &&
      f.citation &&
      /\b(e-?commerce|online\s+store|marketplace|mobile\s+app|multi-?language|multi-?currency|stripe\s+checkout|payment|authentication|role-?based\s+access|api\s+integration|crm)\b/i.test(
        f.citation.quote
      )
  );

  if (timeConstraint?.citation && heavyFeature?.citation) {
    contradictions.push({
      id: `con-${idx++}`,
      title: 'Schedule vs. Functional Complexity Clash',
      severity: 'High',
      detail: `Urgent schedule ("${timeConstraint.citation.quote}") conflicts with complex build requirement ("${heavyFeature.citation.quote}") unless v1 scope is trimmed.`,
      quoteA: timeConstraint.citation,
      quoteB: heavyFeature.citation,
    });
  }

  const tightBudget = findings.find(
    (f) =>
      (f.status === 'Unclear' || f.status === 'Confirmed') &&
      f.decisionKey === 'budget_commercial' &&
      f.citation &&
      /\b(tight|cheap|low[- ]cost|minimal\s+budget|under\s+\$[1-9]\d{2}\b|under\s+\$1,?[0-4]\d{2})\b/i.test(
        f.citation.quote
      )
  );

  const multiTechOrHeavy =
    heavyFeature ??
    findings.find(
      (f) =>
        f.status === 'Confirmed' &&
        f.category === 'Feature' &&
        findings.filter((x) => x.status === 'Confirmed' && x.category === 'Feature').length >= 3
    );

  if (tightBudget?.citation && multiTechOrHeavy?.citation) {
    contradictions.push({
      id: `con-${idx++}`,
      title: 'Budget vs. Scope Tension',
      severity: 'High',
      detail: `Constrained budget ("${tightBudget.citation.quote}") is paired with substantial functional scope ("${multiTechOrHeavy.citation.quote}"). Align an MVP phased cut before quoting.`,
      quoteA: tightBudget.citation,
      quoteB: multiTechOrHeavy.citation,
    });
  }

  // Check if same entity appears in both Confirmed and OutOfScope
  const confirmed = findings.filter((f) => f.status === 'Confirmed' && f.citation);
  const excluded = findings.filter((f) => f.status === 'OutOfScope' && f.citation);
  for (const ex of excluded) {
    const exText = ex.citation!.quote.toLowerCase();
    const matchConf = confirmed.find(
      (c) => c.citation!.quote.toLowerCase() === exText
    );
    if (matchConf && matchConf.citation && ex.citation) {
      contradictions.push({
        id: `con-${idx++}`,
        title: `Conflicting Inclusion & Exclusion: "${ex.citation.quote}"`,
        severity: 'High',
        detail: `Client both requested and excluded "${ex.citation.quote}" in the same thread.`,
        quoteA: matchConf.citation,
        quoteB: ex.citation,
      });
    }
  }

  return contradictions;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(corpus: string, term: string): boolean {
  const clean = term.trim().toLowerCase();
  if (!clean || !corpus) return false;
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(clean)}(?:$|[^a-z0-9])`);
  return pattern.test(corpus);
}

/**
 * Compares a mid-project client follow-up message against the saved project plan
 * into 3 clear tiers: Included in Plan, Needs Clarity, and Extra Work / Previously Excluded.
 */
export function diffAgainstBaseline(
  baseline: BaselineSnapshot,
  newClientMessage: string
): ScopeDiffResult {
  const items: ScopeDiffItem[] = [];
  const trimmed = newClientMessage.trim();
  let idx = 1;

  if (!trimmed) {
    return {
      newMessage: newClientMessage,
      baselineId: baseline.id,
      items: [],
      materialCount: 0,
      boundaryCount: 0,
      clarificationCount: 0,
      suggestedReply: '',
    };
  }

  const baselineCorpus = [
    ...baseline.confirmedStatements,
    ...baseline.brief.deliverables.map((d) => d.text),
    ...baseline.brief.features.map((f) => f.text),
    ...baseline.brief.constraints.map((c) => c.text),
    ...baseline.brief.fields.map((f) => f.value),
  ]
    .join(' | ')
    .toLowerCase();

  const excludedCorpus = baseline.excludedStatements.join(' | ').toLowerCase();
  const parsed = extractConfirmedAndUnclear(trimmed);

  // 1. Check minor field/copy clarifications inside an existing baseline feature
  const minorClarificationRegex =
    /\b((?:add|include)\s+(?:a\s+)?(?:phone|company|message|email)\s+(?:number\s+)?field(?:\s+to\s+(?:the\s+)?[a-z0-9-]+(?:\s+(?!and\b|or\b|but\b|then\b)[a-z0-9-]+){0,2})?|(?:change|update)\s+(?:the\s+)?(?:button|heading|font|link)\s+(?:color|text)|swap\s+(?:the\s+)?logo|update\s+(?:the\s+)?(?:footer|copy|headline|address|hours))\b/gi;
  const minorRanges: Array<{ start: number; end: number }> = [];
  let minorMatch: RegExpExecArray | null;
  while ((minorMatch = minorClarificationRegex.exec(trimmed)) !== null) {
    const phrase = minorMatch[0].trim();
    minorRanges.push({
      start: minorMatch.index,
      end: minorMatch.index + minorMatch[0].length,
    });
    items.push({
      id: `diff-${idx++}`,
      phrase,
      tier: 'InScopeClarification',
      tierLabel: 'Included in Plan',
      reason: 'Small tweak to something already covered in your agreed plan.',
      matchedBaseline: 'Existing v1 deliverable / form',
    });
  }

  // 2. Evaluate parsed features, deliverables, tech, and timeline shifts against the saved plan
  for (const f of parsed) {
    if (!f.citation) continue;
    const phrase = f.citation.quote.trim();
    const lower = phrase.toLowerCase();

    if (
      items.some((i) => {
        const existing = i.phrase.toLowerCase();
        return existing === lower || containsTerm(existing, lower) || containsTerm(lower, existing);
      })
    ) {
      continue;
    }

    const isConcreteScopeItem =
      f.category === 'Feature' || f.category === 'Deliverable' || f.category === 'Constraint';

    if (isConcreteScopeItem) {
      const matchesExcluded =
        containsTerm(excludedCorpus, lower) ||
        baseline.excludedStatements.some((ex) => {
          const cleanEx = ex.trim().toLowerCase();
          return cleanEx.length >= 2 && containsTerm(lower, cleanEx);
        });

      if (matchesExcluded) {
        items.push({
          id: `diff-${idx++}`,
          phrase,
          tier: 'MaterialChangeOrder',
          tierLabel: 'Previously Excluded',
          reason: `"${phrase}" was marked out of scope in the original plan.`,
          matchedBaseline: 'Original Plan Exclusions',
        });
      } else if (containsTerm(baselineCorpus, lower)) {
        items.push({
          id: `diff-${idx++}`,
          phrase,
          tier: 'InScopeClarification',
          tierLabel: 'Included in Plan',
          reason: 'Already covered in your original plan.',
          matchedBaseline: phrase,
        });
      } else {
        items.push({
          id: `diff-${idx++}`,
          phrase,
          tier: 'MaterialChangeOrder',
          tierLabel: 'Extra Work',
          reason: `"${phrase}" wasn’t in the original plan and adds new work.`,
        });
      }
      continue;
    }

    if (f.status === 'Unclear') {
      items.push({
        id: `diff-${idx++}`,
        phrase,
        tier: 'BoundaryCheck',
        tierLabel: 'Needs Clarity',
        reason: f.detail,
      });
    }
  }

  // Fallback for unrecognized net-new imperative asks ("also add ...", "can we add ...")
  const addAskRegex = /\b(?:also\s+add|can\s+we\s+(?:also\s+)?add|please\s+include)\s+([^.,!\n;]{4,60})/gi;
  let askMatch: RegExpExecArray | null;
  while ((askMatch = addAskRegex.exec(trimmed)) !== null) {
    const askStart = askMatch.index;
    const askEnd = askStart + askMatch[0].length;
    if (minorRanges.some((r) => askStart < r.end && askEnd > r.start)) {
      continue;
    }
    const phrase = askMatch[1].trim();
    const lowerAsk = phrase.toLowerCase();
    const alreadySeen = items.some((i) => {
      const existing = i.phrase.toLowerCase();
      return existing === lowerAsk || containsTerm(existing, lowerAsk) || containsTerm(lowerAsk, existing);
    });
    if (!alreadySeen) {
      items.push({
        id: `diff-${idx++}`,
        phrase,
        tier: 'MaterialChangeOrder',
        tierLabel: 'Extra Work',
        reason: `New request ("${phrase}") wasn’t part of the original plan.`,
      });
    }
  }

  const material = items.filter((i) => i.tier === 'MaterialChangeOrder');
  const boundary = items.filter((i) => i.tier === 'BoundaryCheck');
  const clarify = items.filter((i) => i.tier === 'InScopeClarification');

  const replyLines: string[] = [
    'Hi,',
    '',
    'Thanks for sending this over! Checking this against our agreed project plan:',
    '',
  ];

  if (clarify.length > 0) {
    replyLines.push(
      `• Already Included (no extra charge): ${clarify.map((c) => `"${c.phrase}"`).join(', ')}.`
    );
  }
  if (boundary.length > 0) {
    replyLines.push(
      `• Needs a Quick Confirm: ${boundary.map((b) => `"${b.phrase}"`).join(', ')} — could you clarify what you have in mind so I can confirm if it affects scope or timeline?`
    );
  }
  if (material.length > 0) {
    replyLines.push(
      `• Extra Work (outside our original plan): ${material.map((m) => `"${m.phrase}"`).join(', ')}. Happy to add this—would you like to save it for Phase 2 after launch, or should I send over a quick Change Order quote and updated timeline?`
    );
  } else if (boundary.length === 0 && clarify.length === 0) {
    replyLines.push(
      '• Everything here looks covered by our agreed plan — no extra work or timeline changes needed.'
    );
  }

  replyLines.push('', 'Best,');

  return {
    newMessage: newClientMessage,
    baselineId: baseline.id,
    items,
    materialCount: material.length,
    boundaryCount: boundary.length,
    clarificationCount: clarify.length,
    suggestedReply: replyLines.join('\n'),
  };
}
