import { describe, expect, it } from 'vitest';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import {
  applyClientSubmission,
  buildDecisionCardQuestions,
} from '../src/engine/briefBuilder';
import { verifyAndMergeHybridClaims } from '../src/engine/hybridClient';
import { diffAgainstBaseline } from '../src/engine/riskAndDiff';
import type { BaselineSnapshot } from '../src/engine/types';

describe('Risk, Negation, Decision Card, Hybrid Guardrail & Scope-Creep Shield', () => {
  it('treats negated requirements as OutOfScope and tentative ideas as Unclear', () => {
    const req =
      'Build a 5-page website. Do NOT use WordPress and no user login. Should we launch by April 18 or maybe add Stripe checkout in phase 2?';
    const res = analyzeProjectRequest(req);

    const outOfScope = res.findings.filter((f) => f.status === 'OutOfScope');
    const confirmed = res.findings.filter((f) => f.status === 'Confirmed');
    const unclear = res.findings.filter((f) => f.status === 'Unclear');

    expect(outOfScope.some((o) => o.citation?.quote === 'WordPress')).toBe(true);
    expect(outOfScope.some((o) => o.citation?.quote === 'user login')).toBe(true);
    expect(confirmed.some((c) => c.citation?.quote === 'WordPress')).toBe(false);
    expect(confirmed.some((c) => c.citation?.quote === 'user login')).toBe(false);
    expect(confirmed.some((c) => c.citation?.quote.includes('April 18'))).toBe(false);
    expect(unclear.some((u) => u.citation?.quote.includes('April 18'))).toBe(true);
    expect(unclear.some((u) => u.citation?.quote.includes('Stripe checkout'))).toBe(true);
    expect(res.brief.exclusions.length).toBeGreaterThanOrEqual(2);
  });

  it('detects impossible schedule/budget vs complexity contradictions and architectural ambiguity spread', () => {
    const req =
      'Build an e-commerce store with stripe checkout and multi-language support. Ready ASAP. Budget is tight.';
    const res = analyzeProjectRequest(req);

    expect(res.contradictions.length).toBeGreaterThanOrEqual(2);
    expect(res.contradictions.some((c) => c.title.includes('Schedule'))).toBe(true);
    expect(res.contradictions.some((c) => c.title.includes('Budget'))).toBe(true);
    expect(res.ambiguitySpread.unsettledCount).toBeGreaterThanOrEqual(4);
    expect(res.ambiguitySpread.forkRangeLabel).not.toContain('$');
  });

  it('rejects hallucinated AI claims while accepting exact/normalized verbatim quotes', () => {
    const base = analyzeProjectRequest('Build a website before the trade show next Friday.');
    const merged = verifyAndMergeHybridClaims(base, [
      {
        status: 'Confirmed',
        category: 'Timeline',
        title: 'Event deadline: trade show next Friday',
        detail: 'Anchored to trade show next Friday.',
        exact_verbatim_quote: 'before the trade show next Friday',
        decisionKey: 'timeline_dates',
      },
      {
        status: 'Confirmed',
        category: 'Feature',
        title: 'Hallucinated CMS & Blog',
        detail: 'Model invented a blog.',
        exact_verbatim_quote: 'WordPress blog with 10 posts',
        decisionKey: 'functionality',
      },
    ]);

    expect(merged.engineMode).toBe('hybrid_verified');
    expect(merged.rejectedAiClaimsCount).toBe(1);
    expect(
      merged.findings.some(
        (f) => f.sourceEngine === 'hybrid_verified' && f.citation?.quote === 'before the trade show next Friday'
      )
    ).toBe(true);
    expect(merged.findings.some((f) => f.title.includes('Hallucinated'))).toBe(false);
  });

  it('applies 60-second Decision Card submission and runs 3-tier Scope-Creep diff against Baseline v1', () => {
    const res = analyzeProjectRequest('Build a modern website quickly');
    const cardQuestions = buildDecisionCardQuestions(res.decisions, res.findings);
    expect(cardQuestions.length).toBeGreaterThanOrEqual(7);

    const { updatedBrief, updatedChecklist, resolvedKeys } = applyClientSubmission(
      res.brief,
      res.checklist,
      {
        respondentName: 'Alex Rivera',
        submittedAt: '2026-12-08T17:00:00Z',
        answers: [
          {
            questionId: 'dc-scope_pages',
            decisionKey: 'scope_pages',
            briefFieldKey: 'projectSummary',
            topic: 'Pages & Deliverable Scope',
            selectedValue: '5-page website (Home, About, Services, Pricing, Contact)',
          },
          {
            questionId: 'dc-timeline_dates',
            decisionKey: 'timeline_dates',
            briefFieldKey: 'timeline',
            topic: 'Launch Date & Milestones',
            selectedValue: '2026-12-22',
          },
        ],
      }
    );

    expect(resolvedKeys).toContain('scope_pages');
    expect(resolvedKeys).toContain('timeline_dates');
    const timelineField = updatedBrief.fields.find((f) => f.key === 'timeline');
    expect(timelineField?.isTbc).toBe(false);
    expect(timelineField?.signedOffBy).toBe('Alex Rivera');
    expect(updatedChecklist.some((c) => c.source === 'client_card' && c.status === 'Confirmed')).toBe(true);

    const baseline: BaselineSnapshot = {
      id: 'base-1',
      lockedAt: '2026-12-08T17:05:00Z',
      respondentName: 'Alex Rivera',
      domain: 'website',
      rawRequest: res.rawRequest,
      brief: updatedBrief,
      confirmedStatements: ['5-page website', 'contact form'],
      excludedStatements: ['WordPress'],
      decisionsSettled: 2,
    };

    const diff = diffAgainstBaseline(
      baseline,
      'Please add a phone number field to the contact form. Also can we add Apple Pay and build it in WordPress?'
    );

    expect(diff.clarificationCount).toBeGreaterThanOrEqual(1);
    expect(diff.materialCount).toBeGreaterThanOrEqual(2);
    expect(diff.items.some((i) => i.tier === 'InScopeClarification')).toBe(true);
    expect(diff.items.some((i) => i.tierLabel === 'Included in Plan')).toBe(true);
    expect(diff.items.some((i) => i.tier === 'MaterialChangeOrder' && i.phrase.toLowerCase().includes('apple pay'))).toBe(true);
    expect(diff.items.some((i) => i.tier === 'MaterialChangeOrder' && i.phrase === 'WordPress' && i.tierLabel === 'Previously Excluded')).toBe(true);
    expect(diff.suggestedReply).toContain('Change Order');
  });

  it('uses word-boundary matching so excluded short terms do not falsely match longer words', () => {
    const res = analyzeProjectRequest(
      'Build a 5-page clinic website with online appointment booking. Do NOT include a mobile app.',
      { domain: 'website' }
    );
    const baseline: BaselineSnapshot = {
      id: 'base-boundary',
      lockedAt: '2026-12-08T17:10:00Z',
      respondentName: 'Maya Lin',
      domain: 'website',
      rawRequest: res.rawRequest,
      brief: res.brief,
      confirmedStatements: ['5-page clinic website', 'appointment booking'],
      excludedStatements: ['app'],
      decisionsSettled: 2,
    };

    const diff = diffAgainstBaseline(baseline, 'Keep the booking via Calendly appointment booking flow.');
    const matchedExcluded = diff.items.filter((i) => i.tierLabel === 'Previously Excluded');
    expect(matchedExcluded.length).toBe(0);
  });

  it('classifies minor field/style clarifications under Can we add without false extra-work matches', () => {
    const res = analyzeProjectRequest(
      'Build a 5-page clinic website with contact form and Calendly booking.',
      { domain: 'website' }
    );
    const baseline: BaselineSnapshot = {
      id: 'base-minor',
      lockedAt: '2026-12-08T17:15:00Z',
      respondentName: 'Maya Lin',
      domain: 'website',
      rawRequest: res.rawRequest,
      brief: res.brief,
      confirmedStatements: ['5-page clinic website', 'contact form'],
      excludedStatements: [],
      decisionsSettled: 2,
    };

    const diff = diffAgainstBaseline(
      baseline,
      'Can we add a phone number field to the contact form and change button color?'
    );
    expect(diff.materialCount).toBe(0);
    expect(diff.clarificationCount).toBe(2);
    expect(diff.items.every((i) => i.tier === 'InScopeClarification')).toBe(true);
  });
});
