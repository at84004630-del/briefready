import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Mail, MessageCircle, MessageSquare, X } from 'lucide-react';
import {
  buildChannelComposeUrl,
  type ChannelMessageBundle,
  type ExportChannel,
} from '../engine/exporters';
import { copyToClipboard, isPointerOutsideElement } from '../utils/browser';

export type MessageFormatMode = 'email' | 'whatsapp' | 'sms';

interface SendMessagePreviewModalProps {
  open: boolean;
  title?: string;
  bundle: ChannelMessageBundle;
  initialFormat?: MessageFormatMode;
  blockedChannelLabel?: string | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const FORMAT_TABS: Array<{ id: MessageFormatMode; label: string }> = [
  { id: 'email', label: 'Email' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'sms', label: 'Message / SMS' },
];

const DIRECT_EMAIL_LINKS: Array<{ id: ExportChannel; label: string; externalTab: boolean }> = [
  { id: 'gmail', label: 'Open Gmail', externalTab: true },
  { id: 'outlook_live', label: 'Outlook', externalTab: true },
  { id: 'outlook_office', label: 'Outlook 365', externalTab: true },
  { id: 'mailto', label: 'Mail App', externalTab: false },
];

/**
 * Interactive preview & direct-launch modal for outgoing briefs, questions, and replies.
 * Uses native anchor links so users can edit To/Subject/Body or send even when popups are blocked.
 */
export const SendMessagePreviewModal: React.FC<SendMessagePreviewModalProps> = ({
  open,
  title = 'Preview & Send Message',
  bundle,
  initialFormat = 'email',
  blockedChannelLabel = null,
  onClose,
  onNotify,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const prevOpenRef = useRef(false);
  const [format, setFormat] = useState<MessageFormatMode>(initialFormat);
  const [recipientEmail, setRecipientEmail] = useState(bundle.recipientEmail);
  const [subject, setSubject] = useState(bundle.subject);
  const [emailBody, setEmailBody] = useState(bundle.emailBody);
  const [chatBody, setChatBody] = useState(bundle.chatBody);
  const [smsBody, setSmsBody] = useState(bundle.smsBody);
  const [copiedFlag, setCopiedFlag] = useState<'body' | 'all' | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !prevOpenRef.current) {
      setFormat(initialFormat);
      setRecipientEmail(bundle.recipientEmail);
      setSubject(bundle.subject);
      setEmailBody(bundle.emailBody);
      setChatBody(bundle.chatBody);
      setSmsBody(bundle.smsBody);
      setCopiedFlag(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (!open && prevOpenRef.current && dialog.open) {
      dialog.close();
    }
    prevOpenRef.current = open;
  }, [open, initialFormat, bundle]);

  const liveBundle = useMemo<ChannelMessageBundle>(
    () => ({
      recipientEmail: recipientEmail.trim(),
      subject: subject.trim() || bundle.subject,
      emailBody,
      chatBody,
      smsBody,
    }),
    [recipientEmail, subject, emailBody, chatBody, smsBody, bundle.subject]
  );

  const activeText =
    format === 'whatsapp' ? chatBody : format === 'sms' ? smsBody : emailBody;

  const updateActiveText = (next: string) => {
    if (format === 'whatsapp') {
      setChatBody(next);
    } else if (format === 'sms') {
      setSmsBody(next);
    } else {
      setEmailBody(next);
    }
  };

  const handleCopy = (includeHeaders: boolean) => {
    const text =
      includeHeaders && format === 'email'
        ? [
            liveBundle.recipientEmail ? `To: ${liveBundle.recipientEmail}` : '',
            `Subject: ${liveBundle.subject}`,
            '',
            emailBody,
          ]
            .filter((line, idx) => idx > 0 || Boolean(line))
            .join('\n')
        : activeText;

    void copyToClipboard(text)
      .then(() => {
        setCopiedFlag(includeHeaders ? 'all' : 'body');
        onNotify(includeHeaders ? 'Copied recipient, subject, and message' : 'Copied message to clipboard');
        window.setTimeout(() => setCopiedFlag(null), 1600);
      })
      .catch(() => onNotify('Copy failed — please select and copy the text below'));
  };

  const handleLinkClick = (channelLabel: string) => {
    void copyToClipboard(activeText).catch(() => {});
    onNotify(`Opening ${channelLabel} (full message copied as backup)`);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <dialog
      ref={dialogRef}
      className="editorial-dialog send-preview-dialog"
      aria-labelledby="send-preview-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (dialogRef.current && isPointerOutsideElement(e, dialogRef.current)) {
          onClose();
        }
      }}
    >
      <div className="dialog-head">
        <div>
          <h2 id="send-preview-title" className="dialog-title">
            {title}
          </h2>
          <p className="muted-caption" style={{ margin: '0.12rem 0 0' }}>
            Review, customize, copy, or open directly in your email or messaging app.
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <div className="dialog-body">
        {blockedChannelLabel && (
          <div className="verdict-callout is-risky" style={{ marginBottom: 0 }}>
            <strong style={{ fontSize: '0.82rem' }}>
              Your browser blocked opening {blockedChannelLabel} automatically.
            </strong>
            <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', marginTop: '0.18rem' }}>
              Your full message is ready below — click Copy Message or use a direct link button.
            </div>
          </div>
        )}

        <div className="filter-pills" role="tablist" aria-label="Message format">
          {FORMAT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={format === tab.id}
              className={`filter-pill ${format === tab.id ? 'active' : ''}`}
              onClick={() => setFormat(tab.id)}
            >
              {tab.id === 'email' && <Mail size={12} />}
              {tab.id === 'whatsapp' && <MessageCircle size={12} />}
              {tab.id === 'sms' && <MessageSquare size={12} />}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {format === 'email' && (
          <div className="send-preview-meta-grid">
            <div>
              <label htmlFor="send-preview-to" className="doc-label">
                To (Client Email)
              </label>
              <input
                id="send-preview-to"
                type="email"
                className="field-input"
                style={{ width: '100%', marginTop: '0.25rem' }}
                placeholder="client@company.com"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="send-preview-subject" className="doc-label">
                Subject
              </label>
              <input
                id="send-preview-subject"
                type="text"
                className="field-input"
                style={{ width: '100%', marginTop: '0.25rem' }}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
          </div>
        )}

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
            <label htmlFor="send-preview-body" className="doc-label">
              {format === 'email'
                ? 'Email Message'
                : format === 'whatsapp'
                  ? 'WhatsApp Message (*bold*)'
                  : 'Compact SMS Summary'}
            </label>
            <span className="muted-caption">{activeText.length} characters</span>
          </div>
          <textarea
            id="send-preview-body"
            className="reply-editor-textarea"
            rows={10}
            style={{ minHeight: '220px' }}
            value={activeText}
            onChange={(e) => updateActiveText(e.target.value)}
          />
        </div>
      </div>

      <div className="dialog-foot">
        <div style={{ display: 'flex', gap: '0.38rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => handleCopy(false)}>
            {copiedFlag === 'body' ? <Check size={12} /> : <Copy size={12} />}
            {copiedFlag === 'body' ? 'Copied!' : 'Copy Message'}
          </button>
          {format === 'email' && (
            <button type="button" className="btn btn-sm" onClick={() => handleCopy(true)}>
              {copiedFlag === 'all' ? <Check size={12} /> : <Copy size={12} />}
              {copiedFlag === 'all' ? 'Copied All!' : 'Copy Subject + Message'}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.38rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {format === 'email' &&
            DIRECT_EMAIL_LINKS.map((item) => {
              const compose = buildChannelComposeUrl(item.id, liveBundle);
              return (
                <a
                  key={item.id}
                  href={compose.url}
                  target={item.externalTab ? '_blank' : undefined}
                  rel={item.externalTab ? 'noopener noreferrer' : undefined}
                  className="btn btn-sm btn-emerald"
                  onClick={() => handleLinkClick(item.label)}
                >
                  <span>{item.label}</span>
                  <ExternalLink size={11} />
                </a>
              );
            })}

          {format === 'whatsapp' && (
            <a
              href={buildChannelComposeUrl('whatsapp', liveBundle).url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-emerald"
              onClick={() => handleLinkClick('WhatsApp')}
            >
              <span>Open WhatsApp</span>
              <ExternalLink size={11} />
            </a>
          )}

          {format === 'sms' && (
            <a
              href={buildChannelComposeUrl('sms', liveBundle).url}
              className="btn btn-sm btn-emerald"
              onClick={() => handleLinkClick('Messages')}
            >
              <span>Open Messages</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>
    </dialog>,
    document.body
  );
};
