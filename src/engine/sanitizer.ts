import {
  extractDocxText,
  extractPdfText,
  isReadableTextRatio,
  stripHtmlToText,
  stripRtfToText,
  stripSrtTimestamps,
} from './documentExtract';
import type { Citation, PiiRedaction, SourceChannel, SourceEnvelope } from './types';

export interface ThreadStripResult {
  cleanedText: string;
  extractedSender?: string;
  extractedSubject?: string;
  strippedNotes: string[];
}

const MAIL_HEADER_RE =
  /^(From|Sent|To|Cc|Bcc|Reply-To|Date|Subject|Delivered-To|Return-Path|Received|Received-SPF|Authentication-Results|ARC-[A-Za-z-]+|DKIM-Signature|MIME-Version|Content-Type|Content-Transfer-Encoding|Content-Disposition|Message-ID|Thread-Topic|Thread-Index|X-[A-Za-z0-9-]+):\s*/i;
const FORWARDED_WRAPPER_RE = /^-{3,}\s*(?:Forwarded message|Original Message)\s*-{3,}$/i;

function decodeQuotedPrintable(input: string): string {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = unfolded.charCodeAt(i);
      if (code < 128) {
        bytes.push(code);
      } else {
        const utf8 = new TextEncoder().encode(unfolded[i]);
        utf8.forEach((b) => bytes.push(b));
      }
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
  } catch {
    return unfolded;
  }
}

function decodeBase64Utf8(input: string): string {
  try {
    const cleaned = input.replace(/\s+/g, '');
    const binary = atob(cleaned);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return input;
  }
}

function stripBasicHtml(html: string): string {
  return stripHtmlToText(html);
}

function splitTopHeadersAndBody(normalized: string): {
  headerLines: string[];
  body: string;
  sawForwardWrapper: boolean;
} {
  const lines = normalized.split('\n');
  let startIdx = 0;
  let sawForwardWrapper = false;

  if (lines.length > 1 && FORWARDED_WRAPPER_RE.test(lines[0].trim())) {
    sawForwardWrapper = true;
    startIdx = 1;
  }

  const headerLines: string[] = [];
  let bodyStartIdx = startIdx;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (MAIL_HEADER_RE.test(line)) {
      headerLines.push(line);
      bodyStartIdx = i + 1;
    } else if (headerLines.length > 0 && /^[ \t]+\S/.test(line)) {
      // Unfold RFC 2822 multiline header continuations (e.g. Received, DKIM, Content-Type boundary)
      headerLines[headerLines.length - 1] += ` ${line.trim()}`;
      bodyStartIdx = i + 1;
    } else if (headerLines.length > 0 && line.trim() === '') {
      bodyStartIdx = i + 1;
      break;
    } else {
      break;
    }
  }

  if (headerLines.length === 0) {
    return { headerLines: [], body: normalized, sawForwardWrapper: false };
  }

  return {
    headerLines,
    body: lines.slice(bodyStartIdx).join('\n'),
    sawForwardWrapper,
  };
}

function extractMimeBody(normalized: string): {
  sender?: string;
  subject?: string;
  headerCount: number;
  bodyText: string;
} {
  const { headerLines, body } = splitTopHeadersAndBody(normalized);
  if (headerLines.length === 0) {
    return { headerCount: 0, bodyText: normalized };
  }

  let sender: string | undefined;
  let subject: string | undefined;
  let contentType = '';
  let encoding = '';

  for (const h of headerLines) {
    if (/^From:\s*/i.test(h) && !sender) sender = h.replace(/^From:\s*/i, '').trim();
    else if (/^Subject:\s*/i.test(h) && !subject) subject = h.replace(/^Subject:\s*/i, '').trim();
    else if (/^Content-Type:\s*/i.test(h)) contentType = h.replace(/^Content-Type:\s*/i, '');
    else if (/^Content-Transfer-Encoding:\s*/i.test(h)) {
      encoding = h.replace(/^Content-Transfer-Encoding:\s*/i, '').trim().toLowerCase();
    }
  }

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  if (/multipart\//i.test(contentType) && boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rawParts = body.split(new RegExp(`--${escaped}(?:--)?\\s*\n?`));
    let plainText: string | null = null;
    let htmlFallback: string | null = null;

    for (const part of rawParts) {
      if (!part.trim()) continue;
      const parsedPart = extractMimeBody(part.trimStart());
      const partTypeHeader = splitTopHeadersAndBody(part.trimStart()).headerLines.find((l) =>
        /^Content-Type:\s*/i.test(l)
      ) ?? '';
      if (/text\/html/i.test(partTypeHeader)) {
        if (!htmlFallback) htmlFallback = stripBasicHtml(parsedPart.bodyText);
      } else if (parsedPart.bodyText.trim()) {
        plainText = parsedPart.bodyText;
        break;
      }
    }

    return {
      sender,
      subject,
      headerCount: headerLines.length,
      bodyText: plainText ?? htmlFallback ?? body,
    };
  }

  let decoded = body;
  if (encoding.includes('quoted-printable')) {
    decoded = decodeQuotedPrintable(decoded);
  } else if (encoding.includes('base64')) {
    decoded = decodeBase64Utf8(decoded);
  }
  if (/text\/html/i.test(contentType)) {
    decoded = stripBasicHtml(decoded);
  }

  return { sender, subject, headerCount: headerLines.length, bodyText: decoded };
}

/**
 * Strips quoted email reply chains, forwarded dividers, and trailing email signatures
 * so an agency footer or old conversation never leaks into client requirements.
 */
export function stripThreadsAndSignatures(raw: string): ThreadStripResult {
  const normalized = raw.replace(/\r\n/g, '\n');
  const strippedNotes: string[] = [];

  let extractedSender: string | undefined;
  let extractedSubject: string | undefined;

  const { headerLines, body, sawForwardWrapper } = splitTopHeadersAndBody(normalized);
  for (const line of headerLines) {
    if (/^From:\s*(.+)/i.test(line) && !extractedSender) {
      extractedSender = line.replace(/^From:\s*/i, '').trim();
    } else if (/^Subject:\s*(.+)/i.test(line) && !extractedSubject) {
      extractedSubject = line.replace(/^Subject:\s*/i, '').trim();
    }
  }
  if (headerLines.length > 0) {
    strippedNotes.push(
      sawForwardWrapper
        ? `Unwrapped forwarded header + ${headerLines.length} header line(s)`
        : `Parsed ${headerLines.length} email header line(s) into metadata`
    );
  }

  const lines = body.split('\n');
  const kept: string[] = [];
  let droppedQuotedLines = 0;
  let droppedReplyChain = false;
  let droppedSignature = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Stop at standard reply-chain / forwarded dividers (only after at least 1 line of content)
    if (
      kept.some((l) => l.trim().length > 0) &&
      (/^On\s+.{5,80}\s+wrote:\s*$/i.test(trimmed) ||
        FORWARDED_WRAPPER_RE.test(trimmed) ||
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

  let out = text.replace(
    /\b(?:sk-|AIza|ghp_|xoxb-|gsk_)[A-Za-z0-9_-]{12,}\b|\bAQ\.[A-Za-z0-9_-]{20,}\b/g,
    (match) => {
      const token = `[SECRET_${secretIdx++}]`;
      redactions.push({ token, type: 'secret', original: match });
      return token;
    }
  );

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

const UNSUPPORTED_BINARY_EXT_RE = /\.(xlsx?|pptx?|png|jpe?g|gif|webp|zip|rar|7z|exe|dmg)$/i;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export function detectChannelFromFilename(filename: string): SourceChannel {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json')) return 'slack_webhook';
  if (lower.endsWith('.eml')) return 'email_eml';
  if (lower.endsWith('.vtt') || lower.endsWith('.srt')) return 'transcript';
  return 'manual';
}

export async function readTextUpload(
  file: File
): Promise<{ ok: true; text: string; channel: SourceChannel } | { ok: false; error: string }> {
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `"${file.name}" exceeds the 15 MB browser limit. Paste its key requirements directly instead.`,
    };
  }

  if (UNSUPPORTED_BINARY_EXT_RE.test(file.name)) {
    return {
      ok: false,
      error: `"${file.name}" is an image, archive, or spreadsheet. Upload .pdf, .docx, .eml, .txt, .md, .vtt, .srt, .html, or .json.`,
    };
  }

  const lower = file.name.toLowerCase();

  try {
    if (lower.endsWith('.docx')) {
      const buf = await file.arrayBuffer();
      const extracted = await extractDocxText(buf);
      if (!extracted.trim()) {
        return {
          ok: false,
          error: `No readable text found inside "${file.name}". Please copy-paste its text directly.`,
        };
      }
      return { ok: true, text: extracted, channel: 'manual' };
    }

    if (lower.endsWith('.pdf')) {
      const buf = await file.arrayBuffer();
      const { text: pdfText, encrypted } = await extractPdfText(buf);
      if (!pdfText.trim()) {
        return {
          ok: false,
          error: encrypted
            ? `"${file.name}" is password-protected / encrypted. Copy-paste its text instead.`
            : `No selectable text found in "${file.name}" (it may be scanned images or a compressed vector PDF). Copy-paste its text or upload .docx / .txt.`,
        };
      }
      return { ok: true, text: pdfText, channel: 'manual' };
    }

    const buf = await file.arrayBuffer();
    const headBytes = new Uint8Array(buf.slice(0, 8));
    // Binary OLE .doc compound file magic bytes (D0 CF 11 E0) vs Word-HTML .doc
    const isBinaryOle =
      headBytes.length >= 4 &&
      headBytes[0] === 0xd0 &&
      headBytes[1] === 0xcf &&
      headBytes[2] === 0x11 &&
      headBytes[3] === 0xe0;
    if (isBinaryOle) {
      return {
        ok: false,
        error: `"${file.name}" uses the legacy binary Word 97–2003 (.doc) format. Save it as .docx / .txt or copy-paste its text.`,
      };
    }

    let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    if (!text.trim()) {
      return { ok: false, error: `"${file.name}" is empty — nothing to import.` };
    }

    if (text.includes('\u0000') || text.startsWith('%PDF-')) {
      const { text: fallbackPdf } = await extractPdfText(buf);
      if (fallbackPdf.trim()) {
        return { ok: true, text: fallbackPdf, channel: 'manual' };
      }
      return { ok: false, error: `"${file.name}" contains unreadable binary bytes. Paste plain text instead.` };
    }

    if (!isReadableTextRatio(text)) {
      return { ok: false, error: `"${file.name}" contains unreadable binary bytes. Paste plain text instead.` };
    }

    if (lower.endsWith('.html') || lower.endsWith('.htm') || (lower.endsWith('.doc') && /<\s*(?:!doctype|html|body)\b/i.test(text))) {
      text = stripHtmlToText(text);
    } else if (lower.endsWith('.rtf') && text.trimStart().startsWith('{\\rtf')) {
      text = stripRtfToText(text);
    } else if (lower.endsWith('.srt')) {
      text = stripSrtTimestamps(text);
    }

    if (!text.trim()) {
      return { ok: false, error: `"${file.name}" contains no readable text after formatting cleanup.` };
    }

    return { ok: true, text, channel: detectChannelFromFilename(file.name) };
  } catch {
    return { ok: false, error: `Could not read "${file.name}". Please paste its contents directly.` };
  }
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

  let mimeHeaderNotes: string[] = [];
  if (
    channel === 'email_eml' ||
    (filename && filename.toLowerCase().endsWith('.eml')) ||
    /^(?:Delivered-To|Return-Path|Received|MIME-Version|Content-Type):\s+/im.test(
      working.split('\n').slice(0, 6).join('\n')
    )
  ) {
    const normalized = working.replace(/\r\n/g, '\n');
    const mime = extractMimeBody(normalized);
    if (mime.headerCount > 0) {
      sender = mime.sender ?? sender;
      subject = mime.subject ?? subject;
      working = mime.bodyText;
      mimeHeaderNotes = [`Parsed ${mime.headerCount} email header line(s) into metadata`];
    }
  }

  const stripped = stripThreadsAndSignatures(working);
  const { redactions } = redactLocalPii(stripped.cleanedText);
  const combinedNotes = Array.from(new Set([...mimeHeaderNotes, ...stripped.strippedNotes]));

  return {
    id: `src-${Date.now()}`,
    channel,
    sender: stripped.extractedSender ?? sender,
    subject: stripped.extractedSubject ?? subject,
    timestamp: new Date().toISOString(),
    rawText: content,
    cleanedText: stripped.cleanedText,
    strippedNotes: combinedNotes,
    piiRedactions: redactions,
  };
}
