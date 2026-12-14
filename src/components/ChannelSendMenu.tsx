import React, { useState } from 'react';
import {
  ChevronDown,
  Copy,
  Eye,
  ExternalLink,
  Mail,
  MessageCircle,
  MessageSquare,
  Send,
} from 'lucide-react';
import type { ChannelMessageBundle, ExportChannel } from '../engine/exporters';
import { usePopoverMenu } from '../hooks/usePopoverMenu';
import { copyToClipboard, dispatchChannelExport } from '../utils/browser';
import { type MessageFormatMode, SendMessagePreviewModal } from './SendMessagePreviewModal';

interface ChannelSendMenuProps {
  label?: string;
  buttonClassName?: string;
  bundle: ChannelMessageBundle;
  openTbcCount?: number;
  disabled?: boolean;
  onNotify: (msg: string) => void;
}

const EMAIL_CHANNELS: Array<{ id: ExportChannel; label: string; hint: string }> = [
  { id: 'gmail', label: 'Gmail', hint: 'Opens web compose draft' },
  { id: 'outlook_live', label: 'Outlook (Personal)', hint: 'outlook.live.com compose' },
  { id: 'outlook_office', label: 'Outlook (Work / 365)', hint: 'outlook.office.com compose' },
  { id: 'mailto', label: 'Mail App (mailto:)', hint: 'OS default mail client' },
];

export const ChannelSendMenu: React.FC<ChannelSendMenuProps> = ({
  label = 'Send',
  buttonClassName = 'btn btn-sm btn-emerald',
  bundle,
  openTbcCount = 0,
  disabled = false,
  onNotify,
}) => {
  const { open, setOpen, alignRight, openUpward, wrapRef, triggerRef, toggle } = usePopoverMenu();
  const [previewState, setPreviewState] = useState<{
    open: boolean;
    format: MessageFormatMode;
    blockedLabel: string | null;
  }>({ open: false, format: 'email', blockedLabel: null });

  const openPreview = (format: MessageFormatMode = 'email', blockedLabel: string | null = null) => {
    setOpen(false);
    setPreviewState({ open: true, format, blockedLabel });
  };

  const handleChannelClick = (channel: ExportChannel) => {
    setOpen(false);
    void dispatchChannelExport(channel, bundle).then((result) => {
      onNotify(result.message);
      if (result.blocked) {
        const format: MessageFormatMode =
          channel === 'whatsapp' ? 'whatsapp' : channel === 'sms' ? 'sms' : 'email';
        setPreviewState({ open: true, format, blockedLabel: result.channelLabel });
      }
    });
  };

  const handleCopyPlain = () => {
    setOpen(false);
    void copyToClipboard(bundle.emailBody)
      .then(() => onNotify('Copied clean client-ready message'))
      .catch(() => onNotify('Copy failed — please select and copy manually'));
  };

  return (
    <div ref={wrapRef} className="send-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
      >
        <Send size={12} />
        <span>{label}</span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div
          className={`send-menu-popover ${alignRight ? 'is-right' : 'is-left'} ${openUpward ? 'is-up' : ''}`}
          role="menu"
          aria-label={`${label} channels`}
        >
          {openTbcCount > 0 && (
            <div className="send-menu-note">
              {openTbcCount} unsettled {openTbcCount === 1 ? 'item still needs confirmation' : 'items still need confirmation'}
            </div>
          )}

          {bundle.recipientEmail && (
            <div className="send-menu-recipient">To: {bundle.recipientEmail}</div>
          )}

          <button
            type="button"
            role="menuitem"
            className="send-menu-item is-preview"
            onClick={() => openPreview('email', null)}
          >
            <Eye size={13} />
            <div className="send-menu-item-text">
              <span>Preview &amp; Edit Message</span>
              <span className="send-menu-hint">Check recipient, subject &amp; text</span>
            </div>
          </button>

          <div className="send-menu-sep" role="separator" />
          <div className="send-menu-section">Email</div>
          {EMAIL_CHANNELS.map((ch) => (
            <button
              key={ch.id}
              type="button"
              role="menuitem"
              className="send-menu-item"
              onClick={() => handleChannelClick(ch.id)}
            >
              <Mail size={13} />
              <div className="send-menu-item-text">
                <span>{ch.label}</span>
                <span className="send-menu-hint">{ch.hint}</span>
              </div>
              <ExternalLink size={11} style={{ marginLeft: 'auto', opacity: 0.55 }} />
            </button>
          ))}

          <div className="send-menu-sep" role="separator" />
          <div className="send-menu-section">Messaging</div>

          <button
            type="button"
            role="menuitem"
            className="send-menu-item"
            onClick={() => handleChannelClick('whatsapp')}
          >
            <MessageCircle size={13} />
            <div className="send-menu-item-text">
              <span>WhatsApp</span>
              <span className="send-menu-hint">Clean *bold* chat summary</span>
            </div>
            <ExternalLink size={11} style={{ marginLeft: 'auto', opacity: 0.55 }} />
          </button>

          <button
            type="button"
            role="menuitem"
            className="send-menu-item"
            onClick={() => handleChannelClick('sms')}
          >
            <MessageSquare size={13} />
            <div className="send-menu-item-text">
              <span>Message / SMS</span>
              <span className="send-menu-hint">Compact summary + copy</span>
            </div>
            <ExternalLink size={11} style={{ marginLeft: 'auto', opacity: 0.55 }} />
          </button>

          <div className="send-menu-sep" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="send-menu-item"
            onClick={handleCopyPlain}
          >
            <Copy size={13} />
            <div className="send-menu-item-text">
              <span>Copy Clean Text</span>
              <span className="send-menu-hint">Client-ready, no Markdown</span>
            </div>
          </button>
        </div>
      )}

      <SendMessagePreviewModal
        open={previewState.open}
        title={label === 'Send Brief' ? 'Preview & Send Brief' : `Preview & ${label}`}
        bundle={bundle}
        initialFormat={previewState.format}
        blockedChannelLabel={previewState.blockedLabel}
        onClose={() => setPreviewState((prev) => ({ ...prev, open: false }))}
        onNotify={onNotify}
      />
    </div>
  );
};
