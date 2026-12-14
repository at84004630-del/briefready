import { describe, expect, it } from 'vitest';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import { applyBuilderResolutionsToBrief, applyClientSubmission } from '../src/engine/briefBuilder';
import {
  buildChannelComposeUrl,
  buildFinalizedBriefBundle,
  buildQuestionsBundle,
  buildReplyBundle,
  exportBriefDocumentHtml,
  exportBriefMarkdown,
  exportBriefPlainText,
  parseRecipientMeta,
} from '../src/engine/exporters';
import { assembleJpegPdf } from '../src/engine/pdfWriter';
import { buildEditableSlidesFromBrief, createBlankSlide } from '../src/engine/slideDeck';
import type { BaselineSnapshot } from '../src/engine/types';

describe('Multi-Channel Finalized Exporters', () => {
  it('extracts email, first name, and reply subject while ignoring Slack handles', () => {
    const emailMeta = parseRecipientMeta(
      'Maya Lin <maya@brightpathclinic.org>',
      'Clinic website inquiry',
      'Fallback'
    );
    expect(emailMeta).toEqual({
      email: 'maya@brightpathclinic.org',
      firstName: 'Maya',
      replySubject: 'Re: Clinic website inquiry',
    });

    const alreadyRe = parseRecipientMeta('priya@clinic.org', 'Re: Redesign', 'Fallback');
    expect(alreadyRe.email).toBe('priya@clinic.org');
    expect(alreadyRe.firstName).toBe('there');
    expect(alreadyRe.replySubject).toBe('Re: Redesign');

    const slackMeta = parseRecipientMeta('jordan_founder', undefined, 'Default Subject');
    expect(slackMeta.email).toBe('');
    expect(slackMeta.firstName).toBe('there');
    expect(slackMeta.replySubject).toBe('Default Subject');
  });

  it('builds client-ready finalized email, WhatsApp chat, and compact SMS bundles while preserving TBC honesty', () => {
    const analysis = analyzeProjectRequest(
      'We need a 5-page dental website by April 18, 2026 under $4,500. Do NOT include a blog. Book appointments via Calendly.'
    );
    const draftedBrief = applyBuilderResolutionsToBrief(analysis.brief, {
      design_direction: {
        label: 'Clean Editorial / Minimal',
        value: 'Minimal editorial aesthetic with generous whitespace',
      },
    });

    const baseline: BaselineSnapshot = {
      id: 'v1-1',
      lockedAt: '2026-12-12 01:00',
      respondentName: 'Maya Lin',
      domain: 'website',
      rawRequest: analysis.rawRequest,
      brief: draftedBrief,
      confirmedStatements: ['5-page dental website'],
      excludedStatements: ['blog'],
      decisionsSettled: 5,
    };

    const bundle = buildFinalizedBriefBundle(draftedBrief, baseline, {
      sender: 'Maya Lin <maya@brightpathclinic.org>',
      subject: 'Dental site inquiry',
    });

    expect(bundle.recipientEmail).toBe('maya@brightpathclinic.org');
    expect(bundle.subject).toBe('Re: Dental site inquiry');
    expect(bundle.emailBody).toContain('Hi Maya,');
    expect(bundle.emailBody).not.toContain('##');
    expect(bundle.emailBody).not.toContain('```');
    expect(bundle.emailBody).not.toContain('Baseline v1');
    expect(bundle.emailBody).not.toContain('TBC');
    expect(bundle.emailBody).toContain('Items Still Needing Confirmation:');
    expect(bundle.emailBody).toContain('needs sign-off');

    expect(bundle.chatBody).toContain('*Confirmed Scope:*');
    expect(bundle.chatBody).toContain('*Out of Scope:*');
    expect(bundle.chatBody).not.toContain('##');

    expect(bundle.smsBody.length).toBeLessThanOrEqual(480);
    expect(bundle.smsBody).toContain('Excluded:');
    expect(bundle.smsBody).not.toContain('TBC');
  });

  it('builds channel-specific Gmail, Outlook, WhatsApp, SMS, and mailto URLs and falls back on long bodies', () => {
    const res = analyzeProjectRequest('Build a modern website quickly');
    const qBundle = buildQuestionsBundle(res.questions, res.brief.title, {
      sender: 'Priya Nair <priya@vervehealth.io>',
      subject: 'Portal launch',
    });

    const gmail = buildChannelComposeUrl('gmail', qBundle);
    expect(gmail.url).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1/);
    expect(gmail.url).toContain('to=priya%40vervehealth.io');
    expect(gmail.url).toContain('su=Re%3A%20Portal%20launch');

    const outlookLive = buildChannelComposeUrl('outlook_live', qBundle);
    expect(outlookLive.url).toMatch(/^https:\/\/outlook\.live\.com\/mail\/0\/deeplink\/compose/);
    expect(outlookLive.url).toContain('%0D%0A');

    const outlookOffice = buildChannelComposeUrl('outlook_office', qBundle);
    expect(outlookOffice.url).toMatch(/^https:\/\/outlook\.office\.com\/mail\/deeplink\/compose/);

    const wa = buildChannelComposeUrl('whatsapp', qBundle);
    expect(wa.url).toMatch(/^https:\/\/wa\.me\/\?text=/);

    const sms = buildChannelComposeUrl('sms', qBundle);
    expect(sms.url).toMatch(/^sms:\?&body=/);

    const mailto = buildChannelComposeUrl('mailto', qBundle);
    expect(mailto.url).toMatch(/^mailto:priya%40vervehealth\.io\?subject=/);

    const replyBundle = buildReplyBundle('Hi,\n\nThanks! Scope Summary:\nPlease add a change order.', 'Portal', {
      sender: 'Alex <alex@co.com>',
    });
    expect(replyBundle.emailBody.startsWith('Hi Alex,')).toBe(true);

    const hugeBundle = {
      recipientEmail: 'alex@co.com',
      subject: 'Huge brief',
      emailBody: 'Line item detail here. '.repeat(220),
      chatBody: 'Chat item. '.repeat(220),
      smsBody: 'Compact summary.',
    };
    const truncatedGmail = buildChannelComposeUrl('gmail', hugeBundle);
    expect(truncatedGmail.truncated).toBe(true);
    expect(truncatedGmail.url.length).toBeLessThanOrEqual(3800);
    expect(truncatedGmail.fullText.length).toBeGreaterThan(3800);

    const truncatedMailto = buildChannelComposeUrl('mailto', hugeBundle);
    expect(truncatedMailto.truncated).toBe(true);
    expect(truncatedMailto.url.length).toBeLessThanOrEqual(1800);
    expect(decodeURIComponent(truncatedMailto.url)).toContain('Line item detail here.');

    // Dental clinic brief in mailto keeps actual project details while fitting budget
    const clinicAnalysis = analyzeProjectRequest(
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026 under $4,500. Do NOT use WordPress and no blog.'
    );
    const clinicBundle = buildFinalizedBriefBundle(clinicAnalysis.brief, null);
    const clinicMailto = buildChannelComposeUrl('mailto', clinicBundle);
    expect(clinicMailto.url.length).toBeLessThanOrEqual(1800);
    expect(decodeURIComponent(clinicMailto.url)).toContain('Confirmed Deliverables:');
    expect(decodeURIComponent(clinicMailto.url)).toContain('marketing website');
  });

  it('produces clean non-redundant Download .md brief without source traces or duplicate checklist', () => {
    const req =
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. Built in Webflow or React, under $4,500. Do NOT use WordPress and no blog. Hosting and maintenance details TBD.';
    const res = analyzeProjectRequest(req);
    const { updatedBrief } = applyClientSubmission(res.brief, res.checklist, {
      respondentName: 'AA',
      submittedAt: '12/12/2026',
      answers: [
        {
          questionId: 'dc-tech_hosting',
          decisionKey: 'tech_hosting',
          briefFieldKey: 'techHosting',
          topic: 'Platform',
          selectedValue: 'Builder recommends optimal stack after scope confirmation',
        },
      ],
    });

    const md = exportBriefMarkdown(updatedBrief, res.rawRequest, null, []);
    expect(md).toContain('# Project Brief — 5-Page Marketing Website (Dental Clinic)');
    expect(md).toContain('*(Signed off by AA)*');
    expect(md).not.toContain('(Source:');
    expect(md).not.toContain('# Deliverables & Pre-Work Checklist');
    expect(md).not.toContain('- Webflow');
    expect(md).not.toContain('- React');
    expect(md.indexOf('## Appendix: Original Client Request')).toBeGreaterThan(
      md.indexOf('## Explicitly Out of Scope')
    );

    const txt = exportBriefPlainText(updatedBrief, res.rawRequest, null, res.questions);
    expect(txt).toContain('PROJECT BRIEF — 5-PAGE MARKETING WEBSITE (DENTAL CLINIC)');
    expect(txt).toContain('Signed off by AA');
    expect(txt).not.toContain('##');
    expect(txt).not.toContain('**');
    expect(txt).not.toContain('Original Client Request');

    const wordHtml = exportBriefDocumentHtml(updatedBrief, `${res.rawRequest} <script>alert(1)</script>`, null, res.questions, {
      forWord: true,
    });
    expect(wordHtml).toContain('urn:schemas-microsoft-com:office:word');
    expect(wordHtml).toContain('Signed off by AA');
    expect(wordHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(wordHtml).not.toContain('<script>alert(1)</script>');

    const printHtml = exportBriefDocumentHtml(updatedBrief, res.rawRequest, null, res.questions, {
      forWord: false,
    });
    expect(printHtml).toContain('@media print');
    expect(printHtml).toContain('5-Page Marketing Website (Dental Clinic)');
  });

  it('builds editable app-themed slide deck from brief and assembles valid multi-page binary PDF', () => {
    const req =
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026 under $4,500. Do NOT use WordPress and no blog. Book appointments via Calendly.';
    const res = analyzeProjectRequest(req);
    const { updatedBrief } = applyClientSubmission(res.brief, res.checklist, {
      respondentName: 'Maya',
      submittedAt: '12/12/2026',
      answers: [
        {
          questionId: 'dc-tech_hosting',
          decisionKey: 'tech_hosting',
          briefFieldKey: 'techHosting',
          topic: 'Platform',
          selectedValue: 'React / TypeScript static build hosted on Vercel or Netlify',
        },
      ],
    });

    const slides = buildEditableSlidesFromBrief(updatedBrief, null, res.questions);
    expect(slides.length).toBe(4);
    expect(slides[0].layout).toBe('cover');
    expect(slides[0].title).toContain('Dental Clinic');
    expect(slides[1].leftSection?.items.some((s) => s.toLowerCase().includes('5 page'))).toBe(true);
    expect(slides[2].rows?.some((r) => r.badge?.includes('Signed by Maya'))).toBe(true);
    expect(slides[3].leftSection?.items.some((s) => s.toLowerCase().includes('wordpress'))).toBe(true);

    const extra = createBlankSlide(slides[0].footerNote, slides.length + 1);
    expect(extra.layout).toBe('bullets');

    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdfBytes = assembleJpegPdf([
      { jpegBytes: fakeJpeg, widthPx: 1920, heightPx: 1080, pageWidthPt: 792, pageHeightPt: 445.5 },
      { jpegBytes: fakeJpeg, widthPx: 1920, heightPx: 1080, pageWidthPt: 792, pageHeightPt: 445.5 },
    ]);
    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('/Count 2');
    expect(pdfText).toContain('/Filter /DCTDecode');
    expect(pdfText).toContain('/MediaBox [0 0 792 445.5]');
    expect(pdfText.trim().endsWith('%%EOF')).toBe(true);
  });
});
