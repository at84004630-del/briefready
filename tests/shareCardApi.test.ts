import { describe, expect, it } from 'vitest';
import {
  extractTokenFromUrl,
  handleCreateCardRequest,
  handleGetCardRequest,
  handleRevokeCardRequest,
  handleSubmitCardRequest,
} from '../api/_lib/cardHandler';
import { createMemoryCardStore } from '../api/_lib/cardStore';
import { buildDecisionCardQuestions } from '../src/engine/briefBuilder';
import { analyzeProjectRequest } from '../src/engine/analyzer';
import { buildShareLinkInviteBundle } from '../src/engine/exporters';

describe('Hosted Shareable Client Card API & lifecycle', () => {
  it('creates a sanitized card without leaking emails/phones, allows remote sign-off once, and blocks tampering/double-submit', async () => {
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
    const signedBody = (await submitRes.json()) as {
      ok: boolean;
      status: string;
      submission: { respondentName: string; submittedAt: string };
    };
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

  it('requires manageSecret to revoke pending card and blocks revoked access with 410', async () => {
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

  it('formats channel share link invite bundle for Gmail/WhatsApp/SMS cleanly', () => {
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
