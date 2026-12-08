import { describe, expect, it } from 'vitest';
import {
  normalizeQuoteMatch,
  parseInboundPayload,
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
});
