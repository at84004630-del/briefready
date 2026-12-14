import { describe, expect, it } from 'vitest';

async function compressWebBytes(
  data: Uint8Array,
  format: 'deflate' | 'deflate-raw'
): Promise<Uint8Array> {
  const cs = new CompressionStream(format);
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  void writer.write(copy).then(() => writer.close());
  const reader = cs.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      parts.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}
import {
  normalizeQuoteMatch,
  parseInboundPayload,
  readTextUpload,
  redactLocalPii,
  restorePii,
  stripThreadsAndSignatures,
} from '../src/engine/sanitizer';

describe('Sanitizer & Anti-Hallucination Quote Utilities', () => {
  it('strips prior quoted email replies and signatures so agency footers cannot pollute scope', () => {
    const email = `From: Client <client@bakery.com>
Subject: Bakery website

Need a 4-page website for our bakery with contact form.

Best regards,
Priya

On Mon, Nov 30, Agency wrote:
> We specialize in WordPress and multi-currency ERP integration!`;

    const res = stripThreadsAndSignatures(email);
    expect(res.extractedSender).toBe('Client <client@bakery.com>');
    expect(res.extractedSubject).toBe('Bakery website');
    expect(res.cleanedText).toBe('Need a 4-page website for our bakery with contact form.');
    expect(res.cleanedText).not.toContain('WordPress');
    expect(res.cleanedText).not.toContain('ERP');

    const thanksEmail = `From: Priya Nair <priya@vervehealth.io>
Subject: Redesign

Need a 6-page customer portal by May 22, 2026.

Thanks,
Priya Nair
VerveHealth | +91-9876543210`;
    const resThanks = stripThreadsAndSignatures(thanksEmail);
    expect(resThanks.cleanedText).toBe('Need a 6-page customer portal by May 22, 2026.');
  });

  it('redacts emails, phones, and API secrets locally and restores them losslessly', () => {
    const text =
      'Contact founder@acme.io or +1-415-555-0199; keys AIzaSyD1234567890123456 gsk_mock1234567890abcdef AQ.Ab8RMock1234567890abcdefghij';
    const { redactedText, redactions } = redactLocalPii(text);

    expect(redactedText).toContain('[EMAIL_1]');
    expect(redactedText).toContain('[PHONE_1]');
    expect(redactedText).toContain('[SECRET_1]');
    expect(redactedText).toContain('[SECRET_2]');
    expect(redactedText).toContain('[SECRET_3]');
    expect(redactedText).not.toContain('founder@acme.io');
    expect(redactedText).not.toContain('gsk_mock1234567890abcdef');
    expect(redactedText).not.toContain('AQ.Ab8RMock1234567890abcdefghij');
    expect(restorePii(redactedText, redactions)).toBe(text);
  });

  it('maps smart quotes and normalized whitespace back to exact raw indices and rejects fabricated text', () => {
    const raw = 'We want a \u201cmodern\u201d\n  5-page   website quickly.';
    const match1 = normalizeQuoteMatch(raw, '"modern" 5-page website');
    expect(match1).not.toBeNull();
    expect(raw.slice(match1!.start, match1!.end)).toBe('\u201cmodern\u201d\n  5-page   website');

    const fabricated = normalizeQuoteMatch(raw, 'React and Supabase backend');
    expect(fabricated).toBeNull();
  });

  it('parses Slack JSON webhooks and WebVTT call transcripts cleanly', () => {
    const slackJson = JSON.stringify({
      user_name: 'maya',
      channel_name: 'client-intake',
      text: 'Build a landing page with Calendly booking by May 10',
    });
    const envSlack = parseInboundPayload(slackJson, 'slack_webhook');
    expect(envSlack.sender).toBe('maya');
    expect(envSlack.subject).toBe('#client-intake');
    expect(envSlack.cleanedText).toContain('Calendly booking');

    const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:04.500
<v Client>We need a 3-page site with contact form.</v>`;
    const envVtt = parseInboundPayload(vtt, 'transcript', 'call.vtt');
    expect(envVtt.cleanedText).toBe('We need a 3-page site with contact form.');
  });

  it('preserves body of full RFC2822 .eml with Delivered-To, folded Received, DKIM, and Subject/From headers', () => {
    const gmailEml = `Delivered-To: team@agency.com
Received: by 2002:a05:6000:1234 with SMTP id abc123;
        Fri, 11 Dec 2026 10:00:00 -0800 (PST)
DKIM-Signature: v=1; a=rsa-sha256; d=gmail.com; s=20230601; b=abcdef
MIME-Version: 1.0
Date: Fri, 11 Dec 2026 10:00:00 -0800
Message-ID: <xyz@mail.gmail.com>
Subject: Clinic Redesign Request
From: Priya Nair <priya@clinic.org>
Content-Type: text/plain; charset="UTF-8"

Hi team, we need a 4-page clinic site by June 1, 2026 under $5,000.

Best regards,
Priya Nair`;

    const env = parseInboundPayload(gmailEml, 'email_eml', 'gmail.eml');
    expect(env.sender).toBe('Priya Nair <priya@clinic.org>');
    expect(env.subject).toBe('Clinic Redesign Request');
    expect(env.cleanedText).toBe('Hi team, we need a 4-page clinic site by June 1, 2026 under $5,000.');
  });

  it('decodes multipart/alternative quoted-printable .eml bodies and handles forwarded wrappers', () => {
    const multipartEml = `From: Leo <leo@studio.io>
Subject: Landing page scope
MIME-Version: 1.0
Content-Type: multipart/alternative; boundary="b123"

--b123
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: quoted-printable

Need=20a 2-page landing=
 page under $2,500 by May 15.

Thanks,
Leo
--b123
Content-Type: text/html; charset="UTF-8"

<p>Need a 2-page landing page under $2,500 by May 15.</p>
--b123--`;

    const mimeEnv = parseInboundPayload(multipartEml, 'email_eml', 'multipart.eml');
    expect(mimeEnv.sender).toBe('Leo <leo@studio.io>');
    expect(mimeEnv.subject).toBe('Landing page scope');
    expect(mimeEnv.cleanedText).toBe('Need a 2-page landing page under $2,500 by May 15.');

    const forwarded = `---------- Forwarded message ---------
From: Client <client@co.com>
Subject: New portal

Hi team, we need a 3-page booking portal by July 1 under $4,000.`;

    const fwdRes = stripThreadsAndSignatures(forwarded);
    expect(fwdRes.extractedSender).toBe('Client <client@co.com>');
    expect(fwdRes.extractedSubject).toBe('New portal');
    expect(fwdRes.cleanedText).toBe('Hi team, we need a 3-page booking portal by July 1 under $4,000.');
  });

  it('rejects empty/binary uploads and extracts readable text from .pdf, .docx, HTML .doc, .srt, and .eml', async () => {
    const enc = new TextEncoder();
    const fakePdf = new File(['%PDF-1.4 fake'], 'fake.pdf', { type: 'application/pdf' });
    const fakePdfRes = await readTextUpload(fakePdf);
    expect(fakePdfRes.ok).toBe(false);

    // 1. Valid PDF with FlateDecode compressed text stream
    const pdfStream = await compressWebBytes(
      enc.encode('BT /F1 12 Tf (Need a 3-page dental clinic website under $4,500.) Tj ET'),
      'deflate'
    );
    const pdfBytes = concatBytes(
      enc.encode(`%PDF-1.4\n1 0 obj\n<< /Length ${pdfStream.length} /Filter /FlateDecode >>\nstream\n`),
      pdfStream,
      enc.encode('\nendstream\nendobj\n%%EOF')
    );
    const validPdfFile = new File([pdfBytes], 'clinic-scope.pdf', { type: 'application/pdf' });
    const validPdfRes = await readTextUpload(validPdfFile);
    expect(validPdfRes.ok).toBe(true);
    if (validPdfRes.ok) {
      expect(validPdfRes.text).toContain('3-page dental clinic website');
    }

    // 2. Valid deflated .docx ZIP container with word/document.xml
    const xml = enc.encode(
      '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Need a 4-page portal by June 10.</w:t></w:r></w:p><w:p><w:r><w:t>No blog.</w:t></w:r></w:p></w:body></w:document>'
    );
    const compressedXml = await compressWebBytes(xml, 'deflate-raw');
    const entryName = enc.encode('word/document.xml');
    const lfh = new Uint8Array(30 + entryName.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true);
    lfhView.setUint16(8, 8, true);
    lfhView.setUint32(18, compressedXml.length, true);
    lfhView.setUint32(22, xml.length, true);
    lfhView.setUint16(26, entryName.length, true);
    lfh.set(entryName, 30);

    const cdOffset = lfh.length + compressedXml.length;
    const cd = new Uint8Array(46 + entryName.length);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(10, 8, true);
    cdView.setUint32(20, compressedXml.length, true);
    cdView.setUint32(24, xml.length, true);
    cdView.setUint16(28, entryName.length, true);
    cdView.setUint32(42, 0, true);
    cd.set(entryName, 46);

    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    eocdView.setUint32(0, 0x06054b50, true);
    eocdView.setUint16(8, 1, true);
    eocdView.setUint16(10, 1, true);
    eocdView.setUint32(12, cd.length, true);
    eocdView.setUint32(16, cdOffset, true);

    const docxFile = new File([concatBytes(lfh, compressedXml, cd, eocd)], 'client-brief.docx');
    const docxRes = await readTextUpload(docxFile);
    expect(docxRes.ok).toBe(true);
    if (docxRes.ok) {
      expect(docxRes.text).toContain('4-page portal by June 10.');
      expect(docxRes.text).toContain('No blog.');
    }

    // 3. HTML Word .doc + legacy binary OLE .doc + .srt + .eml
    const htmlDoc = new File(['<html><body><p>Build an e-commerce store under $5,000.</p></body></html>'], 'scope.doc');
    const htmlDocRes = await readTextUpload(htmlDoc);
    expect(htmlDocRes.ok).toBe(true);
    if (htmlDocRes.ok) expect(htmlDocRes.text).toContain('e-commerce store under $5,000');

    const oleDoc = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1])], 'legacy.doc');
    const oleRes = await readTextUpload(oleDoc);
    expect(oleRes.ok).toBe(false);

    const srtFile = new File(['1\n00:00:01,000 --> 00:00:03,000\nBuild a 2-page landing site.'], 'meeting.srt');
    const srtRes = await readTextUpload(srtFile);
    expect(srtRes.ok).toBe(true);
    if (srtRes.ok) {
      expect(srtRes.text).toBe('Build a 2-page landing site.');
      expect(srtRes.channel).toBe('transcript');
    }

    const emlFile = new File(['From: A <a@b.com>\n\nBuild a 1-page site'], 'ask.eml', { type: 'message/rfc822' });
    const emlRes = await readTextUpload(emlFile);
    expect(emlRes.ok).toBe(true);
    if (emlRes.ok) {
      expect(emlRes.channel).toBe('email_eml');
      expect(emlRes.text).toContain('Build a 1-page site');
    }
  });
});
