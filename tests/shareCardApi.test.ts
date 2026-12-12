import { describe, expect, it } from 'vitest';
import {
  extractTokenFromUrl,
  handleCreateCardRequest,
  handleGetCardRequest,
  handleRevokeCardRequest,
  handleSubmitCardRequest,
} from '../api/_lib/cardHandler';
import { CardStoreNotConfiguredError, createMemoryCardStore } from '../api/_lib/cardStore';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import {
  applyClientSubmission,
  buildDecisionCardQuestions,
  mergeSignedOffState,
} from '../src/engine/briefBuilder';
import { buildShareLinkInviteBundle } from '../src/engine/exporters';
import { diffAgainstBaseline } from '../src/engine/riskAndDiff';
import type { BaselineSnapshot } from '../src/engine/types';
import type { SharedCardPublicRecord, SubmitShareCardResponse } from '../src/shared/cardShareTypes';

describe('Hosted Shareable Client Card API & Async Sync Suite', () => {
  it('1. creates a sanitized card without leaking emails/phones, allows remote sign-off once, and blocks tampering/double-submit', async () => {
    const store = createMemoryCardStore();
    const resolveStore = () => store;

    const analysis = analyzeProjectRequest(
      'Build a 5-page clinic website by May 10. Do NOT use WordPress. Email maya@clinic.org or +1-555-019-8833.'
    );
    const cardQuestions = buildDecisionCardQuestions(analysis.decisions, analysis.findings);
    expect(cardQuestions.length).toBeGreaterThanOrEqual(1);

    const createReq = new Request('https://briefready.test/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        briefTitle: 'BrightPath Clinic — Owner maya@clinic.org +1-555-019-8833',
        domain: 'website',
        exclusions: ['WordPress', 'blog'],
        questions: cardQuestions,
        ttlDays: 7,
      }),
    });

    const createRes = await handleCreateCardRequest(createReq, resolveStore);
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      token: string;
      manageSecret: string;
      sharePath: string;
    };
    expect(created.token.length).toBeGreaterThanOrEqual(24);
    expect(created.sharePath).toBe(`/card/${created.token}`);
    expect(extractTokenFromUrl(`https://briefready.test/api/cards/${created.token}`)).toBe(created.token);

    // GET strips secrets & scrubs PII
    const getRes = await handleGetCardRequest(created.token, resolveStore);
    expect(getRes.status).toBe(200);
    const publicCard = (await getRes.json()) as Record<string, unknown>;
    expect(publicCard).not.toHaveProperty('manageSecretHash');
    expect(JSON.stringify(publicCard)).not.toContain('maya@clinic.org');
    expect(JSON.stringify(publicCard)).not.toContain('555-019-8833');

    // Reject unapproved injected option value
    const firstQ = cardQuestions[0];
    const tamperedReq = new Request(`https://briefready.test/api/cards/${created.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        respondentName: 'Attacker',
        answers: [
          {
            questionId: firstQ.id,
            decisionKey: firstQ.decisionKey,
            topic: firstQ.topic,
            selectedValue: 'Free unlimited revisions forever',
          },
        ],
      }),
    });
    const tamperedRes = await handleSubmitCardRequest(tamperedReq, created.token, resolveStore);
    expect(tamperedRes.status).toBe(400);

    // Valid sign-off succeeds
    const validBody = {
      respondentName: 'Maya Lin',
      answers: [
        {
          questionId: firstQ.id,
          decisionKey: firstQ.decisionKey,
          briefFieldKey: firstQ.briefFieldKey,
          topic: firstQ.topic,
          selectedValue: firstQ.options[0].value,
          note: 'Confirmed via phone',
        },
      ],
    };
    const makeValidReq = () =>
      new Request(`https://briefready.test/api/cards/${created.token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validBody),
      });
    const submitRes = await handleSubmitCardRequest(makeValidReq(), created.token, resolveStore);
    expect(submitRes.status).toBe(200);
    const signedBody = (await submitRes.json()) as SubmitShareCardResponse;
    expect(signedBody.ok).toBe(true);
    expect(signedBody.status).toBe('signed');
    expect(signedBody.submission.respondentName).toBe('Maya Lin');
    expect(Date.parse(signedBody.submission.submittedAt)).not.toBeNaN();

    // Duplicate sign-off blocked with 409 Conflict
    const dupRes = await handleSubmitCardRequest(makeValidReq(), created.token, resolveStore);
    expect(dupRes.status).toBe(409);

    // Cannot revoke already-signed agreement
    const revokeSignedReq = new Request(`https://briefready.test/api/cards/${created.token}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${created.manageSecret}` },
    });
    const revokeSignedRes = await handleRevokeCardRequest(revokeSignedReq, created.token, resolveStore);
    expect(revokeSignedRes.status).toBe(409);
  });

  it('2. validates exact date-picker answers while rejecting malformed dates', async () => {
    const store = createMemoryCardStore();
    const resolveStore = () => store;
    const analysis = analyzeProjectRequest('Build a modern website quickly');
    const cardQuestions = buildDecisionCardQuestions(analysis.decisions, analysis.findings);
    const dateQuestion = cardQuestions.find((q) => q.inputType === 'date');
    expect(dateQuestion).toBeDefined();

    const createRes = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: JSON.stringify({
          briefTitle: 'Date Validation Test',
          domain: 'website',
          exclusions: [],
          questions: cardQuestions,
        }),
      }),
      resolveStore
    );
    const { token } = (await createRes.json()) as { token: string };

    // Malformed custom date fails 400
    const badDateRes = await handleSubmitCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'POST',
        body: JSON.stringify({
          respondentName: 'Sam Lee',
          answers: [
            {
              questionId: dateQuestion!.id,
              decisionKey: dateQuestion!.decisionKey,
              briefFieldKey: dateQuestion!.briefFieldKey,
              topic: dateQuestion!.topic,
              selectedValue: 'Target launch date: next-friday',
            },
          ],
        }),
      }),
      token,
      resolveStore
    );
    expect(badDateRes.status).toBe(400);

    // ISO date formatted by date picker succeeds 200
    const validDateRes = await handleSubmitCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'POST',
        body: JSON.stringify({
          respondentName: 'Sam Lee',
          answers: [
            {
              questionId: dateQuestion!.id,
              decisionKey: dateQuestion!.decisionKey,
              briefFieldKey: dateQuestion!.briefFieldKey,
              topic: dateQuestion!.topic,
              selectedValue: 'Target launch date: 2026-07-15',
            },
          ],
        }),
      }),
      token,
      resolveStore
    );
    expect(validDateRes.status).toBe(200);
    const body = (await validDateRes.json()) as SubmitShareCardResponse;
    expect(body.submission.answers[0].selectedValue).toBe('Target launch date: 2026-07-15');
  });

  it('3. supports zero-question confirmation links when all scope decisions are already settled', async () => {
    const store = createMemoryCardStore();
    const resolveStore = () => store;

    const createRes = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: JSON.stringify({
          briefTitle: 'Fully Scoped Dental Clinic',
          domain: 'website',
          exclusions: ['blog', 'WordPress'],
          questions: [],
        }),
      }),
      resolveStore
    );
    expect(createRes.status).toBe(201);
    const { token } = (await createRes.json()) as { token: string };

    const submitRes = await handleSubmitCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'POST',
        body: JSON.stringify({ respondentName: 'Dr. Maya Lin', answers: [] }),
      }),
      token,
      resolveStore
    );
    expect(submitRes.status).toBe(200);
  });

  it('4. blocks expired tokens with 410 Gone on both GET and POST', async () => {
    const backingMap = new Map<string, { json: string; version: number; expiresAtMs: number }>();
    const store = createMemoryCardStore(backingMap);
    const resolveStore = () => store;

    const token = 'expired_token_0123456789abcdef';
    backingMap.set(token, {
      version: 1,
      expiresAtMs: Date.now() + 60_000,
      json: JSON.stringify({
        token,
        briefTitle: 'Expired Card',
        domain: 'website',
        exclusions: [],
        questions: [],
        status: 'pending',
        createdAtIso: '2026-01-01T00:00:00.000Z',
        expiresAtIso: '2026-01-08T00:00:00.000Z',
        manageSecretHash: 'unused',
      }),
    });

    const getRes = await handleGetCardRequest(token, resolveStore);
    expect(getRes.status).toBe(410);

    const postRes = await handleSubmitCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'POST',
        body: JSON.stringify({ respondentName: 'Late Client', answers: [] }),
      }),
      token,
      resolveStore
    );
    expect(postRes.status).toBe(410);
  });

  it('5. rejects malformed tokens (400), unknown tokens (404), broken JSON (400), and >32KB bodies (413)', async () => {
    const store = createMemoryCardStore();
    const resolveStore = () => store;

    expect((await handleGetCardRequest('../secret', resolveStore)).status).toBe(400);
    expect((await handleGetCardRequest('nonexistent_valid_len_0123456789', resolveStore)).status).toBe(404);

    const badJson = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: '{broken-json',
      }),
      resolveStore
    );
    expect(badJson.status).toBe(400);

    const hugePayload = 'x'.repeat(33_000);
    const oversized = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: JSON.stringify({ briefTitle: hugePayload, domain: 'website', exclusions: [], questions: [] }),
      }),
      resolveStore
    );
    expect(oversized.status).toBe(413);
  });

  it('6. enforces optimistic concurrency conflict (409) when ETag changes between read and write', async () => {
    const store = createMemoryCardStore();
    const token = 'concurrent_token_0123456789abcd';
    await store.create(
      {
        token,
        briefTitle: 'Race Test Brief',
        domain: 'website',
        exclusions: [],
        questions: [],
        status: 'pending',
        createdAtIso: new Date().toISOString(),
        expiresAtIso: new Date(Date.now() + 86_400_000).toISOString(),
        manageSecretHash: 'hash',
      },
      7
    );

    const staleStore = {
      ...store,
      async get(tok: string) {
        const snap = await store.get(tok);
        return snap ? { ...snap, etag: 'stale-etag-0' } : null;
      },
    };

    const res = await handleSubmitCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'POST',
        body: JSON.stringify({ respondentName: 'Race Client', answers: [] }),
      }),
      token,
      () => staleStore
    );
    expect(res.status).toBe(409);
  });

  it('7. requires manageSecret to revoke pending card (401/403) and blocks revoked access with 410', async () => {
    const store = createMemoryCardStore();
    const resolveStore = () => store;
    const analysis = analyzeProjectRequest('Build a modern website quickly');
    const cardQuestions = buildDecisionCardQuestions(analysis.decisions, analysis.findings);

    const createRes = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: JSON.stringify({
          briefTitle: 'Revokable Test Brief',
          domain: 'website',
          exclusions: [],
          questions: cardQuestions,
        }),
      }),
      resolveStore
    );
    const { token, manageSecret } = (await createRes.json()) as {
      token: string;
      manageSecret: string;
    };

    const noAuth = await handleRevokeCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, { method: 'DELETE' }),
      token,
      resolveStore
    );
    expect(noAuth.status).toBe(401);

    const badAuth = await handleRevokeCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer wrong-secret' },
      }),
      token,
      resolveStore
    );
    expect(badAuth.status).toBe(403);

    const goodRevoke = await handleRevokeCardRequest(
      new Request(`https://briefready.test/api/cards/${token}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${manageSecret}` },
      }),
      token,
      resolveStore
    );
    expect(goodRevoke.status).toBe(200);

    const readAfter = await handleGetCardRequest(token, resolveStore);
    expect(readAfter.status).toBe(410);
  });

  it('8. degrades cleanly with 503 JSON when Blob storage env vars are absent', async () => {
    const unconfiguredResolver = () => {
      throw new CardStoreNotConfiguredError();
    };
    const res = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: JSON.stringify({
          briefTitle: 'Offline Fallback Check',
          domain: 'website',
          exclusions: [],
          questions: [],
        }),
      }),
      unconfiguredResolver
    );
    expect(res.status).toBe(503);
    const errBody = (await res.json()) as { error: string };
    expect(errBody.error).toContain('Live Session');
  });

  it('9. executes the full async round-trip: hosted sign-off syncs DraftBrief, Clarify Gaps, Baseline v1 & scope shield', async () => {
    const store = createMemoryCardStore();
    const resolveStore = () => store;

    const clinicReq =
      'Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. Pages needed: Home, Services, Our Dentists, Pricing, and Contact. Patients should be able to book appointments via Calendly and submit an insurance inquiry form. Do NOT use WordPress and no blog. We already have our logo and brand colors, and our office manager will write all copy by March 25. Keep the design clean and user-friendly. Built in Webflow or React, under $4,500, mobile responsive. Hosting and maintenance details TBD.';
    const analysis = analyzeProjectRequest(clinicReq);
    const cardQuestions = buildDecisionCardQuestions(analysis.decisions, analysis.findings);
    const exclusions = ['blog', 'WordPress'];

    // Step 1: Builder creates hosted card
    const createRes = await handleCreateCardRequest(
      new Request('https://briefready.test/api/cards', {
        method: 'POST',
        body: JSON.stringify({
          briefTitle: analysis.brief.title,
          domain: analysis.domain,
          exclusions,
          questions: cardQuestions,
          ttlDays: 7,
        }),
      }),
      resolveStore
    );
    const created = (await createRes.json()) as { token: string };

    // Step 2: Remote client fetches card & selects recommendations
    const cardRes = await handleGetCardRequest(created.token, resolveStore);
    const card = (await cardRes.json()) as SharedCardPublicRecord;
    expect(card.exclusions).toEqual(['blog', 'WordPress']);

    const answers = card.questions.map((q) => ({
      questionId: q.id,
      decisionKey: q.decisionKey,
      briefFieldKey: q.briefFieldKey,
      topic: q.topic,
      selectedValue: q.options[q.options.length - 1].value,
      note: 'Approved for v1',
    }));

    await handleSubmitCardRequest(
      new Request(`https://briefready.test/api/cards/${created.token}`, {
        method: 'POST',
        body: JSON.stringify({ respondentName: 'Dr. Elena Rostova', answers }),
      }),
      created.token,
      resolveStore
    );

    // Step 3: Builder polls GET /api/cards/<token> and applies remote submission into workspace
    const pollRes = await handleGetCardRequest(created.token, resolveStore);
    const polled = (await pollRes.json()) as SharedCardPublicRecord;
    expect(polled.status).toBe('signed');
    expect(polled.submission).toBeDefined();

    const { updatedBrief, updatedChecklist, resolvedKeys } = applyClientSubmission(
      analysis.brief,
      analysis.checklist,
      polled.submission!
    );
    expect(resolvedKeys).toEqual(card.questions.map((q) => q.decisionKey));
    expect(updatedChecklist.some((c) => c.source === 'client_card' && c.status === 'Confirmed')).toBe(true);

    const signedResolutions = Object.fromEntries(
      polled.submission!.answers.map((a) => [
        a.decisionKey,
        { value: `${a.selectedValue} (${a.note})`, signedOffBy: polled.submission!.respondentName },
      ])
    );
    const syncedState = mergeSignedOffState(
      analysis.findings,
      analysis.decisions,
      updatedBrief,
      signedResolutions
    );
    expect(syncedState.decisions.every((d) => d.status === 'Confirmed')).toBe(true);
    expect(syncedState.openBlockers.length).toBe(0);

    // Step 4: Locked Baseline v1 catches a follow-up re-introducing excluded WordPress
    const lockedBaseline: BaselineSnapshot = {
      id: 'v1-async-test',
      lockedAt: polled.submission!.submittedAt,
      respondentName: polled.submission!.respondentName,
      shareToken: created.token,
      domain: analysis.domain,
      rawRequest: analysis.rawRequest,
      brief: updatedBrief,
      confirmedStatements: ['5-page marketing website', 'book appointments via Calendly'],
      excludedStatements: exclusions,
      decisionsSettled: syncedState.decisions.length,
    };

    const creepDiff = diffAgainstBaseline(
      lockedBaseline,
      'Hey, can we also add Apple Pay and build the blog in WordPress?'
    );
    expect(creepDiff.materialCount).toBeGreaterThanOrEqual(2);
    expect(
      creepDiff.items.some((i) => i.phrase === 'WordPress' && i.tierLabel === 'Previously Excluded')
    ).toBe(true);
  });

  it('10. formats channel share link invite bundle for Gmail/WhatsApp/SMS cleanly', () => {
    const bundle = buildShareLinkInviteBundle(
      'https://briefready-opal.vercel.app/card/abc12345',
      'Dental Clinic Site',
      2,
      ['blog', 'WordPress'],
      { sender: 'Maya Lin <maya@brightpathclinic.org>', subject: 'Website inquiry' }
    );
    expect(bundle.recipientEmail).toBe('maya@brightpathclinic.org');
    expect(bundle.emailBody).toContain('Hi Maya,');
    expect(bundle.emailBody).toContain('https://briefready-opal.vercel.app/card/abc12345');
    expect(bundle.emailBody).toContain('blog, WordPress');
    expect(bundle.smsBody).toContain('https://briefready-opal.vercel.app/card/abc12345');
  });
});
