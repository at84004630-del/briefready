import type {
  AnalysisResult,
  BaselineSnapshot,
  BriefItem,
  ChecklistItem,
  ClientQuestion,
  DraftBrief,
} from './types';

function capitalizeLine(s: string): string {
  const t = s.trim();
  if (!t) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function formatCleanBullets(items: BriefItem[], emptyText = '- To be confirmed'): string {
  if (items.length === 0) return emptyText;
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const item of items) {
    const clean = capitalizeLine(item.text);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    lines.push(`- ${clean}`);
  }
  return lines.length > 0 ? lines.join('\n') : emptyText;
}

export function exportBriefMarkdown(
  brief: DraftBrief,
  rawRequest: string,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = []
): string {
  const openFieldsCount = brief.fields.filter((f) => f.isTbc || f.draftByBuilder).length;
  const overviewField = brief.fields.find((f) => f.key === 'projectSummary');
  const detailFields = brief.fields.filter((f) => f.key !== 'projectSummary');

  const statusLine = baseline
    ? `Agreed Scope (${baseline.lockedAt})${baseline.respondentName ? ` · Signed off by ${baseline.respondentName}` : ''}`
    : openFieldsCount === 0
      ? 'Scope Ready (Pending final sign-off)'
      : `Draft Scope (${openFieldsCount} item${openFieldsCount === 1 ? '' : 's'} still To be confirmed)`;

  const lines: string[] = [
    `# ${brief.title}`,
    '',
    `**Status:** ${statusLine}`,
    '',
  ];

  if (overviewField && overviewField.value) {
    lines.push('## Overview');
    lines.push(overviewField.value);
    lines.push('');
  }

  lines.push('## Scope & Deliverables');
  if (brief.deliverables.length > 0 || brief.features.length > 0) {
    if (brief.deliverables.length > 0) {
      lines.push('**Deliverables:**');
      lines.push(formatCleanBullets(brief.deliverables));
      lines.push('');
    }
    if (brief.features.length > 0) {
      lines.push('**Interactive Features:**');
      lines.push(formatCleanBullets(brief.features));
      lines.push('');
    }
  } else {
    lines.push('- To be confirmed');
    lines.push('');
  }

  lines.push('## Timeline, Budget, Tech & Responsibilities');
  for (const field of detailFields) {
    if (field.isTbc) {
      lines.push(`- **${field.label}:** To be confirmed`);
    } else if (field.signedOffBy) {
      lines.push(`- **${field.label}:** ${field.value} *(Signed off by ${field.signedOffBy})*`);
    } else if (field.draftByBuilder) {
      lines.push(`- **${field.label}:** ${stripDraftSuffix(field.value)} *(Builder draft — needs confirmation)*`);
    } else {
      lines.push(`- **${field.label}:** ${field.value}`);
    }
  }

  const nonBudgetConstraints = brief.constraints.filter(
    (c) =>
      !/^[$£€₹]|^(?:under|up to|max|around)\s+[$£€₹\d]/i.test(c.text.trim()) &&
      !/\b(logo|brand\s+(?:colors|guidelines|kit|book))\b/i.test(c.text)
  );
  for (const c of nonBudgetConstraints) {
    lines.push(`- **Standard / Constraint:** ${capitalizeLine(c.text)}`);
  }
  for (const r of brief.responsibilities) {
    lines.push(`- **Responsibility:** ${capitalizeLine(r.text)}`);
  }
  lines.push('');

  if (brief.exclusions.length > 0) {
    lines.push('## Explicitly Out of Scope');
    lines.push(formatCleanBullets(brief.exclusions, '- None specified'));
    lines.push('');
  }

  const activeQuestions = openQuestions.filter((q) => q.included);
  if (activeQuestions.length > 0) {
    lines.push('## Open Questions Still Needing Confirmation');
    activeQuestions.forEach((q, idx) => {
      lines.push(`${idx + 1}. **${q.topic}:** ${q.question}`);
    });
    lines.push('');
  }

  if (rawRequest.trim()) {
    lines.push('---');
    lines.push('');
    lines.push('## Appendix: Original Client Request');
    lines.push('');
    lines.push('> ' + rawRequest.trim().split(/\r?\n/).join('\n> '));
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
  const meta = parseRecipientMeta(
    sourceMeta?.sender,
    sourceMeta?.subject,
    `Scope Summary — ${brief.title || 'Project Brief'}`
  );

  const openFields = brief.fields.filter((f) => f.isTbc || f.draftByBuilder);
  const settledFields = brief.fields.filter((f) => !f.isTbc && !f.draftByBuilder);

  const statusLabel = baseline
    ? openFields.length === 0
      ? `Locked Baseline v1${baseline.respondentName ? ` (Signed off by ${baseline.respondentName})` : ''}`
      : `Baseline v1 Snapshot (${openFields.length} open item${openFields.length === 1 ? '' : 's'} TBC)`
    : openFields.length === 0
      ? 'Ready Scope Summary (pending final lock)'
      : `Draft Scope Summary (${openFields.length} item${openFields.length === 1 ? '' : 's'} TBC)`;

  // 1. Plain-Text Email Profile
  const emailLines: string[] = [
    `Hi ${meta.firstName},`,
    '',
    `Here is the finalized scope summary for ${brief.title || 'our project'} (${statusLabel}):`,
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
    openFields.length > 0 ? `Open TBC (${openFields.length}): ${openFields.map((f) => f.label).join(', ')}` : 'All scope checks confirmed.',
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
    'Thanks for sharing your request. Before locking the v1 timeline and estimate, could you clarify these points?',
    '',
    ...active.map((q, idx) => `${idx + 1}. ${q.topic}: ${q.question}`),
    '',
    'Once confirmed, we can lock the final brief and get started.',
    '',
    'Best regards,',
  ];

  const chatLines = [
    `Hi ${meta.firstName}, quick questions for *${briefTitle || 'your project'}* before we finalize v1:`,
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

  const fallbackBody =
    'Full message copied to clipboard — press Ctrl+V (or Cmd+V) here to paste.';
  return {
    url: formatUrlWithBody(fallbackBody),
    truncated: true,
    fullText,
  };
}
