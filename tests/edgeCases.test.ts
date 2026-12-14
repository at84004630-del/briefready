import { describe, expect, it } from 'vitest';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import { exportBriefDocumentHtml, exportBriefMarkdown, exportBriefPlainText } from '../src/engine/exporters';
import { diffAgainstBaseline } from '../src/engine/riskAndDiff';
import { parseInboundPayload, readTextUpload } from '../src/engine/sanitizer';
import { parseWorkspaceSnapshot } from '../src/engine/snapshot';
import type { BaselineSnapshot } from '../src/engine/types';

describe('Resilience Under Bad Inputs, Empty States & Repeats', () => {
  it('handles empty, whitespace, punctuation-only, and emoji inputs without throwing', () => {
    for (const weird of ['', '   \n\t  ', '???!!!...', '🚀🔥✨💡']) {
      const res = analyzeProjectRequest(weird);
      expect(res.brief).toBeTruthy();
      expect(res.brief.deliverables).toEqual([]);
      expect(res.decisions.length).toBeLessThanOrEqual(9);
      const md = exportBriefMarkdown(res.brief, weird, null, res.questions);
      const txt = exportBriefPlainText(res.brief, weird, null, res.questions);
      expect(typeof md).toBe('string');
      expect(typeof txt).toBe('string');
    }
  });

  it('neutralizes XSS payloads in request inputs across HTML/Word exports', () => {
    const xssRequest = 'Need a <script>alert(1)</script> website by <img src=x onerror=alert(2)> next week';
    const res = analyzeProjectRequest(xssRequest);
    const html = exportBriefDocumentHtml(res.brief, xssRequest, null, res.questions, {
      forWord: false,
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });

  it('rejects binary or oversized upload filenames gracefully via readTextUpload', async () => {
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'mockup.png', {
      type: 'image/png',
    });
    const pngResult = await readTextUpload(pngFile);
    expect(pngResult.ok).toBe(false);

    const emptyFile = new File(['   '], 'empty.txt', { type: 'text/plain' });
    const emptyResult = await readTextUpload(emptyFile);
    expect(emptyResult.ok).toBe(false);
  });

  it('rejects malformed, corrupt, or non-object workspace snapshots safely', () => {
    for (const bad of ['', '{broken json', '[]', '{"schema":"wrong"}', '{"version":1}']) {
      const parsed = parseWorkspaceSnapshot(bad);
      expect(parsed.ok).toBe(false);
    }
  });

  it('handles empty follow-up messages and preserves envelope stability on repeated sanitization', () => {
    const raw = 'From: Alex <alex@acme.io>\nSubject: Site\n\nBuild 4 pages cleanly.\n\n--\nSent from iPhone';
    const first = parseInboundPayload(raw, 'email_eml');
    const second = parseInboundPayload(first.cleanedText, 'email_eml');
    expect(second.cleanedText).toBe(first.cleanedText);

    const analysis = analyzeProjectRequest(first.cleanedText);
    const baseline: BaselineSnapshot = {
      id: 'v1-edge',
      lockedAt: '2026-12-14',
      respondentName: 'Alex',
      domain: analysis.domain,
      rawRequest: analysis.rawRequest,
      brief: analysis.brief,
      confirmedStatements: ['4 pages'],
      excludedStatements: [],
      decisionsSettled: analysis.stats.decisionsSettled,
    };
    const emptyDiff = diffAgainstBaseline(baseline, '   ');
    expect(emptyDiff.items).toEqual([]);
    expect(emptyDiff.materialCount).toBe(0);
  });
});
