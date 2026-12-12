import { describe, expect, it } from 'vitest';
import { analyzeProjectRequest, buildHighlightSpans } from '../src/engine/analyzer';
import {
  applyBuilderResolutionsToBrief,
  applyClientSubmission,
  buildDecisionCardQuestions,
  getContextualDecisionOptions,
  mergeSignedOffState,
} from '../src/engine/briefBuilder';
import {
  exportBriefMarkdown,
  exportChecklistMarkdown,
  exportQuestionsMessage,
} from '../src/engine/exporters';

describe('BriefReady deterministic analyzer', () => {
  it('flags "Build a modern website quickly" without inventing assumptions', () => {
    const res = analyzeProjectRequest('Build a modern website quickly');

    const confirmed = res.findings.filter((f) => f.status === 'Confirmed');
    const unclear = res.findings.filter((f) => f.status === 'Unclear');
    const missing = res.findings.filter((f) => f.status === 'Missing');

    expect(confirmed.some((c) => c.citation?.quote.toLowerCase() === 'website')).toBe(true);
    expect(unclear.some((u) => u.citation?.quote.toLowerCase() === 'modern')).toBe(true);
    expect(unclear.some((u) => u.citation?.quote.toLowerCase() === 'quickly')).toBe(true);
    expect(missing.length).toBeGreaterThanOrEqual(5);

    // Every unresolved field in the brief must say "To be confirmed"
    const tbcFields = res.brief.fields.filter((f) => f.isTbc);
    expect(tbcFields.length).toBe(6);
    for (const f of tbcFields) {
      expect(f.value).toBe('To be confirmed');
    }

    // Confirmed deliverables list includes website, while features/constraints remain empty
    expect(res.brief.deliverables.length).toBe(1);
    expect(res.brief.features.length).toBe(0);

    // Questions include pages/functionality/timeline/content
    const allQText = res.questions.map((q) => q.question.toLowerCase()).join(' ');
    expect(allQText).toContain('modern');
    expect(allQText).toContain('quickly');
    expect(allQText).toContain('pages');
    expect(allQText).toContain('copy');
  });

  it('extracts explicit deliverables, dates, features, budget, and responsibilities from mixed brief', () => {
    const input =
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. Pages needed: Home, Services, Our Dentists, Pricing, and Contact. Patients should be able to book appointments via Calendly and submit an insurance inquiry form. We already have our logo and brand colors, and our office manager will write all copy by March 25. Keep the design clean and user-friendly. Built in Webflow or React, under $4,500, mobile responsive. Hosting and maintenance details TBD.';

    const res = analyzeProjectRequest(input);

    const confirmedTitles = res.findings
      .filter((f) => f.status === 'Confirmed')
      .map((f) => f.title.toLowerCase())
      .join(' | ');

    expect(confirmedTitles).toContain('5 page');
    expect(confirmedTitles).toContain('home, services, our dentists, pricing, and contact');
    expect(confirmedTitles).toContain('calendly');
    expect(confirmedTitles).toContain('insurance inquiry form');
    expect(confirmedTitles).toContain('by april 18, 2026');
    expect(confirmedTitles).toContain('under $4,500');
    expect(confirmedTitles).toContain('mobile responsive');

    // Unclear should catch "clean", "user-friendly", "Webflow or React", and "Hosting and maintenance details TBD"
    const unclearQuotes = res.findings
      .filter((f) => f.status === 'Unclear')
      .map((f) => f.citation?.quote.toLowerCase() ?? '');
    expect(unclearQuotes).toContain('clean');
    expect(unclearQuotes).toContain('user-friendly');
    expect(unclearQuotes).toContain('webflow or react');
    expect(unclearQuotes.some((q) => q.includes('tbd'))).toBe(true);

    // Tech field must remain "To be confirmed" because "Webflow or React" is unsettled
    const techField = res.brief.fields.find((f) => f.key === 'techHosting');
    expect(techField?.isTbc).toBe(true);
    expect(techField?.value).toBe('To be confirmed');

    // Tech stack options separated by "or" ("Webflow or React") must NOT be added as Confirmed constraints
    expect(res.brief.constraints.some((c) => /^(?:webflow|react)$/i.test(c.text))).toBe(false);

    // "Hosting and maintenance details TBD" must NOT trigger a duplicate copywriting question when office manager writes copy
    const qText = res.questions.map((q) => q.question.toLowerCase()).join(' | ');
    expect(qText).not.toContain('who will own writing the final copy');

    // Brief title and audience are cleaned and human-readable
    expect(res.brief.title).toContain('5-Page');
    expect(res.brief.title).toContain('Marketing Website');
    const audienceField = res.brief.fields.find((f) => f.key === 'targetAudience');
    expect(audienceField?.value).not.toMatch(/^for\s+/i);

    // Timeline and budget should be confirmed
    const timelineField = res.brief.fields.find((f) => f.key === 'timeline');
    expect(timelineField?.isTbc).toBe(false);
    expect(timelineField?.value).toContain('by April 18, 2026');

    const budgetField = res.brief.fields.find((f) => f.key === 'budgetTerms');
    expect(budgetField?.isTbc).toBe(false);
    expect(budgetField?.value).toContain('under $4,500');
  });

  it('produces exact verbatim character offsets for highlight spans', () => {
    const input = 'Build a modern website quickly';
    const res = analyzeProjectRequest(input);
    const spans = buildHighlightSpans(res);

    expect(spans.length).toBeGreaterThanOrEqual(3);
    for (const span of spans) {
      const sliced = input.slice(span.start, span.end);
      expect(sliced.length).toBeGreaterThan(0);
    }
    expect(spans.some((s) => input.slice(s.start, s.end) === 'modern' && s.status === 'Unclear')).toBe(true);
    expect(spans.some((s) => input.slice(s.start, s.end) === 'quickly' && s.status === 'Unclear')).toBe(true);
    expect(spans.some((s) => input.slice(s.start, s.end) === 'website' && s.status === 'Confirmed')).toBe(true);
  });

  it('exports clean markdown brief, checklist, and client email', () => {
    const res = analyzeProjectRequest('Build a modern website quickly');
    const briefMd = exportBriefMarkdown(res.brief, res.rawRequest);
    const checklistMd = exportChecklistMarkdown(res.checklist);
    const email = exportQuestionsMessage(res.questions, 'email');

    expect(briefMd).toContain('Build a modern website quickly');
    expect(briefMd).toContain('To be confirmed');
    expect(checklistMd).toContain('**[Confirmed]**');
    expect(checklistMd).toContain('**[To be confirmed]**');
    expect(email).toContain('Thanks for sending over your project request.');
    expect(email).toContain('1.');
  });

  it('handles software ops dashboard request and empty input gracefully', () => {
    const emptyRes = analyzeProjectRequest('   ');
    expect(emptyRes.findings.length).toBe(0);
    expect(emptyRes.stats.readinessPct).toBe(0);

    const opsRes = analyzeProjectRequest(
      'Create a simple internal dashboard for our ops team to track weekly shipments and export CSV reports. Login with Google SSO. Needs to be ready ASAP. Budget is tight.'
    );
    const confirmed = opsRes.findings.filter((f) => f.status === 'Confirmed').map((f) => f.title.toLowerCase()).join(' ');
    const unclear = opsRes.findings.filter((f) => f.status === 'Unclear').map((f) => f.citation?.quote.toLowerCase());

    expect(confirmed).toContain('internal dashboard');
    expect(confirmed).toContain('ops team');
    expect(confirmed).toContain('csv');
    expect(confirmed).toContain('google sso');
    expect(unclear).toContain('simple');
    expect(unclear).toContain('asap');
    expect(unclear).toContain('budget is tight');
  });

  it('scores well-defined landing page higher on decision readiness', () => {
    const wellRes = analyzeProjectRequest(
      'Build a 1-page landing page for B2B SaaS founders to book product demos via Calendly and capture email leads with a contact form. Built in React and Tailwind CSS, hosted on Vercel. We will provide all copy, logo, and brand guidelines by May 1. Target launch date is May 22, 2026. Fixed budget of $3,000. Must be mobile-responsive and WCAG AA accessible.'
    );
    expect(wellRes.stats.decisionsSettled).toBeGreaterThanOrEqual(6);
    expect(wellRes.stats.readinessPct).toBeGreaterThanOrEqual(65);
    expect(wellRes.findings.filter((f) => f.status === 'Unclear').length).toBe(0);
  });

  it('captures explicit custom exclusions and compound copywriting TBD clarity cleanly', () => {
    const res = analyzeProjectRequest(
      'We need a 6-page portal under $6,500. Do NOT include a forum and do NOT use WordPress. Copywriting TBD.'
    );
    const excluded = res.findings
      .filter((f) => f.status === 'OutOfScope')
      .map((f) => f.citation?.quote.toLowerCase() ?? '');
    const unclear = res.findings
      .filter((f) => f.status === 'Unclear')
      .map((f) => f.citation?.quote.toLowerCase() ?? '');

    expect(excluded).toContain('forum');
    expect(excluded).toContain('wordpress');
    expect(unclear).toContain('copywriting tbd');
    expect(res.findings.some((f) => f.status === 'Confirmed' && f.citation?.quote === 'under $6,500')).toBe(true);
  });

  it('deduplicates brand asset cards and distinguishes handoff dates from launch schedule', () => {
    const input =
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. We already have our logo and brand colors, and our office manager will write all copy by March 25.';
    const res = analyzeProjectRequest(input);

    const logoFindings = res.findings.filter((f) =>
      f.citation?.quote.toLowerCase().includes('logo and brand colors')
    );
    expect(logoFindings.length).toBe(1);

    const marchFinding = res.findings.find((f) =>
      f.citation?.quote.toLowerCase().includes('march 25')
    );
    expect(marchFinding?.title.toLowerCase()).toContain('handoff');
    expect(marchFinding?.title.toLowerCase()).not.toContain('target schedule');
  });

  it('marks inline builder drafts as needing sign-off until client Decision Card approval', () => {
    const res = analyzeProjectRequest('Build a modern website quickly');
    const drafted = applyBuilderResolutionsToBrief(res.brief, {
      design_direction: {
        label: 'Clean Editorial / Minimal',
        value: 'Minimal editorial aesthetic with generous whitespace & clear typography',
      },
    });

    const designField = drafted.fields.find((f) => f.key === 'visualDirection');
    expect(designField?.draftByBuilder).toBe(true);
    expect(designField?.value).toContain('needs client sign-off');

    const signed = applyClientSubmission(drafted, res.checklist, {
      respondentName: 'Priya Nair',
      submittedAt: '2026-12-12',
      answers: [
        {
          questionId: 'dc-design_direction',
          decisionKey: 'design_direction',
          briefFieldKey: 'visualDirection',
          topic: 'Design Style',
          selectedValue: 'Minimal editorial aesthetic with generous whitespace & clear typography',
        },
      ],
    });

    const signedField = signed.updatedBrief.fields.find((f) => f.key === 'visualDirection');
    expect(signedField?.draftByBuilder).toBe(false);
    expect(signedField?.isTbc).toBe(false);
    expect(signedField?.signedOffBy).toBe('Priya Nair');
  });

  it('filters excluded WordPress out of Decision Card options and syncs Clarify Gaps after sign-off', () => {
    const clinicReq =
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. Pages needed: Home, Services, Our Dentists, Pricing, and Contact. Patients should be able to book appointments via Calendly and submit an insurance inquiry form. Do NOT use WordPress and no blog. We already have our logo and brand colors, and our office manager will write all copy by March 25. Keep the design clean and user-friendly. Built in Webflow or React, under $4,500, mobile responsive. Hosting and maintenance details TBD.';
    const res = analyzeProjectRequest(clinicReq);

    const techOpts = getContextualDecisionOptions('tech_hosting', res.findings);
    expect(techOpts.some((o) => o.label.includes('WordPress'))).toBe(false);
    expect(techOpts.some((o) => o.label.includes('Webflow'))).toBe(true);

    const cardQs = buildDecisionCardQuestions(res.decisions, res.findings);
    const techQ = cardQs.find((q) => q.decisionKey === 'tech_hosting');
    expect(techQ?.options.some((o) => o.label.includes('WordPress'))).toBe(false);

    const { updatedBrief } = applyClientSubmission(res.brief, res.checklist, {
      respondentName: 'Judge Test',
      submittedAt: '12/12/2026',
      answers: [
        {
          questionId: 'dc-tech_hosting',
          decisionKey: 'tech_hosting',
          briefFieldKey: 'techHosting',
          topic: 'Platform',
          selectedValue: 'Builder recommends optimal stack after scope confirmation',
        },
        {
          questionId: 'dc-maintenance_revisions',
          decisionKey: 'maintenance_revisions',
          briefFieldKey: 'postLaunch',
          topic: 'Approvals',
          selectedValue: 'One designated approver signs off at wireframe and pre-launch gates',
        },
      ],
    });

    const synced = mergeSignedOffState(res.findings, res.decisions, updatedBrief, {
      tech_hosting: { value: 'Builder recommends optimal stack', signedOffBy: 'Judge Test' },
      maintenance_revisions: { value: 'Single approver', signedOffBy: 'Judge Test' },
    });
    expect(synced.decisions.every((d) => d.status === 'Confirmed')).toBe(true);
    expect(synced.openBlockers.length).toBe(0);
    expect(synced.polishNotes.length).toBeGreaterThanOrEqual(1);
  });

  it('does not stamp projectSummary as signed off when scope_pages is skipped and other fields stay TBC', () => {
    const res = analyzeProjectRequest('Build a modern website quickly');
    const partial = applyClientSubmission(res.brief, res.checklist, {
      respondentName: 'Partial User',
      submittedAt: '2026-12-13',
      answers: [
        {
          questionId: 'dc-timeline_dates',
          decisionKey: 'timeline_dates',
          briefFieldKey: 'timeline',
          topic: 'Timeline',
          selectedValue: 'Target launch in 4–6 weeks',
        },
      ],
    });
    const summaryField = partial.updatedBrief.fields.find((f) => f.key === 'projectSummary');
    expect(summaryField?.signedOffBy).toBeUndefined();
  });
});
