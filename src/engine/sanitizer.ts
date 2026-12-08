import type { Citation, PiiRedaction, SourceChannel, SourceEnvelope } from './types';

export interface ThreadStripResult {
  cleanedText: string;
  extractedSender?: string;
  extractedSubject?: string;
  strippedNotes: string[];
}

/**
 * Strips quoted email reply chains, forwarded dividers, and trailing email signatures
 * so an agency footer or old conversation never leaks into client requirements.
 */
export function stripThreadsAndSignatures(raw: string): ThreadStripResult {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const strippedNotes: string[] = [];

  let extractedSender: string | undefined;
  let extractedSubject: string | undefined;

  // Extract optional email headers at the top (e.g., From: / Subject:)
  let bodyStartIdx = 0;
  let headerLines = 0;
  for (let i = 0; i < Math.min(lines.length, 8); i++) {
    const line = lines[i];
    if (/^(From|Sent|To|Cc|Date|Subject):\s+/i.test(line)) {
      headerLines++;
      if (/^From:\s*(.+)/i.test(line)) {
        extractedSender = line.replace(/^From:\s*/i, '').trim();
      }
      if (/^Subject:\s*(.+)/i.test(line)) {
        extractedSubject = line.replace(/^Subject:\s*/i, '').trim();
      }
      bodyStartIdx = i + 1;
    } else if (headerLines > 0 && line.trim() === '') {
      bodyStartIdx = i + 1;
      break;
    } else {
      break;
    }
  }
  if (headerLines > 0) {
    strippedNotes.push(`Parsed ${headerLines} email header line(s) into metadata`);
  }

  const kept: string[] = [];
  let droppedQuotedLines = 0;
  let droppedReplyChain = false;
  let droppedSignature = false;

  for (let i = bodyStartIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Stop at standard reply-chain / forwarded dividers (only after at least 1 line of content)
    if (
      kept.some((l) => l.trim().length > 0) &&
      (/^On\s+.{5,80}\s+wrote:\s*$/i.test(trimmed) ||
        /^-{3,}\s*(?:Original Message|Forwarded message)\s*-{3,}$/i.test(trimmed) ||
        /^From:\s+.+@.+$/i.test(trimmed))
    ) {
      droppedReplyChain = true;
      break;
    }

    // Drop quoted lines starting with '>'
    if (/^>\s?/.test(trimmed)) {
      droppedQuotedLines++;
      continue;
    }

    // Stop at explicit signature delimiter "-- " or "Sent from my iPhone" / legal disclaimer
    if (
      kept.some((l) => l.trim().length > 0) &&
      (trimmed === '--' ||
        /^Sent from my (?:iPhone|iPad|Android|Galaxy|Mail)/i.test(trimmed) ||
        /^CONFIDENTIALITY NOTICE:/i.test(trimmed) ||
        /^This email and any attachments are confidential/i.test(trimmed))
    ) {
      droppedSignature = true;
      break;
    }

    // Stop at common sign-off if followed only by short name/title/company lines (signature block)
    if (
      kept.some((l) => l.trim().length > 0) &&
      /^(Best regards|Kind regards|Warm regards|Regards|Cheers|Sincerely|Thanks & regards|Thanks|Thank you|Best|Warmly),?$/i.test(
        trimmed
      )
    ) {
      const remaining = lines.slice(i + 1).filter((l) => l.trim().length > 0);
      if (remaining.length <= 5 && remaining.every((l) => l.trim().length < 90)) {
        droppedSignature = true;
        break;
      }
    }

    kept.push(line);
  }

  if (droppedQuotedLines > 0) {
    strippedNotes.push(`Removed ${droppedQuotedLines} quoted '>' line(s)`);
  }
  if (droppedReplyChain) {
    strippedNotes.push('Stripped prior email reply chain');
  }
  if (droppedSignature) {
    strippedNotes.push('Stripped email signature / legal disclaimer block');
  }

  const cleanedText = kept.join('\n').trim();
  return {
    cleanedText: cleanedText || normalized.trim(),
    extractedSender,
    extractedSubject,
    strippedNotes,
  };
}

/**
 * Masks sensitive PII (emails, phone numbers, API tokens) before optional Cloud AI calls.
 */
export function redactLocalPii(text: string): {
  redactedText: string;
  redactions: PiiRedaction[];
} {
  const redactions: PiiRedaction[] = [];
  let emailIdx = 1;
  let phoneIdx = 1;
  let secretIdx = 1;

  let out = text.replace(/\b(?:sk-|AIza|ghp_|xoxb-)[A-Za-z0-9_-]{12,}\b/g, (match) => {
    const token = `[SECRET_${secretIdx++}]`;
    redactions.push({ token, type: 'secret', original: match });
    return token;
  });

  out = out.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, (match) => {
    const token = `[EMAIL_${emailIdx++}]`;
    redactions.push({ token, type: 'email', original: match });
    return token;
  });

  out = out.replace(/(?<![A-Za-z0-9])(?:\+?\d{1,3}[\s.-])?(?:\(?\d{3}\)?[\s.-])\d{3}[\s.-]\d{4}(?![A-Za-z0-9])/g, (match) => {
    const token = `[PHONE_${phoneIdx++}]`;
    redactions.push({ token, type: 'phone', original: match });
    return token;
  });

  return { redactedText: out, redactions };
}

export function restorePii(text: string, redactions: PiiRedaction[]): string {
  let out = text;
  for (const r of redactions) {
    out = out.split(r.token).join(r.original);
  }
  return out;
}

/**
 * Maps a candidate quote back onto the raw request text, tolerating curly-quote
 * and whitespace normalization differences while rejecting invented/paraphrased claims.
 */
export function normalizeQuoteMatch(rawText: string, candidateQuote: string): Citation | null {
  const trimmed = candidateQuote.trim();
  if (!trimmed) return null;

  // 1. Exact match
  const exactIdx = rawText.indexOf(trimmed);
  if (exactIdx !== -1) {
    return {
      quote: rawText.slice(exactIdx, exactIdx + trimmed.length),
      start: exactIdx,
      end: exactIdx + trimmed.length,
    };
  }

  // 2. Case-insensitive direct match
  const lowerRaw = rawText.toLowerCase();
  const lowerCand = trimmed.toLowerCase();
  const ciIdx = lowerRaw.indexOf(lowerCand);
  if (ciIdx !== -1) {
    return {
      quote: rawText.slice(ciIdx, ciIdx + trimmed.length),
      start: ciIdx,
      end: ciIdx + trimmed.length,
    };
  }

  // 3. Normalized mapping (smart quotes + collapsed whitespace -> raw indices)
  const normChars: string[] = [];
  const rawIndexMap: number[] = [];
  let prevSpace = false;

  for (let i = 0; i < rawText.length; i++) {
    let ch = rawText[i];
    if (ch === '\u201c' || ch === '\u201d') ch = '"';
    else if (ch === '\u2018' || ch === '\u2019') ch = "'";
    else if (ch === '\u2013' || ch === '\u2014') ch = '-';

    if (/\s/.test(ch)) {
      if (!prevSpace && normChars.length > 0) {
        normChars.push(' ');
        rawIndexMap.push(i);
        prevSpace = true;
      }
      continue;
    }
    prevSpace = false;
    normChars.push(ch.toLowerCase());
    rawIndexMap.push(i);
  }

  const normRaw = normChars.join('');
  const normCand = trimmed
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!normCand) return null;

  const normPos = normRaw.indexOf(normCand);
  if (normPos === -1) return null;

  const rawStart = rawIndexMap[normPos];
  const lastNormIdx = normPos + normCand.length - 1;
  const rawEnd = rawIndexMap[lastNormIdx] + 1;
  return {
    quote: rawText.slice(rawStart, rawEnd),
    start: rawStart,
    end: rawEnd,
  };
}

/**
 * Parses uploaded .eml, .vtt transcript, Slack/Webhook JSON, or plain .txt/.md files into a SourceEnvelope.
 */
export function parseInboundPayload(
  content: string,
  channel: SourceChannel,
  filename?: string
): SourceEnvelope {
  let working = content;
  let sender: string | undefined;
  let subject: string | undefined = filename;

  if (channel === 'slack_webhook' || (filename && filename.toLowerCase().endsWith('.json'))) {
    try {
      const parsed = JSON.parse(content);
      if (typeof parsed.text === 'string') working = parsed.text;
      else if (typeof parsed.message === 'string') working = parsed.message;
      else if (typeof parsed.body === 'string') working = parsed.body;
      if (typeof parsed.user_name === 'string') sender = parsed.user_name;
      else if (typeof parsed.sender === 'string') sender = parsed.sender;
      if (typeof parsed.channel_name === 'string') subject = `#${parsed.channel_name}`;
    } catch {
      // treat raw text as plain text if JSON parse fails
    }
  } else if (channel === 'transcript' && /^WEBVTT/i.test(content.trim())) {
    // Strip WebVTT cue headers and timestamps cleanly
    const vttLines = content
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter(
        (l) =>
          !/^WEBVTT/i.test(l.trim()) &&
          !/^\d+$/.test(l.trim()) &&
          !/^\d{2}:\d{2}(?::\d{2})?\.\d{3}\s+-->/.test(l.trim())
      )
      .map((l) => l.replace(/<\/?v[^>]*>/gi, '').trim())
      .filter(Boolean);
    working = vttLines.join('\n');
  }

  const stripped = stripThreadsAndSignatures(working);
  const { redactions } = redactLocalPii(stripped.cleanedText);

  return {
    id: `src-${Date.now()}`,
    channel,
    sender: stripped.extractedSender ?? sender,
    subject: stripped.extractedSubject ?? subject,
    timestamp: new Date().toISOString(),
    rawText: content,
    cleanedText: stripped.cleanedText,
    strippedNotes: stripped.strippedNotes,
    piiRedactions: redactions,
  };
}
