import type React from 'react';
import {
  buildChannelComposeUrl,
  type ChannelMessageBundle,
  type ExportChannel,
} from '../engine/exporters';

export function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }

  return new Promise((resolve, reject) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function isPointerOutsideElement(
  event: React.PointerEvent<HTMLElement>,
  element: HTMLElement
): boolean {
  const rect = element.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

const CHANNEL_DISPLAY_NAMES: Record<ExportChannel, string> = {
  gmail: 'Gmail',
  outlook_live: 'Outlook',
  outlook_office: 'Outlook 365',
  whatsapp: 'WhatsApp',
  sms: 'Messages',
  mailto: 'Mail App',
};

export async function dispatchChannelExport(
  channel: ExportChannel,
  bundle: ChannelMessageBundle
): Promise<string> {
  const { url, truncated, fullText } = buildChannelComposeUrl(channel, bundle);
  const name = CHANNEL_DISPLAY_NAMES[channel];

  if (channel === 'sms') {
    void copyToClipboard(fullText).catch(() => {});
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: bundle.subject, text: fullText });
        return 'Opened Share / Messages (summary also copied)';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'Message summary copied to clipboard';
        }
      }
    }
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.click();
    return 'Copied summary & launched Messages (paste if blank)';
  }

  if (truncated) {
    void copyToClipboard(fullText).catch(() => {});
  }

  if (channel === 'mailto') {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.click();
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return truncated
    ? `Opened ${name} — full text copied to clipboard (press Ctrl+V)`
    : `Opened ${name} compose draft`;
}
