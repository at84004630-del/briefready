/**
 * Pure client-side extractors for common document uploads (.docx, .pdf, .html, .rtf, .srt)
 * using built-in Web Streams DecompressionStream without external dependencies or backend calls.
 */

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<(?:style|script)[^>]*>[\s\S]*?<\/(?:style|script)>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function stripSrtTimestamps(srt: string): string {
  return srt
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(
      (line) =>
        !/^\d+$/.test(line.trim()) &&
        !/^\d{2}:\d{2}:\d{2}[,.]\d{3}\s+-->/.test(line.trim())
    )
    .map((line) => line.replace(/<[^>]+>/g, '').trim())
    .filter(Boolean)
    .join('\n');
}

export function stripRtfToText(rtf: string): string {
  const withoutGroups = rtf
    .replace(/\{\\\*(?:[^{}]|\{[^{}]*\})*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)(?:[^{}]|\{[^{}]*\})*\}/gi, ' ');

  return withoutGroups
    .replace(/\\par\b\s?|\\line\b\s?/gi, '\n')
    .replace(/\\tab\b\s?/gi, ' ')
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/gi, (_, num: string) => {
      const code = parseInt(num, 10);
      return code >= 0 ? String.fromCharCode(code) : String.fromCharCode(65536 + code);
    })
    .replace(/\\[a-z]+-?\d*\s?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function decompressBytes(
  data: Uint8Array,
  format: 'deflate-raw' | 'deflate'
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream unavailable');
  }
  const stream = new DecompressionStream(format);
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  void writer.write(copy).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function findEocdOffset(bytes: Uint8Array): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function decodeXmlEntities(xmlText: string): string {
  return xmlText
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const eocdOffset = findEocdOffset(bytes);
  if (eocdOffset === -1) {
    throw new Error('Invalid .docx archive');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let pos = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.length; idx++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const lfhOffset = view.getUint32(pos + 42, true);
    const entryName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

    if (entryName === 'word/document.xml' && lfhOffset + 30 <= bytes.length) {
      const lfhNameLen = view.getUint16(lfhOffset + 26, true);
      const lfhExtraLen = view.getUint16(lfhOffset + 28, true);
      const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compressedSize);
      const xmlBytes = method === 8 ? await decompressBytes(slice, 'deflate-raw') : slice;
      const xml = decoder.decode(xmlBytes);

      const withBreaks = xml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<w:br[^>]*\/>/g, '\n')
        .replace(/<w:tab[^>]*\/>/g, ' ')
        .replace(/<\/w:tr>/g, '\n')
        .replace(/<w:tc>/g, ' ')
        .replace(/<[^>]+>/g, '');

      return decodeXmlEntities(withBreaks)
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return '';
}

function decodePdfStringToken(rawChars: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < rawChars.length; i++) {
    const ch = rawChars[i];
    if (ch !== '\\') {
      bytes.push(ch.charCodeAt(0) & 0xff);
      continue;
    }
    i++;
    if (i >= rawChars.length) break;
    const esc = rawChars[i];
    if (esc === 'n') bytes.push(10);
    else if (esc === 'r') bytes.push(13);
    else if (esc === 't') bytes.push(9);
    else if (esc === 'b') bytes.push(8);
    else if (esc === 'f') bytes.push(12);
    else if (esc === '(' || esc === ')' || esc === '\\') bytes.push(esc.charCodeAt(0));
    else if (esc === '\r' || esc === '\n') {
      if (esc === '\r' && rawChars[i + 1] === '\n') i++;
    } else if (/[0-7]/.test(esc)) {
      const oct = rawChars.slice(i, i + 3).match(/^[0-7]{1,3}/)?.[0] ?? esc;
      bytes.push(parseInt(oct, 8) & 0xff);
      i += oct.length - 1;
    } else {
      bytes.push(esc.charCodeAt(0) & 0xff);
    }
  }

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let u16 = '';
    for (let j = 2; j + 1 < bytes.length; j += 2) {
      u16 += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
    }
    return u16;
  }
  return new TextDecoder('latin1').decode(new Uint8Array(bytes));
}

function decodePdfHexToken(hexStr: string): string {
  const clean = hexStr.replace(/\s+/g, '');
  if (!clean) return '';
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    const pair = clean.slice(i, i + 2).padEnd(2, '0');
    const v = parseInt(pair, 16);
    if (!Number.isNaN(v)) bytes.push(v);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let u16 = '';
    for (let j = 2; j + 1 < bytes.length; j += 2) {
      u16 += String.fromCharCode((bytes[j] << 8) | bytes[j + 1]);
    }
    return u16;
  }
  return new TextDecoder('latin1').decode(new Uint8Array(bytes));
}

function extractTextOperatorsFromPdfContent(content: string): string {
  const out: string[] = [];
  let inTextObj = false;
  let i = 0;

  while (i < content.length) {
    // Check BT / ET / T* / Td / TD markers outside strings
    const ch = content[i];
    if (ch === '(' && inTextObj) {
      let depth = 1;
      let buf = '';
      i++;
      while (i < content.length && depth > 0) {
        const c = content[i];
        if (c === '\\') {
          buf += c + (content[i + 1] ?? '');
          i += 2;
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        buf += c;
        i++;
      }
      const after = content.slice(i, i + 14);
      if (/^\s*(?:Tj|['"])\b/.test(after) || content.slice(Math.max(0, i - 1), i + 200).includes('TJ')) {
        out.push(decodePdfStringToken(buf));
      }
      continue;
    }

    if (ch === '[' && inTextObj) {
      let arrParts = '';
      i++;
      while (i < content.length && content[i] !== ']') {
        if (content[i] === '(') {
          let depth = 1;
          let buf = '';
          i++;
          while (i < content.length && depth > 0) {
            const c = content[i];
            if (c === '\\') {
              buf += c + (content[i + 1] ?? '');
              i += 2;
              continue;
            }
            if (c === '(') depth++;
            else if (c === ')') {
              depth--;
              if (depth === 0) {
                i++;
                break;
              }
            }
            buf += c;
            i++;
          }
          arrParts += decodePdfStringToken(buf);
          continue;
        }
        if (content[i] === '<') {
          const endHex = content.indexOf('>', i + 1);
          if (endHex !== -1) {
            arrParts += decodePdfHexToken(content.slice(i + 1, endHex));
            i = endHex + 1;
            continue;
          }
        }
        const numMatch = content.slice(i).match(/^-?\d+(?:\.\d+)?/);
        if (numMatch) {
          if (parseFloat(numMatch[0]) <= -120) {
            arrParts += ' ';
          }
          i += numMatch[0].length;
          continue;
        }
        i++;
      }
      if (content[i] === ']') i++;
      if (/^\s*TJ\b/.test(content.slice(i, i + 8)) && arrParts) {
        out.push(arrParts);
      }
      continue;
    }

    if (ch === '<' && content[i + 1] !== '<' && inTextObj) {
      const endHex = content.indexOf('>', i + 1);
      if (endHex !== -1) {
        const hexBody = content.slice(i + 1, endHex);
        i = endHex + 1;
        if (/^\s*(?:Tj|['"])\b/.test(content.slice(i, i + 10))) {
          out.push(decodePdfHexToken(hexBody));
        }
        continue;
      }
    }

    if (
      content.startsWith('BT', i) &&
      /[\s/\[(<]/.test(content[i + 2] ?? ' ') &&
      (i === 0 || /[\s\]>)']/.test(content[i - 1]))
    ) {
      inTextObj = true;
      i += 2;
      continue;
    }
    if (
      content.startsWith('ET', i) &&
      /[\s/]/.test(content[i + 2] ?? ' ') &&
      (i === 0 || /[\s\]>)']/.test(content[i - 1]))
    ) {
      inTextObj = false;
      out.push('\n');
      i += 2;
      continue;
    }
    if (inTextObj && content.startsWith('T*', i) && /[\s(\[<]/.test(content[i + 2] ?? ' ')) {
      out.push('\n');
      i += 2;
      continue;
    }
    if (inTextObj && (content.startsWith('Td', i) || content.startsWith('TD', i)) && /[\s(\[<]/.test(content[i + 2] ?? ' ')) {
      const prevNums = content.slice(Math.max(0, i - 24), i).trim().split(/\s+/);
      const ty = parseFloat(prevNums[prevNums.length - 1] ?? '0');
      if (!Number.isNaN(ty) && Math.abs(ty) >= 4) {
        out.push('\n');
      } else if (out.length > 0 && !out[out.length - 1].endsWith(' ') && !out[out.length - 1].endsWith('\n')) {
        out.push(' ');
      }
      i += 2;
      continue;
    }

    i++;
  }

  return out
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function isReadableTextRatio(text: string): boolean {
  const sample = text.slice(0, 500).trim();
  if (!sample) return false;
  let printable = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if ((code >= 32 && code <= 126) || code === 9 || code === 10 || code === 13 || code >= 160) {
      if (code !== 65533) printable++;
    }
  }
  return printable / sample.length >= 0.8;
}

export async function extractPdfText(buffer: ArrayBuffer): Promise<{ text: string; encrypted: boolean }> {
  const bytes = new Uint8Array(buffer);
  const rawLatin = new TextDecoder('latin1').decode(bytes);
  const encrypted = /\/Encrypt\b/.test(rawLatin) && /\/Root\b/.test(rawLatin);

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < rawLatin.length) {
    const streamIdx = rawLatin.indexOf('stream', cursor);
    if (streamIdx === -1) break;

    const prevChar = streamIdx > 0 ? rawLatin[streamIdx - 1] : '\n';
    const nextChar = rawLatin[streamIdx + 6] ?? '';
    if (!/[\s>]/.test(prevChar) || (nextChar !== '\n' && nextChar !== '\r')) {
      cursor = streamIdx + 6;
      continue;
    }

    const dataStart = streamIdx + 6 + (rawLatin.slice(streamIdx + 6, streamIdx + 8) === '\r\n' ? 2 : 1);
    const endIdx = rawLatin.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    let dataEnd = endIdx;
    if (dataEnd > dataStart && rawLatin[dataEnd - 1] === '\n') dataEnd--;
    if (dataEnd > dataStart && rawLatin[dataEnd - 1] === '\r') dataEnd--;

    const dictSlice = rawLatin.slice(Math.max(0, streamIdx - 400), streamIdx);
    const skipStream =
      /\/Subtype\s*\/(?:Image|Type1C|CIDFontType0C|OpenType|XML)\b|\/Type\s*\/XRef\b|\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b/.test(
        dictSlice
      );

    if (!skipStream && dataEnd > dataStart) {
      let decodedStream: string | null = null;
      const isFlate = /\/FlateDecode\b|\/Fl\b/.test(dictSlice);

      if (isFlate) {
        const rawSlice = bytes.subarray(dataStart, dataEnd);
        try {
          const inflated = await decompressBytes(rawSlice, 'deflate');
          decodedStream = new TextDecoder('latin1').decode(inflated);
        } catch {
          try {
            const inflatedRaw = await decompressBytes(rawSlice, 'deflate-raw');
            decodedStream = new TextDecoder('latin1').decode(inflatedRaw);
          } catch {
            decodedStream = null;
          }
        }
      } else {
        decodedStream = rawLatin.slice(dataStart, dataEnd);
      }

      if (decodedStream && decodedStream.includes('BT')) {
        const extracted = extractTextOperatorsFromPdfContent(decodedStream);
        if (extracted && isReadableTextRatio(extracted)) {
          chunks.push(extracted);
        }
      }
    }

    cursor = endIdx + 9;
  }

  return {
    text: chunks.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    encrypted,
  };
}
