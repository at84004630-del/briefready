import React from 'react';
import { ChevronDown, Download, FileCode, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import type { BriefDownloadFormat } from '../engine/exporters';
import { usePopoverMenu } from '../hooks/usePopoverMenu';

interface BriefDownloadMenuProps {
  disabled?: boolean;
  onSelectFormat: (format: BriefDownloadFormat) => void;
}

const DOWNLOAD_OPTIONS: Array<{
  format: BriefDownloadFormat;
  label: string;
  hint: string;
  icon: 'pdf' | 'doc' | 'txt' | 'md';
}> = [
  {
    format: 'pdf',
    label: 'PDF / Print',
    hint: 'Formatted document via Save as PDF',
    icon: 'pdf',
  },
  {
    format: 'doc',
    label: 'Word Document (.doc)',
    hint: 'Formatted for Word & Google Docs',
    icon: 'doc',
  },
  {
    format: 'txt',
    label: 'Clean Text (.txt)',
    hint: 'Readable text, no # or ** syntax',
    icon: 'txt',
  },
  {
    format: 'md',
    label: 'Markdown (.md)',
    hint: 'For Notion, GitHub, or Obsidian',
    icon: 'md',
  },
];

export const BriefDownloadMenu: React.FC<BriefDownloadMenuProps> = ({
  disabled = false,
  onSelectFormat,
}) => {
  const { open, setOpen, alignRight, openUpward, wrapRef, triggerRef, toggle } = usePopoverMenu();

  const renderIcon = (kind: 'pdf' | 'doc' | 'txt' | 'md') => {
    switch (kind) {
      case 'pdf':
        return <Printer size={13} />;
      case 'doc':
        return <FileSpreadsheet size={13} />;
      case 'txt':
        return <FileText size={13} />;
      case 'md':
        return <FileCode size={13} />;
    }
  };

  return (
    <div ref={wrapRef} className="send-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={toggle}
      >
        <Download size={12} />
        <span>Download</span>
        <ChevronDown size={12} />
      </button>

      {open && (
        <div
          className={`send-menu-popover ${alignRight ? 'is-right' : 'is-left'} ${openUpward ? 'is-up' : ''}`}
          role="menu"
          aria-label="Download Brief formats"
        >
          <div className="send-menu-section">Formatted Document</div>
          {DOWNLOAD_OPTIONS.slice(0, 2).map((opt) => (
            <button
              key={opt.format}
              type="button"
              role="menuitem"
              className="send-menu-item"
              onClick={() => {
                setOpen(false);
                onSelectFormat(opt.format);
              }}
            >
              {renderIcon(opt.icon)}
              <div className="send-menu-item-text">
                <span>{opt.label}</span>
                <span className="send-menu-hint">{opt.hint}</span>
              </div>
            </button>
          ))}

          <div className="send-menu-sep" role="separator" />
          <div className="send-menu-section">Plain &amp; Source Files</div>

          {DOWNLOAD_OPTIONS.slice(2).map((opt) => (
            <button
              key={opt.format}
              type="button"
              role="menuitem"
              className="send-menu-item"
              onClick={() => {
                setOpen(false);
                onSelectFormat(opt.format);
              }}
            >
              {renderIcon(opt.icon)}
              <div className="send-menu-item-text">
                <span>{opt.label}</span>
                <span className="send-menu-hint">{opt.hint}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
