import type {
  AnalysisResult,
  BaselineSnapshot,
  BriefItem,
  ChecklistItem,
  ClientQuestion,
  DraftBrief,
} from './types';
import type { BriefReadyWebhookPackage } from '../shared/relayTypes';

function capitalizeLine(s: string): string {
  const t = s.trim();
  if (!t) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function cleanBulletLines(items: BriefItem[]): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const item of items) {
    const clean = capitalizeLine(item.text);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    lines.push(clean);
  }
  return lines;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface NormalizedBriefDetail {
  label: string;
  value: string;
  badgeText: string;
  badgeTone: 'agreed' | 'draft' | 'tbc' | 'confirmed';
}

export interface NormalizedBriefExport {
  title: string;
  statusLine: string;
  statusTone: 'agreed' | 'ready' | 'draft';
  rubricLabel?: string;
  overview: string;
  deliverables: string[];
  features: string[];
  details: NormalizedBriefDetail[];
  constraints: string[];
  responsibilities: string[];
  exclusions: string[];
  openQuestions: Array<{ topic: string; question: string; priorityLabel: string }>;
  rawRequest: string;
}

export function buildNormalizedBriefExport(
  brief: DraftBrief,
  rawRequest: string,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = [],
  options: { rubricLabel?: string } = {}
): NormalizedBriefExport {
  const openFieldsCount = brief.fields.filter((f) => f.isTbc || f.draftByBuilder).length;
  const overviewField = brief.fields.find((f) => f.key === 'projectSummary');
  const detailFields = brief.fields.filter((f) => f.key !== 'projectSummary');

  const statusTone: NormalizedBriefExport['statusTone'] = baseline
    ? 'agreed'
    : openFieldsCount === 0
      ? 'ready'
      : 'draft';

  const statusLine = baseline
    ? `Agreed Scope (${baseline.lockedAt})${baseline.respondentName ? ` · Signed off by ${baseline.respondentName}` : ''}`
    : openFieldsCount === 0
      ? 'Scope Ready (Pending final sign-off)'
      : `Draft Scope (${openFieldsCount} item${openFieldsCount === 1 ? '' : 's'} still To be confirmed)`;

  const details: NormalizedBriefDetail[] = detailFields.map((field) => {
    if (field.isTbc) {
      return {
        label: field.label,
        value: 'To be confirmed',
        badgeText: 'To be confirmed',
        badgeTone: 'tbc',
      };
    }
    if (field.signedOffBy) {
      return {
        label: field.label,
        value: field.value,
        badgeText: `Signed off by ${field.signedOffBy}`,
        badgeTone: 'agreed',
      };
    }
    if (field.draftByBuilder) {
      return {
        label: field.label,
        value: stripDraftSuffix(field.value),
        badgeText: 'Builder draft — needs confirmation',
        badgeTone: 'draft',
      };
    }
    return {
      label: field.label,
      value: field.value,
      badgeText: field.edited ? 'Edited' : 'Confirmed',
      badgeTone: 'confirmed',
    };
  });

  const nonBudgetConstraints = brief.constraints.filter(
    (c) =>
      !/^[$£€₹]|^(?:under|up to|max|around)\s+[$£€₹\d]/i.test(c.text.trim()) &&
      !/\b(logo|brand\s+(?:colors|guidelines|kit|book))\b/i.test(c.text)
  );

  return {
    title: brief.title.trim() || 'Project Brief',
    statusLine,
    statusTone,
    rubricLabel: options.rubricLabel?.trim() || baseline?.rubricLabel?.trim() || undefined,
    overview: overviewField?.value?.trim() ?? '',
    deliverables: cleanBulletLines(brief.deliverables),
    features: cleanBulletLines(brief.features),
    details,
    constraints: nonBudgetConstraints.map((c) => capitalizeLine(c.text)).filter(Boolean),
    responsibilities: brief.responsibilities.map((r) => capitalizeLine(r.text)).filter(Boolean),
    exclusions: cleanBulletLines(brief.exclusions),
    openQuestions: openQuestions
      .filter((q) => q.included)
      .map((q) => ({ topic: q.topic, question: q.question, priorityLabel: q.priorityLabel })),
    rawRequest: rawRequest.trim(),
  };
}

export function exportBriefMarkdown(
  brief: DraftBrief,
  rawRequest: string,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = [],
  rubricLabel?: string
): string {
  const data = buildNormalizedBriefExport(brief, rawRequest, baseline, openQuestions, { rubricLabel });

  const lines: string[] = [
    `# ${data.title}`,
    '',
    `**Status:** ${data.statusLine}`,
    ...(data.rubricLabel ? [`**Scope Checklist:** ${data.rubricLabel}`] : []),
    '',
  ];

  if (data.overview) {
    lines.push('## Overview');
    lines.push(data.overview);
    lines.push('');
  }

  lines.push('## Scope & Deliverables');
  if (data.deliverables.length > 0 || data.features.length > 0) {
    if (data.deliverables.length > 0) {
      lines.push('**Deliverables:**');
      lines.push(...data.deliverables.map((d) => `- ${d}`));
      lines.push('');
    }
    if (data.features.length > 0) {
      lines.push('**Interactive Features:**');
      lines.push(...data.features.map((f) => `- ${f}`));
      lines.push('');
    }
  } else {
    lines.push('- To be confirmed');
    lines.push('');
  }

  lines.push('## Timeline, Budget, Tech & Responsibilities');
  for (const d of data.details) {
    if (d.badgeTone === 'tbc') {
      lines.push(`- **${d.label}:** To be confirmed`);
    } else if (d.badgeTone === 'agreed' || d.badgeTone === 'draft') {
      lines.push(`- **${d.label}:** ${d.value} *(${d.badgeText})*`);
    } else {
      lines.push(`- **${d.label}:** ${d.value}`);
    }
  }
  for (const c of data.constraints) {
    lines.push(`- **Standard / Constraint:** ${c}`);
  }
  for (const r of data.responsibilities) {
    lines.push(`- **Responsibility:** ${r}`);
  }
  lines.push('');

  if (data.exclusions.length > 0) {
    lines.push('## Explicitly Out of Scope');
    lines.push(...data.exclusions.map((e) => `- ${e}`));
    lines.push('');
  }

  if (data.openQuestions.length > 0) {
    lines.push('## Open Questions Still Needing Confirmation');
    data.openQuestions.forEach((q, idx) => {
      lines.push(`${idx + 1}. **${q.topic}:** ${q.question}`);
    });
    lines.push('');
  }

  if (data.rawRequest) {
    lines.push('---');
    lines.push('');
    lines.push('## Appendix: Original Client Request');
    lines.push('');
    lines.push('> ' + data.rawRequest.split(/\r?\n/).join('\n> '));
    lines.push('');
  }

  return lines.join('\n');
}

export function exportBriefPlainText(
  brief: DraftBrief,
  rawRequest: string,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = [],
  rubricLabel?: string
): string {
  const data = buildNormalizedBriefExport(brief, rawRequest, baseline, openQuestions, { rubricLabel });
  const lines: string[] = [
    data.title.toUpperCase(),
    '='.repeat(Math.min(72, Math.max(24, data.title.length))),
    `Status: ${data.statusLine}`,
    ...(data.rubricLabel ? [`Scope Checklist: ${data.rubricLabel}`] : []),
    '',
  ];

  if (data.overview) {
    lines.push('OVERVIEW');
    lines.push(data.overview);
    lines.push('');
  }

  lines.push('SCOPE & DELIVERABLES');
  if (data.deliverables.length > 0) {
    lines.push('Deliverables:');
    data.deliverables.forEach((d) => lines.push(`  • ${d}`));
    lines.push('');
  }
  if (data.features.length > 0) {
    lines.push('Interactive Features:');
    data.features.forEach((f) => lines.push(`  • ${f}`));
    lines.push('');
  }
  if (data.deliverables.length === 0 && data.features.length === 0) {
    lines.push('  • To be confirmed');
    lines.push('');
  }

  lines.push('TIMELINE, BUDGET, TECH & RESPONSIBILITIES');
  for (const d of data.details) {
    if (d.badgeTone === 'tbc') {
      lines.push(`  • ${d.label}: To be confirmed`);
    } else if (d.badgeTone === 'agreed' || d.badgeTone === 'draft') {
      lines.push(`  • ${d.label}: ${d.value} (${d.badgeText})`);
    } else {
      lines.push(`  • ${d.label}: ${d.value}`);
    }
  }
  for (const c of data.constraints) {
    lines.push(`  • Standard / Constraint: ${c}`);
  }
  for (const r of data.responsibilities) {
    lines.push(`  • Responsibility: ${r}`);
  }
  lines.push('');

  if (data.exclusions.length > 0) {
    lines.push('EXPLICITLY OUT OF SCOPE');
    data.exclusions.forEach((e) => lines.push(`  • ${e}`));
    lines.push('');
  }

  if (data.openQuestions.length > 0) {
    lines.push('OPEN QUESTIONS STILL NEEDING CONFIRMATION');
    data.openQuestions.forEach((q, idx) => {
      lines.push(`  ${idx + 1}. ${q.topic}: ${q.question}`);
    });
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function exportBriefDocumentHtml(
  brief: DraftBrief,
  rawRequest: string,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = [],
  options: { forWord?: boolean; rubricLabel?: string } = {}
): string {
  const forWord = Boolean(options.forWord);
  const data = buildNormalizedBriefExport(brief, rawRequest, baseline, openQuestions, {
    rubricLabel: options.rubricLabel,
  });

  const badgeColors = (tone: NormalizedBriefDetail['badgeTone']) => {
    switch (tone) {
      case 'agreed':
        return 'background:#eff2ff;color:#2f44d0;border:1px solid #cad4ff;';
      case 'draft':
        return 'background:#eff2ff;color:#3b52e6;border:1px solid #cad4ff;';
      case 'tbc':
        return 'background:#f3f5f7;color:#525b6c;border:1px solid #d5dce4;';
      case 'confirmed':
        return 'background:#edf6f3;color:#034f46;border:1px solid #b3dcd0;';
    }
  };

  const statusColors =
    data.statusTone === 'agreed' || data.statusTone === 'ready'
      ? 'background:#edf6f3;color:#034f46;border:1px solid #b3dcd0;'
      : 'background:#fff9e3;color:#8f4109;border:1px solid #f3d27a;';

  const renderBulletList = (items: string[]) =>
    `<ul style="margin:6px 0 0 18px;padding:0;color:#191918;">${items
      .map((item) => `<li style="margin-bottom:4px;">${escapeHtml(item)}</li>`)
      .join('')}</ul>`;

  const detailsRows = data.details
    .map(
      (d) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #ece8d8;width:34%;vertical-align:top;font-weight:600;color:#4a4942;font-size:13px;">${escapeHtml(d.label)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #ece8d8;vertical-align:top;color:${d.badgeTone === 'tbc' ? '#525b6c' : '#191918'};font-style:${d.badgeTone === 'tbc' ? 'italic' : 'normal'};font-size:13.5px;">
          ${escapeHtml(d.value)}
          ${
            d.badgeTone === 'agreed' || d.badgeTone === 'draft'
              ? `<span style="display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:700;${badgeColors(d.badgeTone)}">${escapeHtml(d.badgeText)}</span>`
              : ''
          }
        </td>
      </tr>`
    )
    .join('');

  const extraRows = [
    ...data.constraints.map((c) => ({ label: 'Standard / Constraint', value: c })),
    ...data.responsibilities.map((r) => ({ label: 'Responsibility', value: r })),
  ]
    .map(
      (row) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #ece8d8;width:34%;vertical-align:top;font-weight:600;color:#4a4942;font-size:13px;">${escapeHtml(row.label)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #ece8d8;vertical-align:top;color:#191918;font-size:13.5px;">${escapeHtml(row.value)}</td>
      </tr>`
    )
    .join('');

  const htmlOpen = forWord
    ? `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">`
    : `<html lang="en">`;

  const wordConditional = forWord
    ? `<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->`
    : '';

  return `<!DOCTYPE html>
${htmlOpen}
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(data.title)}</title>
  ${wordConditional}
  <style>
    @page { size: letter; margin: 0.7in 0.75in; }
    body {
      font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Calibri, Arial, sans-serif;
      color: #191918;
      background: #ffffff;
      margin: 0;
      padding: ${forWord ? '0' : '28px 34px'};
      line-height: 1.52;
      font-size: 14px;
    }
    .doc-wrap { max-width: 780px; margin: 0 auto; }
    h1 {
      font-family: Georgia, 'Times New Roman', serif;
      font-size: 25px;
      line-height: 1.22;
      margin: 0 0 10px 0;
      color: #191918;
    }
    h2 {
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #034f46;
      border-bottom: 1.5px solid #e3decb;
      padding-bottom: 4px;
      margin: 22px 0 10px 0;
    }
    h3 {
      font-size: 13.5px;
      color: #191918;
      margin: 12px 0 4px 0;
    }
    p { margin: 0 0 10px 0; }
    @media print {
      body { padding: 0; }
      .no-break { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="doc-wrap">
    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#034f46;margin-bottom:6px;">
      BriefReady · Client-Verified Scope Brief${data.rubricLabel ? ` · ${escapeHtml(data.rubricLabel)}` : ''}
    </div>
    <h1>${escapeHtml(data.title)}</h1>
    <div style="display:inline-block;padding:5px 11px;border-radius:6px;font-size:12.5px;font-weight:700;margin-bottom:14px;${statusColors}">
      ${escapeHtml(data.statusLine)}
    </div>

    ${
      data.overview
        ? `<div class="no-break" style="background:#faf9f2;border:1px solid #e3decb;border-radius:8px;padding:12px 14px;margin-bottom:16px;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#757368;margin-bottom:4px;">Overview</div>
            <p style="margin:0;color:#191918;">${escapeHtml(data.overview)}</p>
          </div>`
        : ''
    }

    <div class="no-break">
      <h2>Scope &amp; Deliverables</h2>
      ${data.deliverables.length > 0 ? `<h3>Deliverables</h3>${renderBulletList(data.deliverables)}` : ''}
      ${data.features.length > 0 ? `<h3>Interactive Features</h3>${renderBulletList(data.features)}` : ''}
      ${data.deliverables.length === 0 && data.features.length === 0 ? '<p style="color:#525b6c;font-style:italic;">To be confirmed</p>' : ''}
    </div>

    <div class="no-break">
      <h2>Timeline, Budget, Tech &amp; Responsibilities</h2>
      <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;border:1px solid #ece8d8;">
        <tbody>
          ${detailsRows}
          ${extraRows}
        </tbody>
      </table>
    </div>

    ${
      data.exclusions.length > 0
        ? `<div class="no-break">
            <h2>Explicitly Out of Scope</h2>
            ${renderBulletList(data.exclusions)}
          </div>`
        : ''
    }

    ${
      data.openQuestions.length > 0
        ? `<div class="no-break">
            <h2>Open Questions Still Needing Confirmation</h2>
            <ol style="margin:6px 0 0 20px;padding:0;color:#191918;">
              ${data.openQuestions
                .map(
                  (q) =>
                    `<li style="margin-bottom:6px;"><strong>${escapeHtml(q.topic)}:</strong> ${escapeHtml(q.question)}</li>`
                )
                .join('')}
            </ol>
          </div>`
        : ''
    }

    ${
      data.rawRequest
        ? `<div class="no-break" style="margin-top:24px;padding-top:12px;border-top:1px solid #e3decb;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#757368;margin-bottom:6px;">
              Reference: Original Client Request
            </div>
            <div style="font-size:12.5px;color:#4a4942;background:#f6f4ea;border-left:3px solid #ccc5ae;padding:10px 12px;">
              ${escapeHtml(data.rawRequest).replace(/\r?\n/g, '<br/>')}
            </div>
          </div>`
        : ''
    }
  </div>
</body>
</html>`;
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

/** Builds the structured JSON package sent to webhook automations (Slack, Zapier, n8n, Linear). */
export function exportWebhookPayload(
  result: AnalysisResult,
  baseline: BaselineSnapshot | null
): BriefReadyWebhookPackage {
  const tbcFields = result.brief.fields.filter((f) => f.isTbc);
  const confirmedRequirements = result.findings
    .filter((f) => f.status === 'Confirmed' && f.citation)
    .map((f) => ({
      category: f.category,
      title: f.title,
      quote: f.citation!.quote,
    }));

  const missingDecisions = result.decisions
    .filter((d) => d.status === 'Missing')
    .map((d) => ({ topic: d.label, reason: d.summary }));

  const unclearWording = result.findings
    .filter((f) => f.status === 'Unclear')
    .map((f) => ({
      phrase: f.citation?.quote || f.title,
      note: f.detail,
    }));

  const includedQuestions = result.questions.filter((q) => q.included);

  return {
    tool: 'BriefReady',
    version: '2.0',
    timestamp: new Date().toISOString(),
    sourceChannel: result.envelope?.channel ?? 'manual',
    domainPack: result.domain,
    readinessPct: result.stats.readinessPct,
    decisionsSettled: `${result.stats.decisionsSettled}/${result.stats.decisionsTotal}`,
    tbcFieldsRemaining: tbcFields.length,
    baselineLocked: Boolean(baseline),
    baselineLockedAt: baseline?.lockedAt ?? null,
    summaryText: `BriefReady Audit (${result.brief.title}): ${result.stats.confirmed} Confirmed, ${result.stats.unclear} Unclear, ${result.stats.missing} Missing, ${result.contradictions.length} Contradiction(s). Readiness: ${result.stats.readinessPct}%.`,
    text: `*BriefReady Audit — ${result.brief.title}*\n• Readiness: ${result.stats.readinessPct}% (${result.stats.decisionsSettled}/${result.stats.decisionsTotal} decisions)\n• Confirmed: ${result.stats.confirmed} | Unclear: ${result.stats.unclear} | Missing: ${result.stats.missing} | Out of Scope: ${result.stats.outOfScope}\n• Unsettled Fields: ${tbcFields.length}`,
    confirmedRequirements,
    tbcRisks: {
      contradictions: result.contradictions.map((c) => ({ title: c.title, detail: c.detail })),
      missingDecisions,
      unclearWording,
      unsettledFields: tbcFields.map((f) => f.label),
    },
    openQuestions: includedQuestions.map((q) => ({ topic: q.topic, question: q.question })),
    brief: result.brief,
    checklist: result.checklist,
    questions: includedQuestions,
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

export type BriefDownloadFormat =
  | 'brief_pdf'
  | 'slides_studio'
  | 'doc'
  | 'print'
  | 'txt'
  | 'md'
  | 'snapshot';

export type ExportChannel =
  | 'gmail'
  | 'outlook_live'
  | 'outlook_office'
  | 'whatsapp'
  | 'sms'
  | 'mailto';

export interface RecipientMeta {
  email: string;
  firstName: string;
  replySubject: string;
}

export interface ChannelMessageBundle {
  recipientEmail: string;
  subject: string;
  emailBody: string;
  chatBody: string;
  smsBody: string;
}

const MAX_COMPOSE_URL_LEN = 1800;

export function parseRecipientMeta(
  sender?: string,
  rawSubject?: string,
  fallbackSubject = 'Project Scope Summary'
): RecipientMeta {
  const raw = (sender ?? '').trim();
  const angleEmail = raw.match(/<([^>\s]+@[^>\s]+)>/);
  const plainEmail = raw.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  const email = (angleEmail?.[1] ?? plainEmail?.[0] ?? '').trim();

  let firstName = 'there';
  const displayPart = raw.replace(/<[^>]+>/g, '').trim();
  if (displayPart && !displayPart.includes('@') && !displayPart.includes('_')) {
    const token = displayPart.split(/\s+/)[0]?.replace(/[^A-Za-z'-]/g, '');
    if (token && token.length >= 2) {
      firstName = token;
    }
  }

  const trimmedSub = (rawSubject ?? '').trim();
  const replySubject = trimmedSub
    ? /^re:/i.test(trimmedSub)
      ? trimmedSub
      : `Re: ${trimmedSub}`
    : fallbackSubject;

  return { email, firstName, replySubject };
}

function clampSmsText(text: string, maxLen = 480): string {
  const clean = text.replace(/\n{3,}/g, '\n\n').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

function stripDraftSuffix(val: string): string {
  return val.replace(/\s*\(Drafted\s*[—-]\s*needs client sign-off\)\s*$/i, '').trim();
}

export function buildFinalizedBriefBundle(
  brief: DraftBrief,
  baseline: BaselineSnapshot | null,
  sourceMeta?: { sender?: string; subject?: string }
): ChannelMessageBundle {
  const cleanProjectName =
    (brief.title || 'Project Brief').replace(/^Project Brief\s*[—-]\s*/i, '').trim() ||
    'Project Brief';

  const meta = parseRecipientMeta(
    sourceMeta?.sender,
    sourceMeta?.subject,
    `Project Brief — ${cleanProjectName}`
  );

  const openFields = brief.fields.filter((f) => f.isTbc || f.draftByBuilder);
  const settledFields = brief.fields.filter(
    (f) =>
      !f.isTbc &&
      !f.draftByBuilder &&
      !(f.key === 'projectSummary' && /stay marked\s+"?To be confirmed"?/i.test(f.value))
  );

  const statusLabel = baseline
    ? openFields.length === 0
      ? `Agreed & Saved Plan${baseline.respondentName ? ` · Signed off by ${baseline.respondentName}` : ''}`
      : `Saved Plan · ${openFields.length} item${openFields.length === 1 ? '' : 's'} still to confirm`
    : openFields.length === 0
      ? 'Ready Project Brief'
      : `Draft Project Brief · ${openFields.length} item${openFields.length === 1 ? '' : 's'} to confirm`;

  // 1. Plain-Text Email Profile
  const emailLines: string[] = [
    `Hi ${meta.firstName},`,
    '',
    `Here is the project brief for ${cleanProjectName} (${statusLabel}):`,
    '',
  ];

  if (brief.deliverables.length > 0) {
    emailLines.push('Confirmed Deliverables:');
    brief.deliverables.forEach((d) => emailLines.push(`- ${d.text}`));
    emailLines.push('');
  }

  if (brief.features.length > 0) {
    emailLines.push('Confirmed Features:');
    brief.features.forEach((f) => emailLines.push(`- ${f.text}`));
    emailLines.push('');
  }

  if (settledFields.length > 0) {
    emailLines.push('Scope Details & Parameters:');
    settledFields.forEach((f) => emailLines.push(`- ${f.label}: ${f.value}`));
    emailLines.push('');
  }

  if (brief.constraints.length > 0 || brief.responsibilities.length > 0) {
    emailLines.push('Constraints & Responsibilities:');
    brief.constraints.forEach((c) => emailLines.push(`- ${c.text}`));
    brief.responsibilities.forEach((r) => emailLines.push(`- ${r.text}`));
    emailLines.push('');
  }

  if (brief.exclusions.length > 0) {
    emailLines.push('Out of Scope (Explicitly Excluded):');
    brief.exclusions.forEach((ex) => emailLines.push(`- ${ex.text}`));
    emailLines.push('');
  }

  if (openFields.length > 0) {
    emailLines.push('Items Still Needing Confirmation:');
    openFields.forEach((f) => {
      const desc = f.draftByBuilder
        ? `${stripDraftSuffix(f.value)} (Draft — needs sign-off)`
        : 'To be confirmed';
      emailLines.push(`- ${f.label}: ${desc}`);
    });
    emailLines.push('');
  }

  emailLines.push(
    openFields.length === 0
      ? 'Please let me know if anything else needs adjustment.'
      : 'Please reply or confirm the open items above so we can finalize.'
  );
  emailLines.push('');
  emailLines.push('Best regards,');

  // 2. WhatsApp / Chat Profile (*bold* single-asterisk headers)
  const chatLines: string[] = [
    `Hi ${meta.firstName}, here is the scope summary for *${brief.title || 'Project Brief'}*`,
    `Status: *${statusLabel}*`,
  ];

  const chatConfirmed = [
    ...brief.deliverables.map((d) => d.text),
    ...brief.features.map((f) => f.text),
    ...settledFields.filter((f) => f.key !== 'projectSummary').map((f) => `${f.label}: ${f.value}`),
  ];
  if (chatConfirmed.length > 0) {
    chatLines.push('', '*Confirmed Scope:*');
    chatConfirmed.slice(0, 10).forEach((item) => chatLines.push(`• ${item}`));
  }

  if (brief.exclusions.length > 0) {
    chatLines.push('', '*Out of Scope:*');
    chatLines.push(`• ${brief.exclusions.map((e) => e.text).join(', ')}`);
  }

  if (openFields.length > 0) {
    chatLines.push('', `*Still To Confirm (${openFields.length}):*`);
    openFields.forEach((f) => {
      const desc = f.draftByBuilder ? `${stripDraftSuffix(f.value)} (Draft)` : 'To be confirmed';
      chatLines.push(`• ${f.label}: ${desc}`);
    });
  }

  // 3. Compact SMS / Message Profile
  const timelineVal = brief.fields.find((f) => f.key === 'timeline');
  const budgetVal = brief.fields.find((f) => f.key === 'budgetTerms');
  const smsParts: string[] = [
    `${brief.title || 'Scope Summary'} (${statusLabel})`,
    brief.deliverables.length > 0
      ? `Scope: ${brief.deliverables.map((d) => d.text).slice(0, 3).join('; ')}`
      : '',
    brief.features.length > 0
      ? `Features: ${brief.features.map((f) => f.text).slice(0, 3).join('; ')}`
      : '',
    timelineVal && !timelineVal.isTbc ? `Timeline: ${stripDraftSuffix(timelineVal.value)}` : '',
    budgetVal && !budgetVal.isTbc ? `Budget: ${stripDraftSuffix(budgetVal.value)}` : '',
    brief.exclusions.length > 0 ? `Excluded: ${brief.exclusions.map((e) => e.text).join(', ')}` : '',
    openFields.length > 0 ? `To confirm (${openFields.length}): ${openFields.map((f) => f.label).join(', ')}` : 'All key details confirmed.',
  ].filter(Boolean);

  return {
    recipientEmail: meta.email,
    subject: meta.replySubject,
    emailBody: emailLines.join('\n'),
    chatBody: chatLines.join('\n'),
    smsBody: clampSmsText(smsParts.join('\n')),
  };
}

export function buildQuestionsBundle(
  questions: ClientQuestion[],
  briefTitle: string,
  sourceMeta?: { sender?: string; subject?: string }
): ChannelMessageBundle {
  const meta = parseRecipientMeta(
    sourceMeta?.sender,
    sourceMeta?.subject,
    `Quick scope clarifications: ${briefTitle || 'Project Brief'}`
  );
  const active = questions.filter((q) => q.included);
  if (active.length === 0) {
    const empty = 'No open clarification questions right now.';
    return { recipientEmail: meta.email, subject: meta.replySubject, emailBody: empty, chatBody: empty, smsBody: empty };
  }

  const emailLines = [
    `Hi ${meta.firstName},`,
    '',
    'Thanks for sharing your request. Before locking the project timeline and estimate, could you clarify these points?',
    '',
    ...active.map((q, idx) => `${idx + 1}. ${q.topic}: ${q.question}`),
    '',
    'Once confirmed, we can save the agreed plan and get started.',
    '',
    'Best regards,',
  ];

  const chatLines = [
    `Hi ${meta.firstName}, quick questions for *${briefTitle || 'your project'}* before we finalize the plan:`,
    '',
    ...active.map((q, idx) => `${idx + 1}. *${q.topic}:* ${q.question}`),
  ];

  const smsBody = clampSmsText(
    `Hi ${meta.firstName}, ${active.length} quick question(s) on ${briefTitle}: ` +
      active.map((q, idx) => `${idx + 1}) ${q.topic}: ${q.question}`).join(' ')
  );

  return {
    recipientEmail: meta.email,
    subject: meta.replySubject,
    emailBody: emailLines.join('\n'),
    chatBody: chatLines.join('\n'),
    smsBody,
  };
}

export function buildReplyBundle(
  replyText: string,
  briefTitle: string,
  sourceMeta?: { sender?: string; subject?: string }
): ChannelMessageBundle {
  const meta = parseRecipientMeta(
    sourceMeta?.sender,
    sourceMeta?.subject,
    `Scope Check — ${briefTitle || 'Project Update'}`
  );
  const personalized = replyText.replace(/^Hi,/i, `Hi ${meta.firstName},`).trim();
  const chatBody = personalized
    .replace(/^([^\n:]+):/gm, (m) => (m.length <= 48 && !m.startsWith('Hi ') ? `*${m}*` : m));

  return {
    recipientEmail: meta.email,
    subject: meta.replySubject,
    emailBody: personalized,
    chatBody,
    smsBody: clampSmsText(personalized),
  };
}

export function buildShareLinkInviteBundle(
  shareUrl: string,
  briefTitle: string,
  questionCount: number,
  exclusions: string[],
  sourceMeta?: { sender?: string; subject?: string }
): ChannelMessageBundle {
  const meta = parseRecipientMeta(
    sourceMeta?.sender,
    sourceMeta?.subject,
    `Quick 60s sign-off: ${briefTitle || 'Project Plan'}`
  );
  const itemsLabel =
    questionCount === 0
      ? 'review the agreed project plan & sign off'
      : `confirm ${questionCount} quick project choice${questionCount === 1 ? '' : 's'} (under 60 seconds)`;

  const emailLines = [
    `Hi ${meta.firstName},`,
    '',
    `Before we finalize the timeline and estimate for ${briefTitle || 'this project'}, could you open this quick sign-off link to ${itemsLabel}?`,
    '',
    shareUrl,
    ...(exclusions.length > 0
      ? ['', `Also noted as excluded for now: ${exclusions.join(', ')}.`]
      : []),
    '',
    'Once you submit your name, the agreed plan saves automatically.',
    '',
    'Best,',
  ];

  const chatBody = [
    `Hi ${meta.firstName}, could you tap through *${questionCount || 'our'} quick sign-off check${questionCount === 1 ? '' : 's'}* here to confirm the plan for *${briefTitle || 'your project'}*? Takes <60s:`,
    shareUrl,
  ].join('\n');

  const smsBody = clampSmsText(
    `Hi ${meta.firstName}, quick 60s scope check for ${briefTitle || 'your project'}: ${shareUrl}`
  );

  return {
    recipientEmail: meta.email,
    subject: meta.replySubject,
    emailBody: emailLines.join('\n'),
    chatBody,
    smsBody,
  };
}

function fitMessageBodyToComposeUrl(
  fullText: string,
  maxLen: number,
  formatUrlWithBody: (rawBody: string) => string
): string {
  const notice = '\n\n...\n[Trimmed to fit link length — full message copied to clipboard]';
  let lo = 0;
  let hi = fullText.length;
  let bestUrl = '';

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const slice = fullText.slice(0, mid);
    const lastNewline = slice.lastIndexOf('\n');
    const cleanSlice =
      lastNewline > mid * 0.6 ? slice.slice(0, lastNewline).trimEnd() : slice.trimEnd();
    const candidate = `${cleanSlice}${notice}`;
    const candidateUrl = formatUrlWithBody(candidate);

    if (candidateUrl.length <= maxLen) {
      bestUrl = candidateUrl;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (bestUrl && lo > 120) {
    return bestUrl;
  }

  return formatUrlWithBody(
    'Full message copied to clipboard — press Ctrl+V (or Cmd+V) here to paste.'
  );
}

export function buildChannelComposeUrl(
  channel: ExportChannel,
  bundle: ChannelMessageBundle
): { url: string; truncated: boolean; fullText: string } {
  const fullText =
    channel === 'whatsapp'
      ? bundle.chatBody
      : channel === 'sms'
        ? bundle.smsBody
        : bundle.emailBody;

  const to = encodeURIComponent(bundle.recipientEmail);
  const su = encodeURIComponent(bundle.subject);

  const formatUrlWithBody = (rawBody: string): string => {
    const normalized =
      channel === 'outlook_live' || channel === 'outlook_office'
        ? rawBody.replace(/\r?\n/g, '\r\n')
        : rawBody;
    const encodedBody = encodeURIComponent(normalized);

    switch (channel) {
      case 'gmail':
        return `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${su}&body=${encodedBody}`;
      case 'outlook_live':
        return `https://outlook.live.com/mail/0/deeplink/compose?to=${to}&subject=${su}&body=${encodedBody}`;
      case 'outlook_office':
        return `https://outlook.office.com/mail/deeplink/compose?to=${to}&subject=${su}&body=${encodedBody}`;
      case 'whatsapp':
        return `https://wa.me/?text=${encodedBody}`;
      case 'sms':
        return `sms:?&body=${encodedBody}`;
      case 'mailto':
        return `mailto:${to}?subject=${su}&body=${encodedBody}`;
    }
  };

  const maxLen = channel === 'mailto' ? MAX_COMPOSE_URL_LEN : 3800;
  const primaryUrl = formatUrlWithBody(fullText);
  if (primaryUrl.length <= maxLen || channel === 'sms') {
    return { url: primaryUrl, truncated: false, fullText };
  }

  return {
    url: fitMessageBodyToComposeUrl(fullText, maxLen, formatUrlWithBody),
    truncated: true,
    fullText,
  };
}
