import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  FileUp,
  Send,
  Shield,
  Sparkles,
  Webhook,
  X,
} from 'lucide-react';
import type { SourceChannel } from '../engine/types';
import { parseInboundPayload, readTextUpload, redactLocalPii } from '../engine/sanitizer';
import { isWorkspaceSnapshotJson } from '../engine/snapshot';
import type { HybridConfig } from '../engine/hybridClient';
import { useModalDialog } from '../hooks/useModalDialog';

interface WebhookFeedbackState {
  tone: 'ok' | 'error';
  message: string;
  checkedAtIso: string;
}

interface ImportModalProps {
  open: boolean;
  initialTab?: 'import' | 'advanced';
  hybridConfig: HybridConfig;
  webhookUrl: string;
  webhookAuthToken?: string;
  linearTeamId?: string;
  webhookBusy?: boolean;
  webhookFeedback?: WebhookFeedbackState | null;
  onClose: () => void;
  onImportText: (
    cleanedText: string,
    rawText: string,
    channel: SourceChannel,
    sender?: string,
    subject?: string
  ) => void;
  onImportSnapshot?: (
    jsonText: string
  ) => { ok: true; shareSecretStripped: boolean } | { ok: false; error: string };
  onSaveIntegrations: (
    hybrid: HybridConfig,
    webhookUrl: string,
    webhookAuthToken?: string,
    linearTeamId?: string
  ) => void;
  onTestWebhook?: (
    targetUrl: string,
    authToken?: string,
    linearTeamId?: string
  ) => Promise<void>;
}

const SAMPLE_SLACK_JSON = JSON.stringify(
  {
    user_name: 'jordan_founder',
    channel_name: 'new-client-leads',
    text: 'Hey team, can we build a sleek SaaS client portal with Google SSO and Stripe checkout before the trade show next Friday? Budget is tight, maybe under $1,200. Do NOT use WordPress.',
  },
  null,
  2
);

const SAMPLE_EML = `From: Maya Lin <maya@brightpathclinic.org>
Subject: Clinic website redesign inquiry

Hi! We need a 5-page marketing website for our dental clinic by April 18, 2026. Pages needed: Home, Services, Our Dentists, Pricing, and Contact. Patients should be able to book appointments via Calendly and submit an insurance inquiry form. Do NOT include a blog. Our office manager will write all copy by March 25. Keep the design clean. Built in React, under $4,500, mobile responsive.

Best regards,
Maya Lin
BrightPath Dental | +1-415-555-0148

On Mon, Nov 30, Agency wrote:
> We specialize in WordPress and Shopify e-commerce retainers!`;

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  initialTab = 'import',
  hybridConfig,
  webhookUrl,
  webhookAuthToken = '',
  linearTeamId = '',
  webhookBusy = false,
  webhookFeedback = null,
  onClose,
  onImportText,
  onImportSnapshot,
  onSaveIntegrations,
  onTestWebhook,
}) => {
  const { dialogRef, handlePointerDown, handlePointerUp } = useModalDialog(open, onClose);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [modalTab, setModalTab] = useState<'import' | 'advanced'>(initialTab);
  const [channel, setChannel] = useState<SourceChannel>('email_eml');
  const [payloadText, setPayloadText] = useState<string>('');
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isReadingFile, setIsReadingFile] = useState<boolean>(false);
  const [aiEnabled, setAiEnabled] = useState<boolean>(hybridConfig.enabled);
  const [proxyUrl, setProxyUrl] = useState<string>(hybridConfig.proxyUrl ?? '');
  const [apiKey, setApiKey] = useState<string>(hybridConfig.apiKey ?? '');
  const [model, setModel] = useState<HybridConfig['model']>(hybridConfig.model ?? 'balanced');
  const [outWebhook, setOutWebhook] = useState<string>(webhookUrl);
  const [whAuthToken, setWhAuthToken] = useState<string>(webhookAuthToken);
  const [whLinearTeam, setWhLinearTeam] = useState<string>(linearTeamId);

  useEffect(() => {
    if (!open) {
      setModalTab(initialTab);
      setPayloadText('');
      setSelectedFileName(null);
      setFileError(null);
    } else {
      setModalTab(initialTab);
      setAiEnabled(hybridConfig.enabled);
      setProxyUrl(hybridConfig.proxyUrl ?? '');
      setApiKey(hybridConfig.apiKey ?? '');
      setModel(hybridConfig.model ?? 'balanced');
      setOutWebhook(webhookUrl);
      setWhAuthToken(webhookAuthToken);
      setWhLinearTeam(linearTeamId);
    }
  }, [open, initialTab, hybridConfig, webhookUrl, webhookAuthToken, linearTeamId]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file) return;

    setIsReadingFile(true);
    setFileError(null);
    try {
      const result = await readTextUpload(file);
      if (!result.ok) {
        setSelectedFileName(null);
        setFileError(result.error);
        return;
      }

      if (isWorkspaceSnapshotJson(result.text) && onImportSnapshot) {
        const restored = onImportSnapshot(result.text);
        if (!restored.ok) {
          setSelectedFileName(null);
          setFileError(restored.error);
          return;
        }
        onClose();
        return;
      }

      const env = parseInboundPayload(result.text, result.channel, file.name);
      if (!env.cleanedText.trim()) {
        setSelectedFileName(null);
        setFileError(`No readable client request found inside "${file.name}".`);
        return;
      }

      onImportText(
        env.cleanedText,
        result.text,
        result.channel,
        env.sender,
        env.subject
      );
      onClose();
    } finally {
      setIsReadingFile(false);
      inputEl.value = '';
    }
  };

  const isSnapshotPayload = isWorkspaceSnapshotJson(payloadText);
  const previewEnvelope = parseInboundPayload(payloadText, channel, selectedFileName ?? undefined);
  const piiPreview = redactLocalPii(previewEnvelope.cleanedText);
  const hasCleanedContent = isSnapshotPayload || previewEnvelope.cleanedText.trim().length > 0;

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveIntegrations(
      { enabled: aiEnabled, proxyUrl: proxyUrl.trim(), apiKey: apiKey.trim(), model },
      outWebhook.trim(),
      whAuthToken.trim(),
      whLinearTeam.trim()
    );
    if (modalTab === 'import') {
      if (isSnapshotPayload && onImportSnapshot) {
        const restored = onImportSnapshot(payloadText);
        if (!restored.ok) {
          setFileError(restored.error);
          return;
        }
        onClose();
        return;
      }
      if (!hasCleanedContent) {
        setFileError('Paste a message, snapshot JSON, or choose a file before importing.');
        return;
      }
      onImportText(
        previewEnvelope.cleanedText,
        payloadText,
        channel,
        previewEnvelope.sender,
        previewEnvelope.subject
      );
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="editorial-dialog"
      aria-labelledby="import-dialog-title"
      onClose={onClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div className="dialog-head">
        <div>
          <h1 id="import-dialog-title" className="dialog-title">
            {modalTab === 'import' ? 'Import Email, Slack, or Transcript' : 'Optional AI & Webhook Connections'}
          </h1>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
            {modalTab === 'import'
              ? 'Old reply threads and signatures are removed automatically.'
              : 'Works 100% offline by default — connect Gemini or a Webhook only if needed.'}
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close modal">
          <X size={16} />
        </button>
      </div>

      {/* Clean 2-Tab Switcher inside Modal */}
      <div className="tabs-nav" style={{ paddingTop: '0.3rem', background: 'var(--surface)' }}>
        <button
          type="button"
          className={`tab-btn ${modalTab === 'import' ? 'active' : ''}`}
          onClick={() => setModalTab('import')}
        >
          Import File / Message
        </button>
        <button
          type="button"
          className={`tab-btn ${modalTab === 'advanced' ? 'active' : ''}`}
          onClick={() => setModalTab('advanced')}
        >
          AI &amp; Webhooks (Optional)
        </button>
      </div>

      <form onSubmit={handleImportSubmit} style={{ display: 'contents' }}>
        <div className="dialog-body">
          {modalTab === 'import' ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <label htmlFor="inbound-channel-select" style={{ fontSize: '0.79rem', fontWeight: 600 }}>
                    Format:
                  </label>
                  <select
                    id="inbound-channel-select"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as SourceChannel)}
                    style={{ border: '1px solid var(--border-strong)', borderRadius: 999, padding: '0.24rem 0.65rem', fontSize: '0.79rem', background: 'var(--surface)' }}
                  >
                    <option value="email_eml">Email (.eml)</option>
                    <option value="manual">Document / Text (.pdf, .docx, .txt)</option>
                    <option value="slack_webhook">Slack / JSON</option>
                    <option value="transcript">Call Transcript (.vtt / .srt)</option>
                  </select>

                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={isReadingFile}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <FileUp size={13} /> {isReadingFile ? 'Reading...' : 'Choose File'}
                  </button>
                  <input
                    ref={fileInputRef}
                    id="inbound-file-upload"
                    type="file"
                    accept=".pdf,.docx,.doc,.eml,.txt,.md,.vtt,.srt,.json,.briefready.json,.html,.htm,.rtf,.csv"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                    aria-hidden="true"
                    tabIndex={-1}
                  />
                </div>

                <div style={{ display: 'flex', gap: '0.35rem' }}>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                      setChannel('email_eml');
                      setPayloadText(SAMPLE_EML);
                      setSelectedFileName(null);
                      setFileError(null);
                    }}
                  >
                    Sample Email
                  </button>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                      setChannel('slack_webhook');
                      setPayloadText(SAMPLE_SLACK_JSON);
                      setSelectedFileName(null);
                      setFileError(null);
                    }}
                  >
                    Sample Slack
                  </button>
                </div>
              </div>

              {fileError && (
                <div
                  className="hygiene-note"
                  role="alert"
                  style={{
                    color: 'var(--rose-text)',
                    background: 'var(--rose-bg)',
                    borderColor: 'var(--rose-border)',
                    marginBottom: '0.55rem',
                  }}
                >
                  <AlertCircle size={13} />
                  <span>{fileError}</span>
                </div>
              )}

              <label htmlFor="inbound-payload-textarea" className="visually-hidden">
                Paste email or file contents
              </label>
              <textarea
                id="inbound-payload-textarea"
                className="request-textarea"
                style={{ minHeight: 160 }}
                placeholder="Paste a client email, Slack JSON, .vtt transcript, or .briefready.json snapshot — or click Choose File above..."
                value={payloadText}
                onChange={(e) => {
                  setPayloadText(e.target.value);
                  setFileError(null);
                }}
              />

              {isSnapshotPayload ? (
                <div className="hygiene-note" style={{ color: 'var(--emerald)', background: 'var(--emerald-soft)' }}>
                  <CheckCircle2 size={13} />
                  <span>
                    Detected portable BriefReady workspace snapshot (.briefready.json) — ready to restore draft, signed fields &amp; Baseline v1.
                  </span>
                </div>
              ) : (
                previewEnvelope.strippedNotes.length > 0 &&
                payloadText.trim() && (
                  <div className="hygiene-note">
                    <Shield size={13} />
                    <span>{previewEnvelope.strippedNotes.join(' · ')}</span>
                  </div>
                )
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="doc-block" style={{ paddingTop: 0 }}>
                <div className="doc-block-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.86rem' }}>
                    <Sparkles size={15} color="var(--cobalt)" />
                    Keyless Hosted AI + Quote Gate
                  </span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                    <input
                      id="hybrid-ai-toggle"
                      type="checkbox"
                      checked={aiEnabled}
                      onChange={(e) => setAiEnabled(e.target.checked)}
                    />
                    Enable AI Pass
                  </label>
                </div>
                <p style={{ margin: '0.2rem 0 0.65rem', fontSize: '0.79rem', color: 'var(--ink-secondary)' }}>
                  No API key needed—uses BriefReady&rsquo;s rate-limited Groq/Gemini relay (<code>/api/analyze-hybrid</code>). Emails, phones, and secrets stay masked locally (<code>[EMAIL_1]</code>, <code>[PHONE_1]</code>, <code>[SECRET_1]</code>), and every AI claim without a verbatim client quote is automatically rejected.
                </p>

                {piiPreview.redactions.length > 0 && (
                  <div className="hygiene-note" style={{ color: 'var(--amber-text)', marginBottom: '0.6rem' }}>
                    <Shield size={13} />
                    <span>
                      PII shield active: {piiPreview.redactions.map((r) => r.token).join(', ')} will be masked automatically.
                    </span>
                  </div>
                )}

                <div>
                  <label htmlFor="hybrid-model-select" className="doc-label" style={{ display: 'block', marginBottom: '0.2rem' }}>
                    Model Preset
                  </label>
                  <select
                    id="hybrid-model-select"
                    value={model}
                    onChange={(e) => setModel(e.target.value as HybridConfig['model'])}
                    className="field-input"
                    style={{ width: '100%' }}
                  >
                    <option value="balanced">Balanced — Gemini 2.5 Flash (Groq failover)</option>
                    <option value="complex">Complex RFPs — Gemini 2.5 Pro (GPT-OSS 120B)</option>
                    <option value="fast">Ultra-Fast — Gemini 3.5 Flash Lite</option>
                    <option value="groq">Groq Speed — GPT-OSS 20B (Gemini failover)</option>
                    <option value="groq-120b">Groq Reasoning — GPT-OSS 120B</option>
                  </select>
                </div>

                <details style={{ marginTop: '0.65rem' }}>
                  <summary style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-muted)', cursor: 'pointer' }}>
                    Advanced: Bring your own Gemini key or custom proxy
                  </summary>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.55rem', marginTop: '0.5rem' }}>
                    <div>
                      <label htmlFor="hybrid-proxy-input" className="doc-label" style={{ display: 'block', marginBottom: '0.2rem' }}>
                        Custom Proxy URL
                      </label>
                      <input
                        id="hybrid-proxy-input"
                        type="url"
                        placeholder="https://your-proxy/api/analyze"
                        value={proxyUrl}
                        onChange={(e) => setProxyUrl(e.target.value)}
                        className="field-input"
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div>
                      <label htmlFor="hybrid-key-input" className="doc-label" style={{ display: 'block', marginBottom: '0.2rem' }}>
                        Session API Key
                      </label>
                      <input
                        id="hybrid-key-input"
                        type="password"
                        placeholder="Memory-only Gemini key"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        className="field-input"
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>
                </details>
              </div>

              <div className="doc-block" style={{ marginBottom: 0 }}>
                <div className="doc-block-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700, fontSize: '0.86rem' }}>
                    <Webhook size={15} color="var(--emerald)" />
                    Zero-CORS Webhook Relay
                  </span>
                  <span className="sheet-pill-muted">Slack · Zapier · n8n · Linear</span>
                </div>
                <p style={{ margin: '0.15rem 0 0.55rem', fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
                  Pushes confirmed requirements, TBC risks, and open questions via <code>/api/webhook-push</code>—zero browser CORS errors.
                </p>

                <label htmlFor="outbound-webhook-url" className="visually-hidden">
                  Webhook URL
                </label>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    id="outbound-webhook-url"
                    type="url"
                    placeholder="https://hooks.slack.com/services/... or https://hooks.zapier.com/..."
                    value={outWebhook}
                    onChange={(e) => setOutWebhook(e.target.value)}
                    className="field-input"
                    style={{ flex: 1, minWidth: 220 }}
                  />
                  {onTestWebhook && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={webhookBusy || !outWebhook.trim()}
                      onClick={() => void onTestWebhook(outWebhook, whAuthToken, whLinearTeam)}
                    >
                      <Send size={12} /> {webhookBusy ? 'Sending...' : 'Test Relay'}
                    </button>
                  )}
                </div>

                {webhookFeedback && (
                  <div
                    role="status"
                    className={`share-status-callout ${webhookFeedback.tone === 'error' ? 'is-error' : ''}`}
                    style={
                      webhookFeedback.tone === 'ok'
                        ? {
                            background: 'var(--emerald-soft)',
                            borderColor: 'var(--emerald-border)',
                            color: 'var(--emerald)',
                          }
                        : undefined
                    }
                  >
                    <div className="share-status-callout-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        {webhookFeedback.tone === 'ok' ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
                        {webhookFeedback.tone === 'ok' ? 'Webhook Delivered' : 'Webhook Relay Error'}
                      </span>
                      <span style={{ fontSize: '0.71rem', opacity: 0.8 }}>
                        {new Date(webhookFeedback.checkedAtIso).toLocaleTimeString()}
                      </span>
                    </div>
                    <div>{webhookFeedback.message}</div>
                  </div>
                )}

                <details style={{ marginTop: '0.6rem' }}>
                  <summary style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--ink-muted)', cursor: 'pointer' }}>
                    Optional: Linear GraphQL key or custom Bearer token (session-only)
                  </summary>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.55rem', marginTop: '0.5rem' }}>
                    <div>
                      <label htmlFor="webhook-auth-input" className="doc-label" style={{ display: 'block', marginBottom: '0.2rem' }}>
                        Authorization Header / Key
                      </label>
                      <input
                        id="webhook-auth-input"
                        type="password"
                        placeholder="Linear API key or Bearer token"
                        value={whAuthToken}
                        onChange={(e) => setWhAuthToken(e.target.value)}
                        className="field-input"
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div>
                      <label htmlFor="linear-team-input" className="doc-label" style={{ display: 'block', marginBottom: '0.2rem' }}>
                        Linear Team ID (Direct GraphQL)
                      </label>
                      <input
                        id="linear-team-input"
                        type="text"
                        placeholder="Only for api.linear.app/graphql"
                        value={whLinearTeam}
                        onChange={(e) => setWhLinearTeam(e.target.value)}
                        className="field-input"
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>
                </details>
              </div>
            </div>
          )}
        </div>

        <div className="dialog-foot">
          <span style={{ fontSize: '0.75rem', color: 'var(--ink-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
            <Cloud size={13} /> Works offline if no external API is configured
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-sm btn-emerald"
              disabled={modalTab === 'import' && !hasCleanedContent}
            >
              {modalTab === 'import'
                ? isSnapshotPayload
                  ? 'Load Project Snapshot'
                  : 'Import Message'
                : 'Save Settings'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
};
