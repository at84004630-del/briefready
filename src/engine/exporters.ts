import type {
  AnalysisResult,
  BaselineSnapshot,
  BriefItem,
  ChecklistItem,
  ClientQuestion,
  DraftBrief,
} from './types';

function formatBriefItemsText(items: BriefItem[], emptyText = '- To be confirmed'): string {
  if (items.length === 0) return emptyText;
  return items
    .map((item) => {
      const cite = item.citation ? ` (Source: "${item.citation.quote}")` : '';
      return `- ${item.text}${cite}`;
    })
    .join('\n');
}

export function exportBriefMarkdown(brief: DraftBrief, rawRequest: string): string {
  const lines: string[] = [
    `# ${brief.title}`,
    '',
    '> Generated strictly from confirmed client statements & signed Decision Card inputs. Unsettled fields remain **To be confirmed**.',
    '',
    '## Original Request (Verbatim)',
    '```text',
    rawRequest.trim(),
    '```',
    '',
  ];

  for (const field of brief.fields) {
    lines.push(`## ${field.label}`);
    lines.push(field.value);
    if (field.signedOffBy) {
      lines.push(`*Client sign-off:* ${field.signedOffBy} (${field.signedOffAt ?? 'Confirmed'})`);
    } else if (field.citations.length > 0) {
      lines.push(`*Confirmed from:* ${field.citations.map((c) => `"${c.quote}"`).join(', ')}`);
    }
    lines.push('');
  }

  lines.push('## Confirmed Deliverables');
  lines.push(formatBriefItemsText(brief.deliverables));
  lines.push('');

  lines.push('## Confirmed Functional Features');
  lines.push(formatBriefItemsText(brief.features));
  lines.push('');

  lines.push('## Confirmed Constraints & Standards');
  lines.push(formatBriefItemsText(brief.constraints));
  lines.push('');

  lines.push('## Client & Team Responsibilities');
  lines.push(formatBriefItemsText(brief.responsibilities));
  lines.push('');

  if (brief.exclusions.length > 0) {
    lines.push('## Explicitly Out of Scope (Client Exclusions)');
    lines.push(formatBriefItemsText(brief.exclusions, '- None specified'));
    lines.push('');
  }

  return lines.join('\n');
}

export function exportChecklistMarkdown(checklist: ChecklistItem[]): string {
  const confirmed = checklist.filter((c) => c.status === 'Confirmed');
  const tbc = checklist.filter((c) => c.status === 'To be confirmed');

  const formatRow = (item: ChecklistItem) => {
    const box = item.checked ? '[x]' : '[ ]';
    const cite = item.citation ? ` — "${item.citation.quote}"` : '';
    return `- ${box} **[${item.status}]** ${item.title}${cite}`;
  };

  const sections: string[] = ['# Deliverables & Pre-Work Checklist', ''];
  if (confirmed.length > 0) {
    sections.push('## Confirmed Scope Items');
    sections.push(...confirmed.map(formatRow));
    sections.push('');
  }
  if (tbc.length > 0) {
    sections.push('## Open Gates (To be confirmed before work begins)');
    sections.push(...tbc.map(formatRow));
    sections.push('');
  }
  return sections.join('\n');
}

export function exportQuestionsMessage(
  questions: ClientQuestion[],
  mode: 'email' | 'list' = 'email'
): string {
  const active = questions.filter((q) => q.included);
  if (active.length === 0) {
    return 'No client questions selected.';
  }

  if (mode === 'list') {
    return active
      .map((q, idx) => `${idx + 1}. [${q.priority} - ${q.topic}] ${q.question}`)
      .join('\n');
  }

  const lines = [
    'Hi,',
    '',
    'Thanks for sending over your project request. To make sure we scope, estimate, and build this accurately without guessing any details, could you please clarify the following points before we kick off?',
    '',
  ];

  active.forEach((q, idx) => {
    lines.push(`${idx + 1}. ${q.topic}: ${q.question}`);
  });

  lines.push('');
  lines.push('Once these are confirmed, we can lock in the final project brief, timeline, and deliverables.');
  lines.push('');
  lines.push('Best regards,');

  return lines.join('\n');
}

export function exportMailtoUri(questions: ClientQuestion[], briefTitle: string): string {
  const subject = encodeURIComponent(`Quick scope clarifications: ${briefTitle}`);
  const body = encodeURIComponent(exportQuestionsMessage(questions, 'email'));
  return `mailto:?subject=${subject}&body=${body}`;
}

export function exportWebhookPayload(
  result: AnalysisResult,
  baseline: BaselineSnapshot | null
): Record<string, unknown> {
  const tbcCount = result.brief.fields.filter((f) => f.isTbc).length;
  return {
    tool: 'BriefReady',
    version: '2.0',
    timestamp: new Date().toISOString(),
    sourceChannel: result.envelope?.channel ?? 'manual',
    domainPack: result.domain,
    readinessPct: result.stats.readinessPct,
    decisionsSettled: `${result.stats.decisionsSettled}/${result.stats.decisionsTotal}`,
    tbcFieldsRemaining: tbcCount,
    baselineLocked: Boolean(baseline),
    baselineLockedAt: baseline?.lockedAt ?? null,
    summaryText: `BriefReady Audit (${result.brief.title}): ${result.stats.confirmed} Confirmed, ${result.stats.unclear} Unclear, ${result.stats.missing} Missing, ${result.contradictions.length} Contradiction(s). Readiness: ${result.stats.readinessPct}%.`,
    text: `*BriefReady Audit — ${result.brief.title}*\n• Readiness: ${result.stats.readinessPct}% (${result.stats.decisionsSettled}/${result.stats.decisionsTotal} decisions)\n• Confirmed: ${result.stats.confirmed} | Unclear: ${result.stats.unclear} | Missing: ${result.stats.missing} | Out of Scope: ${result.stats.outOfScope}\n• Unsettled Fields: ${tbcCount}`,
    brief: result.brief,
    checklist: result.checklist,
    questions: result.questions.filter((q) => q.included),
  };
}

export function exportFullPackageMarkdown(result: AnalysisResult): string {
  return [
    exportBriefMarkdown(result.brief, result.rawRequest),
    '---',
    '',
    exportChecklistMarkdown(result.checklist),
    '---',
    '',
    '# Client Clarification Questions',
    '',
    exportQuestionsMessage(result.questions, 'list'),
  ].join('\n');
}
