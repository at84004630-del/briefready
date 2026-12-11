import { describe, expect, it } from 'vitest';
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
    const text = 'Contact founder@acme.io or +1-415-555-0199; key AIzaSyD1234567890123456';
    const { redactedText, redactions } = redactLocalPii(text);

    expect(redactedText).toContain('[EMAIL_1]');
    expect(redactedText).toContain('[PHONE_1]');
    expect(redactedText).toContain('[SECRET_1]');
    expect(redactedText).not.toContain('founder@acme.io');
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

  it('rejects binary or empty uploads via readTextUpload and accepts valid text payloads', async () => {
    const pdfFile = new File(['%PDF-1.4 fake'], 'brief.pdf', { type: 'application/pdf' });
    const pdfRes = await readTextUpload(pdfFile);
    expect(pdfRes.ok).toBe(false);

    const emlFile = new File(['From: A <a@b.com>\n\nBuild a 1-page site'], 'ask.eml', { type: 'message/rfc822' });
    const emlRes = await readTextUpload(emlFile);
    expect(emlRes.ok).toBe(true);
    if (emlRes.ok) {
      expect(emlRes.channel).toBe('email_eml');
      expect(emlRes.text).toContain('Build a 1-page site');
    }
  });
});
