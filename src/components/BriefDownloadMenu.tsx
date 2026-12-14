import React from 'react';
import {
  ChevronDown,
  Download,
  FileCode,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Presentation,
  Printer,
} from 'lucide-react';
import type { BriefDownloadFormat } from '../engine/exporters';
import { usePopoverMenu } from '../hooks/usePopoverMenu';

interface BriefDownloadMenuProps {
  disabled?: boolean;
  onSelectFormat: (format: BriefDownloadFormat) => void;
}

const PDF_OPTIONS: Array<{
  format: BriefDownloadFormat;
  label: string;
  hint: string;
  icon: 'pdf' | 'slides';
}> = [
  {
    format: 'brief_pdf',
    label: 'Project Brief (.pdf)',
    hint: 'Clean printable PDF document',
    icon: 'pdf',
  },
  {
    format: 'slides_studio',
    label: 'Presentation Deck (.pdf)',
    hint: 'Edit 16:9 visual slides, then save',
    icon: 'slides',
  },
];

const OFFICE_OPTIONS: Array<{
  format: BriefDownloadFormat;
  label: string;
  hint: string;
  icon: 'doc' | 'print';
}> = [
  {
    format: 'doc',
    label: 'Word Document (.doc)',
    hint: 'Editable file for Word & Google Docs',
    icon: 'doc',
  },
  {
    format: 'print',
    label: 'Print Version',
    hint: 'Open print dialog or Save as PDF',
    icon: 'print',
  },
];

const SOURCE_OPTIONS: Array<{
  format: BriefDownloadFormat;
  label: string;
  hint: string;
  icon: 'txt' | 'md' | 'snapshot';
}> = [
  {
    format: 'txt',
    label: 'Plain Text (.txt)',
    hint: 'Simple text with no special symbols',
    icon: 'txt',
  },
  {
    format: 'md',
    label: 'Markdown (.md)',
    hint: 'For Notion or Docs tools',
    icon: 'md',
  },
  {
    format: 'snapshot',
    label: 'Saved Project Backup (.briefready.json)',
    hint: 'Save your notes, checklist & agreed plan to reopen anywhere',
    icon: 'snapshot',
  },
];

export const BriefDownloadMenu: React.FC<BriefDownloadMenuProps> = ({
  disabled = false,
  onSelectFormat,
}) => {
  const { open, setOpen, alignRight, openUpward, wrapRef, triggerRef, toggle } = usePopoverMenu();

  const renderIcon = (kind: 'pdf' | 'slides' | 'doc' | 'print' | 'txt' | 'md' | 'snapshot') => {
    switch (kind) {
      case 'pdf':
        return <Download size={13} />;
      case 'slides':
        return <Presentation size={13} />;
      case 'doc':
        return <FileSpreadsheet size={13} />;
      case 'print':
        return <Printer size={13} />;
      case 'txt':
        return <FileText size={13} />;
      case 'md':
        return <FileCode size={13} />;
      case 'snapshot':
        return <FolderArchive size={13} />;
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
          <div className="send-menu-section">PDF &amp; Slides</div>
          {PDF_OPTIONS.map((opt) => (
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
          <div className="send-menu-section">Office &amp; Print</div>
          {OFFICE_OPTIONS.map((opt) => (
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
          <div className="send-menu-section">Text &amp; Backup Files</div>
          {SOURCE_OPTIONS.map((opt) => (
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
