import type {
  AnalysisResult,
  AnalysisStats,
  AuditFinding,
  CustomDomainPack,
  DecisionDimension,
  DomainPackKey,
  HighlightSpan,
  SourceChannel,
} from './types';
import { applyCustomSpreadOverrides } from './customDomains';
import { extractConfirmedAndUnclear } from './extractors';
import {
  buildChecklist,
  buildClientQuestions,
  buildDraftBrief,
  evaluateDecisions,
} from './briefBuilder';
import { detectDomainPack, DOMAIN_PACKS } from './lexicon';
import { parseInboundPayload } from './sanitizer';
import { assessAmbiguitySpread, detectContradictions } from './riskAndDiff';

export interface AnalyzeOptions {
  domain?: DomainPackKey;
  channel?: SourceChannel;
  filename?: string;
  customPack?: CustomDomainPack | null;
}

export function computeAnalysisStats(
  findings: AuditFinding[],
  decisions: DecisionDimension[]
): AnalysisStats {
  const decisionsSettled = decisions.filter((d) => d.status === 'Confirmed').length;
  return {
    confirmed: findings.filter((f) => f.status === 'Confirmed').length,
    unclear: findings.filter((f) => f.status === 'Unclear').length,
    missing: findings.filter((f) => f.status === 'Missing').length,
    outOfScope: findings.filter((f) => f.status === 'OutOfScope').length,
    decisionsSettled,
    decisionsTotal: decisions.length,
    readinessPct: decisions.length ? Math.round((decisionsSettled / decisions.length) * 100) : 0,
  };
}

export function analyzeProjectRequest(
  rawRequest: string,
  options: AnalyzeOptions = {}
): AnalysisResult {
  const channel = options.channel ?? 'manual';
  const envelope = parseInboundPayload(rawRequest, channel, options.filename);
  const workingText = envelope.cleanedText;
  const trimmed = workingText.trim();
  const customPack = options.customPack ?? null;
  const domain = customPack?.baseDomain ?? options.domain ?? detectDomainPack(trimmed);
  const rubricId = customPack?.id ?? domain;
  const rubricLabel = customPack?.label ?? DOMAIN_PACKS[domain].label;

  if (!trimmed) {
    return {
      rawRequest: workingText,
      domain,
      rubricId,
      rubricLabel,
      customPack,
      envelope,
      findings: [],
      decisions: [],
      brief: {
        title: 'Project Brief (Paste or import a request to begin)',
        fields: [],
        deliverables: [],
        features: [],
        constraints: [],
        responsibilities: [],
        exclusions: [],
      },
      checklist: [],
      questions: [],
      contradictions: [],
      ambiguitySpread: {
        unsettledCount: 9,
        forkRangeLabel: 'Paste a project request to compute architectural scope spread',
        minimalInterpretation: '—',
        maximalInterpretation: '—',
        riskLevel: 'High',
      },
      stats: {
        confirmed: 0,
        unclear: 0,
        missing: 0,
        outOfScope: 0,
        decisionsSettled: 0,
        decisionsTotal: 9,
        readinessPct: 0,
      },
      engineMode: 'deterministic',
      rejectedAiClaimsCount: 0,
    };
  }

  const extracted = extractConfirmedAndUnclear(workingText);
  const { decisions, missingFindings } = evaluateDecisions(
    extracted,
    domain,
    customPack?.domainOverrides
  );
  const findings = [...extracted, ...missingFindings];

  const brief = buildDraftBrief(workingText, findings, decisions);
  const checklist = buildChecklist(findings, decisions);
  const questions = buildClientQuestions(findings, decisions);
  const contradictions = detectContradictions(findings, workingText);
  const ambiguitySpread = applyCustomSpreadOverrides(
    assessAmbiguitySpread(decisions, findings, domain),
    customPack
  );

  return {
    rawRequest: workingText,
    domain,
    rubricId,
    rubricLabel,
    customPack,
    envelope,
    findings,
    decisions,
    brief,
    checklist,
    questions,
    contradictions,
    ambiguitySpread,
    stats: computeAnalysisStats(findings, decisions),
    engineMode: 'deterministic',
    rejectedAiClaimsCount: 0,
  };
}

/**
 * Builds non-overlapping character highlight spans across the verbatim request text.
 */
export function buildHighlightSpans(result: AnalysisResult): HighlightSpan[] {
  const raw = result.rawRequest;
  if (!raw) return [];

  const cited = result.findings.filter(
    (f): f is typeof f & { citation: NonNullable<typeof f.citation> } =>
      (f.status === 'Confirmed' || f.status === 'Unclear' || f.status === 'OutOfScope') &&
      f.citation !== null
  );

  if (cited.length === 0) return [];

  const boundaries = new Set<number>();
  for (const f of cited) {
    boundaries.add(Math.max(0, f.citation.start));
    boundaries.add(Math.min(raw.length, f.citation.end));
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);

  const spans: HighlightSpan[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (start >= end) continue;

    const active = cited.filter((f) => f.citation.start <= start && f.citation.end >= end);
    if (active.length === 0) continue;

    const hasOutOfScope = active.some((f) => f.status === 'OutOfScope');
    const hasUnclear = active.some((f) => f.status === 'Unclear');
    const status: HighlightSpan['status'] = hasOutOfScope
      ? 'OutOfScope'
      : hasUnclear
        ? 'Unclear'
        : 'Confirmed';

    spans.push({
      id: `span-${start}-${end}`,
      start,
      end,
      status,
      findingIds: active.map((f) => f.id),
    });
  }

  return spans;
}
