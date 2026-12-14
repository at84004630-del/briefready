import { describe, expect, it } from 'vitest';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import { DECISION_CATALOG } from '../src/engine/lexicon';
import {
  createCustomPackDraft,
  deleteCustomDomainPack,
  normalizeCustomDomainPack,
  resolveDomainRubric,
  upsertCustomDomainPack,
} from '../src/engine/customDomains';
import {
  exportBriefDocumentHtml,
  exportBriefMarkdown,
  exportBriefPlainText,
} from '../src/engine/exporters';
import { verifyAndMergeHybridClaims } from '../src/engine/hybridClient';
import {
  BRIEFREADY_SNAPSHOT_FORMAT,
  isWorkspaceSnapshotJson,
  parseWorkspaceSnapshot,
  serializeWorkspaceSnapshot,
} from '../src/engine/snapshot';
import type { BaselineSnapshot } from '../src/engine/types';

describe('Custom 9-Point Domain Checklists', () => {
  it('seeds complete 9-point overrides for starter templates like Mobile App and Brand Identity', () => {
    const mobilePack = createCustomPackDraft({ templateId: 'mobile_app' });
    const brandPack = createCustomPackDraft({ templateId: 'brand_identity' });

    expect(mobilePack.baseDomain).toBe('saas');
    expect(brandPack.baseDomain).toBe('website');
    for (const dim of DECISION_CATALOG) {
      expect(mobilePack.domainOverrides[dim.key]?.label).toBeTruthy();
      expect(mobilePack.domainOverrides[dim.key]?.defaultQuestion).toBeTruthy();
      expect(brandPack.domainOverrides[dim.key]?.label).toBeTruthy();
      expect(brandPack.domainOverrides[dim.key]?.defaultQuestion).toBeTruthy();
    }
  });

  it('propagates custom labels, discovery questions, and scope spread into analysis and hybrid merge', () => {
    const mobilePack = createCustomPackDraft({ templateId: 'mobile_app' });
    mobilePack.domainOverrides.timeline_dates = {
      label: 'TestFlight beta cut-off date',
      defaultQuestion: 'Which exact date do we need TestFlight live before App Store review?',
    };
    mobilePack.minimalInterpretation = 'single-platform iOS MVP build';
    mobilePack.maximalInterpretation = 'dual-platform iOS + Android launch with push sync';

    const raw = 'We need a patient mobile companion portal under $8,000 with biometric login.';
    const res = analyzeProjectRequest(raw, {
      domain: mobilePack.baseDomain,
      customPack: mobilePack,
    });

    expect(res.domain).toBe('saas');
    expect(res.rubricId).toBe(mobilePack.id);
    expect(res.rubricLabel).toBe('Mobile App (iOS & Android)');
    expect(res.ambiguitySpread.minimalInterpretation).toBe('single-platform iOS MVP build');
    expect(res.ambiguitySpread.maximalInterpretation).toBe('dual-platform iOS + Android launch with push sync');

    const timelineDecision = res.decisions.find((d) => d.key === 'timeline_dates');
    expect(timelineDecision?.label).toBe('TestFlight beta cut-off date');
    const timelineQuestion = res.questions.find((q) => q.decisionKey === 'timeline_dates');
    expect(timelineQuestion?.topic).toBe('TestFlight beta cut-off date');
    expect(timelineQuestion?.question).toContain('TestFlight live before App Store review');

    // Quote gate stays enforced AND custom rubric overrides survive verified hybrid merge
    const merged = verifyAndMergeHybridClaims(res, [
      {
        status: 'Confirmed',
        category: 'Feature',
        title: 'Biometric authentication',
        detail: 'Explicitly requests biometric login',
        exact_verbatim_quote: 'biometric login',
        decisionKey: 'functionality',
        priority: 'P2',
      },
      {
        status: 'Confirmed',
        category: 'Feature',
        title: 'Offline mode hallucination',
        detail: 'Not in client text',
        exact_verbatim_quote: 'full offline SQLite database',
        decisionKey: 'functionality',
        priority: 'P2',
      },
    ]);

    expect(merged.rejectedAiClaimsCount).toBe(1);
    expect(merged.decisions.find((d) => d.key === 'timeline_dates')?.label).toBe('TestFlight beta cut-off date');
    expect(merged.ambiguitySpread.minimalInterpretation).toBe('single-platform iOS MVP build');
  });

  it('normalizes, saves, resolves, and deletes custom packs cleanly', () => {
    const draft = createCustomPackDraft({ baseDomain: 'website', label: 'Hospitality Funnel' });
    let list = upsertCustomDomainPack([], draft);
    expect(list).toHaveLength(1);

    const resolved = resolveDomainRubric(list[0].id, list);
    expect(resolved.baseDomain).toBe('website');
    expect(resolved.customPack?.label).toBe('Hospitality Funnel');

    expect(normalizeCustomDomainPack({ label: '' })).toBeNull();
    expect(normalizeCustomDomainPack('invalid')).toBeNull();

    list = deleteCustomDomainPack(list, list[0].id);
    expect(list).toHaveLength(0);
    const fallback = resolveDomainRubric('custom_deleted', list, 'ecommerce');
    expect(fallback.baseDomain).toBe('ecommerce');
    expect(fallback.customPack).toBeNull();
  });
});

describe('Portable Workspace Snapshots & Multi-Format Export', () => {
  it('round-trips full workspace state including Baseline v1 and custom rubric while stripping share secret', () => {
    const mobilePack = createCustomPackDraft({ templateId: 'mobile_app' });
    const req = 'Build an iOS fitness coaching app under $9,500 launching June 15, 2026.';
    const analysis = analyzeProjectRequest(req, {
      domain: mobilePack.baseDomain,
      customPack: mobilePack,
    });

    const baseline: BaselineSnapshot = {
      id: 'v1-snapshot-test',
      lockedAt: '2026-12-14 14:30:00',
      respondentName: 'Alex Founder',
      domain: analysis.domain,
      rubricId: mobilePack.id,
      rubricLabel: mobilePack.label,
      rawRequest: req,
      brief: analysis.brief,
      confirmedStatements: ['fitness coaching app'],
      excludedStatements: ['Android offline watch app'],
      decisionsSettled: analysis.stats.decisionsSettled,
    };

    const json = serializeWorkspaceSnapshot({
      rawRequest: req,
      domainOverride: 'saas',
      selectedRubricId: mobilePack.id,
      customRubric: mobilePack,
      customLibrary: [mobilePack],
      sourceChannel: 'email_eml',
      sourceSender: 'alex@fitcoach.io',
      sourceSubject: 'Mobile coaching app brief',
      editedBrief: analysis.brief,
      editedChecklist: analysis.checklist,
      editedQuestions: analysis.questions,
      builderResolutions: {},
      signedResolutions: {
        timeline_dates: { value: 'June 15, 2026', signedOffBy: 'Alex Founder' },
      },
      baseline,
      slideTheme: 'emerald',
      activeShareCard: {
        token: 'tok-abc123',
        manageSecret: 'top-secret-revoke-key',
        sharePath: '/card/tok-abc123',
        requestSignature: 'saas:test',
        briefTitle: analysis.brief.title,
        createdAtIso: '2026-12-14T10:00:00Z',
        expiresAtIso: '2026-12-21T10:00:00Z',
        status: 'signed',
        signedBy: 'Alex Founder',
      },
    });

    expect(isWorkspaceSnapshotJson(json)).toBe(true);
    expect(json).not.toContain('top-secret-revoke-key');

    const parsed = parseWorkspaceSnapshot(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.snapshot.format).toBe(BRIEFREADY_SNAPSHOT_FORMAT);
    expect(parsed.shareSecretStripped).toBe(true);
    expect(parsed.snapshot.workspace.activeShareCard?.manageSecret).toBe('');
    expect(parsed.snapshot.workspace.baseline?.respondentName).toBe('Alex Founder');
    expect(parsed.snapshot.workspace.baseline?.rubricLabel).toBe('Mobile App (iOS & Android)');
    expect(parsed.snapshot.workspace.customRubric?.id).toBe(mobilePack.id);
    expect(parsed.snapshot.workspace.slideTheme).toBe('emerald');
  });

  it('distinguishes Slack JSON from snapshot files and rejects unsupported versions', () => {
    const slackPayload = JSON.stringify({
      user_name: 'jordan_founder',
      channel_name: 'leads',
      text: 'Can we build a Shopify store?',
    });
    expect(isWorkspaceSnapshotJson(slackPayload)).toBe(false);
    const slackRes = parseWorkspaceSnapshot(slackPayload);
    expect(slackRes.ok).toBe(false);
    if (!slackRes.ok) {
      expect(slackRes.isSnapshotEnvelope).toBe(false);
    }

    const futureSnapshot = JSON.stringify({
      format: BRIEFREADY_SNAPSHOT_FORMAT,
      version: 99,
      workspace: { rawRequest: 'hi' },
    });
    const futureRes = parseWorkspaceSnapshot(futureSnapshot);
    expect(futureRes.ok).toBe(false);
    if (!futureRes.ok) {
      expect(futureRes.isSnapshotEnvelope).toBe(true);
      expect(futureRes.error).toContain('Unsupported snapshot version');
    }
  });

  it('includes custom checklist rubric metadata in Markdown, Clean Text, and Print/Word HTML SOW exports', () => {
    const brandPack = createCustomPackDraft({ templateId: 'brand_identity' });
    const req = 'We need a complete brand identity and Figma design kit under $6,000 by May 1.';
    const analysis = analyzeProjectRequest(req, {
      domain: brandPack.baseDomain,
      customPack: brandPack,
    });

    const md = exportBriefMarkdown(analysis.brief, req, null, analysis.questions, analysis.rubricLabel);
    const txt = exportBriefPlainText(analysis.brief, req, null, analysis.questions, analysis.rubricLabel);
    const html = exportBriefDocumentHtml(analysis.brief, req, null, analysis.questions, {
      forWord: false,
      rubricLabel: analysis.rubricLabel,
    });
    const doc = exportBriefDocumentHtml(analysis.brief, req, null, analysis.questions, {
      forWord: true,
      rubricLabel: analysis.rubricLabel,
    });

    expect(md).toContain('**Scope Checklist:** Brand Identity & Design System');
    expect(txt).toContain('Scope Checklist: Brand Identity & Design System');
    expect(html).toContain('BriefReady · Client-Verified Scope Brief · Brand Identity &amp; Design System');
    expect(doc).toContain('urn:schemas-microsoft-com:office:word');
    expect(doc).toContain('Brand Identity &amp; Design System');
  });
});
