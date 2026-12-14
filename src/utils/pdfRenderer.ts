import { buildNormalizedBriefExport } from '../engine/exporters';
import { assembleJpegPdf, dataUrlToBytes, type PdfJpegPage } from '../engine/pdfWriter';
import {
  SLIDE_THEMES,
  type BriefSlide,
  type SlideThemeKey,
  type SlideThemePalette,
} from '../engine/slideDeck';
import type { BaselineSnapshot, ClientQuestion, DraftBrief } from '../engine/types';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  border: string,
  fg: string,
  fontSize = 20
): number {
  ctx.font = `700 ${fontSize}px Figtree, "Segoe UI", Arial, sans-serif`;
  const padX = 18;
  const height = fontSize + 18;
  const width = Math.min(1680, ctx.measureText(text).width + padX * 2);

  drawRoundedRect(ctx, x, y, width, height, height / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + height / 2 + 1, width - padX * 2);
  ctx.textBaseline = 'alphabetic';
  return width;
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  return { canvas, ctx };
}

function drawSlideChrome(
  ctx: CanvasRenderingContext2D,
  slide: BriefSlide,
  index: number,
  total: number,
  palette: SlideThemePalette
): number {
  const W = 1920;
  const H = 1080;

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent stripe matching brand palette
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, 0, W, 10);

  // Top brand badge & slide counter
  drawRoundedRect(ctx, 96, 62, 42, 42, 11);
  ctx.fillStyle = palette.accent;
  ctx.fill();

  ctx.fillStyle = palette.key === 'emerald' ? '#033c35' : '#ffffeb';
  ctx.font = '800 22px Figtree, Arial, sans-serif';
  ctx.fillText('B', 109, 91);

  ctx.fillStyle = palette.ink;
  ctx.font = '800 26px Figtree, Arial, sans-serif';
  ctx.fillText('Brief', 152, 91);
  const briefW = ctx.measureText('Brief').width;
  ctx.fillStyle = palette.accent;
  ctx.font = 'italic 600 29px "EB Garamond", Georgia, serif';
  ctx.fillText('Ready', 153 + briefW, 92);

  // Right eyebrow & slide counter pill
  const counter = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  ctx.font = '700 20px Figtree, Arial, sans-serif';
  const counterW = ctx.measureText(counter).width + 32;
  drawRoundedRect(ctx, W - 96 - counterW, 64, counterW, 38, 19);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.border;
  ctx.stroke();
  ctx.fillStyle = palette.inkMuted;
  ctx.fillText(counter, W - 96 - counterW + 16, 90);

  // Footer
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(96, H - 72);
  ctx.lineTo(W - 96, H - 72);
  ctx.stroke();

  ctx.fillStyle = palette.inkMuted;
  ctx.font = '600 18px Figtree, Arial, sans-serif';
  ctx.fillText(slide.footerNote, 96, H - 36, 1280);
  ctx.textAlign = 'right';
  ctx.fillText('Quote-backed scope & client sign-off', W - 96, H - 36);
  ctx.textAlign = 'left';

  // Header eyebrow + slide title
  let y = 160;
  ctx.fillStyle = palette.accent;
  ctx.font = '700 19px Figtree, Arial, sans-serif';
  ctx.fillText(slide.eyebrow.toUpperCase(), 96, y);
  y += 58;

  const isCover = slide.layout === 'cover';
  ctx.fillStyle = palette.ink;
  ctx.font = isCover
    ? '600 62px "EB Garamond", Georgia, serif'
    : '600 48px "EB Garamond", Georgia, serif';

  const titleLines = wrapTextLines(ctx, slide.title, W - 192).slice(0, 2);
  for (const tLine of titleLines) {
    ctx.fillText(tLine, 96, y);
    y += isCover ? 68 : 54;
  }

  if (slide.subtitle.trim()) {
    ctx.fillStyle = palette.inkMuted;
    ctx.font = isCover
      ? '500 26px Figtree, "Segoe UI", Arial, sans-serif'
      : '500 22px Figtree, "Segoe UI", Arial, sans-serif';
    const subLines = wrapTextLines(ctx, slide.subtitle, W - 192).slice(0, 2);
    for (const sLine of subLines) {
      ctx.fillText(sLine, 96, y);
      y += 34;
    }
  }

  return y + 18;
}

function drawCoverBody(
  ctx: CanvasRenderingContext2D,
  slide: BriefSlide,
  startY: number,
  palette: SlideThemePalette
): void {
  let y = startY;
  if (slide.statusBadge) {
    drawBadgePill(
      ctx,
      slide.statusBadge,
      96,
      y,
      palette.accentSoft,
      palette.accentBorder,
      palette.accent,
      22
    );
    y += 72;
  }

  const rows = (slide.rows ?? []).slice(0, 4);
  if (rows.length === 0) return;

  const cardY = Math.max(y + 20, 610);
  const cols = Math.min(2, rows.length);
  const cardGap = 28;
  const cardW = (1920 - 192 - cardGap * (cols - 1)) / cols;
  const cardH = 148;

  rows.forEach((row, idx) => {
    const col = idx % 2;
    const rIdx = Math.floor(idx / 2);
    const x = 96 + col * (cardW + cardGap);
    const boxY = cardY + rIdx * (cardH + 22);

    drawRoundedRect(ctx, x, boxY, cardW, cardH, 20);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '700 18px Figtree, Arial, sans-serif';
    ctx.fillText(row.label.toUpperCase(), x + 28, boxY + 42, cardW - 56);

    ctx.fillStyle = palette.ink;
    ctx.font = '600 25px Figtree, "Segoe UI", Arial, sans-serif';
    const valLines = wrapTextLines(ctx, row.value, cardW - 56).slice(0, 2);
    valLines.forEach((line, lIdx) => {
      ctx.fillText(line, x + 28, boxY + 84 + lIdx * 32, cardW - 56);
    });
  });
}

function drawTwoColumnBody(
  ctx: CanvasRenderingContext2D,
  slide: BriefSlide,
  startY: number,
  palette: SlideThemePalette
): void {
  const sections = [slide.leftSection, slide.rightSection];
  const cardW = (1920 - 192 - 36) / 2;
  const cardH = 1080 - 98 - startY;

  sections.forEach((sec, idx) => {
    if (!sec) return;
    const x = 96 + idx * (cardW + 36);
    const y = startY;

    drawRoundedRect(ctx, x, y, cardW, cardH, 22);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = palette.border;
    ctx.stroke();

    // Accent strip inside card header
    drawRoundedRect(ctx, x + 28, y + 26, 8, 28, 4);
    ctx.fillStyle = sec.tone === 'cobalt' ? palette.secondaryAccent : palette.accent;
    ctx.fill();

    ctx.fillStyle = palette.ink;
    ctx.font = '700 26px Figtree, Arial, sans-serif';
    ctx.fillText(sec.heading, x + 50, y + 48, cardW - 80);

    let itemY = y + 96;
    const maxY = y + cardH - 30;
    ctx.font = '500 22px Figtree, "Segoe UI", Arial, sans-serif';

    for (const item of sec.items) {
      if (itemY > maxY) break;
      ctx.fillStyle = sec.tone === 'cobalt' ? palette.secondaryAccent : palette.accent;
      ctx.beginPath();
      ctx.arc(x + 38, itemY - 7, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.ink;
      const lines = wrapTextLines(ctx, item, cardW - 92).slice(0, 3);
      for (const line of lines) {
        if (itemY > maxY) break;
        ctx.fillText(line, x + 58, itemY, cardW - 86);
        itemY += 32;
      }
      itemY += 12;
    }
  });
}

function drawKeyValuesBody(
  ctx: CanvasRenderingContext2D,
  slide: BriefSlide,
  startY: number,
  palette: SlideThemePalette
): void {
  const rows = slide.rows ?? [];
  const cardW = 1920 - 192;
  const cardH = 1080 - 98 - startY;

  drawRoundedRect(ctx, 96, startY, cardW, cardH, 22);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  const maxRows = Math.min(rows.length, 8);
  const rowHeight = Math.min(82, Math.floor((cardH - 36) / Math.max(1, maxRows)));

  rows.slice(0, maxRows).forEach((row, idx) => {
    const ry = startY + 24 + idx * rowHeight;
    if (idx > 0) {
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(124, ry - 8);
      ctx.lineTo(1920 - 124, ry - 8);
      ctx.stroke();
    }

    ctx.fillStyle = palette.inkMuted;
    ctx.font = '700 20px Figtree, Arial, sans-serif';
    ctx.fillText(row.label, 128, ry + rowHeight * 0.48, 420);

    ctx.fillStyle = palette.ink;
    ctx.font = '500 22px Figtree, Arial, sans-serif';
    ctx.fillText(row.value, 580, ry + rowHeight * 0.48, 920);

    if (row.badge) {
      drawBadgePill(
        ctx,
        row.badge,
        1540,
        ry + rowHeight * 0.16,
        row.badge.startsWith('Signed') ? palette.secondarySoft : palette.accentSoft,
        palette.border,
        row.badge.startsWith('Signed') ? palette.secondaryAccent : palette.accent,
        16
      );
    }
  });
}

function drawBulletsBody(
  ctx: CanvasRenderingContext2D,
  slide: BriefSlide,
  startY: number,
  palette: SlideThemePalette
): void {
  const cardW = 1920 - 192;
  const cardH = 1080 - 98 - startY;

  drawRoundedRect(ctx, 96, startY, cardW, cardH, 22);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  let itemY = startY + 62;
  const maxY = startY + cardH - 32;
  ctx.font = '500 26px Figtree, "Segoe UI", Arial, sans-serif';

  for (const item of slide.bullets ?? []) {
    if (itemY > maxY) break;
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(146, itemY - 8, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.ink;
    const lines = wrapTextLines(ctx, item, cardW - 140).slice(0, 3);
    for (const line of lines) {
      if (itemY > maxY) break;
      ctx.fillText(line, 174, itemY, cardW - 140);
      itemY += 38;
    }
    itemY += 18;
  }
}

export async function renderSlidesToPdfBytes(
  slides: BriefSlide[],
  themeKey: SlideThemeKey = 'cream'
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const palette = SLIDE_THEMES[themeKey];
  const pages: PdfJpegPage[] = [];

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    const { canvas, ctx } = createCanvas(1920, 1080);
    const bodyStartY = drawSlideChrome(ctx, slide, i, slides.length, palette);

    if (slide.layout === 'cover') {
      drawCoverBody(ctx, slide, bodyStartY, palette);
    } else if (slide.layout === 'two_column') {
      drawTwoColumnBody(ctx, slide, bodyStartY, palette);
    } else if (slide.layout === 'key_values') {
      drawKeyValuesBody(ctx, slide, bodyStartY, palette);
    } else {
      drawBulletsBody(ctx, slide, bodyStartY, palette);
    }

    const jpegBytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.93));
    pages.push({
      jpegBytes,
      widthPx: 1920,
      heightPx: 1080,
      pageWidthPt: 792,
      pageHeightPt: 445.5,
    });
  }

  return assembleJpegPdf(pages);
}

/**
 * Renders a crisp paginated A4 Portrait PDF document (`briefready-project-brief.pdf`)
 * directly from normalized Final Brief data without opening any code editor or print dialog.
 */
export async function renderBriefDocumentToPdfBytes(
  brief: DraftBrief,
  rawRequest: string,
  baseline: BaselineSnapshot | null = null,
  openQuestions: ClientQuestion[] = [],
  rubricLabel?: string
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
  const data = buildNormalizedBriefExport(brief, rawRequest, baseline, openQuestions, { rubricLabel });
  const W = 1240;
  const H = 1754;
  const marginX = 92;
  const contentW = W - marginX * 2;
  const bottomLimit = H - 104;

  const canvases: HTMLCanvasElement[] = [];
  let pageState = createCanvas(W, H);
  let y = 94;

  const paintPageFrame = (cvs: HTMLCanvasElement, ctx: CanvasRenderingContext2D, pageNum: number) => {
    canvases.push(cvs);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#034f46';
    ctx.fillRect(0, 0, W, 10);
    ctx.fillStyle = '#757368';
    ctx.font = '600 18px Figtree, Arial, sans-serif';
    ctx.fillText('BriefReady · Client-Verified Scope Brief', marginX, H - 46);
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${pageNum}`, W - marginX, H - 46);
    ctx.textAlign = 'left';
  };

  paintPageFrame(pageState.canvas, pageState.ctx, 1);

  const ensureSpace = (needed: number) => {
    if (y + needed <= bottomLimit) return;
    pageState = createCanvas(W, H);
    paintPageFrame(pageState.canvas, pageState.ctx, canvases.length + 1);
    y = 94;
  };

  const drawSectionHeading = (label: string) => {
    ensureSpace(58);
    y += 14;
    pageState.ctx.fillStyle = '#034f46';
    pageState.ctx.font = '700 21px Figtree, Arial, sans-serif';
    pageState.ctx.fillText(label.toUpperCase(), marginX, y);
    y += 12;
    pageState.ctx.strokeStyle = '#e3decb';
    pageState.ctx.lineWidth = 2;
    pageState.ctx.beginPath();
    pageState.ctx.moveTo(marginX, y);
    pageState.ctx.lineTo(W - marginX, y);
    pageState.ctx.stroke();
    y += 30;
  };

  // Document Eyebrow, Title & Status Pill
  pageState.ctx.fillStyle = '#034f46';
  pageState.ctx.font = '700 19px Figtree, Arial, sans-serif';
  pageState.ctx.fillText(
    `BRIEFREADY · PROJECT SCOPE DOCUMENT${data.rubricLabel ? ` · ${data.rubricLabel.toUpperCase()}` : ''}`,
    marginX,
    y
  );
  y += 48;

  pageState.ctx.fillStyle = '#191918';
  pageState.ctx.font = '600 44px "EB Garamond", Georgia, serif';
  for (const tLine of wrapTextLines(pageState.ctx, data.title, contentW)) {
    pageState.ctx.fillText(tLine, marginX, y);
    y += 52;
  }

  y += 4;
  drawBadgePill(
    pageState.ctx,
    data.statusLine,
    marginX,
    y,
    data.statusTone === 'draft' ? '#fff9e3' : '#edf6f3',
    data.statusTone === 'draft' ? '#f3d27a' : '#b3dcd0',
    data.statusTone === 'draft' ? '#8f4109' : '#034f46',
    19
  );
  y += 66;

  if (data.overview) {
    pageState.ctx.font = '500 22px Figtree, Arial, sans-serif';
    const ovLines = wrapTextLines(pageState.ctx, data.overview, contentW - 44);
    const boxH = 54 + ovLines.length * 31;
    ensureSpace(boxH + 16);
    drawRoundedRect(pageState.ctx, marginX, y, contentW, boxH, 14);
    pageState.ctx.fillStyle = '#faf9f2';
    pageState.ctx.fill();
    pageState.ctx.strokeStyle = '#e3decb';
    pageState.ctx.lineWidth = 2;
    pageState.ctx.stroke();

    pageState.ctx.fillStyle = '#757368';
    pageState.ctx.font = '700 17px Figtree, Arial, sans-serif';
    pageState.ctx.fillText('OVERVIEW', marginX + 22, y + 32);

    pageState.ctx.fillStyle = '#191918';
    pageState.ctx.font = '500 22px Figtree, Arial, sans-serif';
    ovLines.forEach((line, idx) => {
      pageState.ctx.fillText(line, marginX + 22, y + 66 + idx * 31);
    });
    y += boxH + 22;
  }

  drawSectionHeading('Scope & Deliverables');
  const renderListBlock = (heading: string | null, items: string[]) => {
    if (heading) {
      ensureSpace(36);
      pageState.ctx.fillStyle = '#191918';
      pageState.ctx.font = '700 22px Figtree, Arial, sans-serif';
      pageState.ctx.fillText(heading, marginX, y);
      y += 30;
    }
    pageState.ctx.font = '500 22px Figtree, Arial, sans-serif';
    for (const item of items) {
      const lines = wrapTextLines(pageState.ctx, item, contentW - 44);
      ensureSpace(lines.length * 30 + 10);
      pageState.ctx.fillStyle = '#034f46';
      pageState.ctx.beginPath();
      pageState.ctx.arc(marginX + 12, y - 7, 4.5, 0, Math.PI * 2);
      pageState.ctx.fill();
      pageState.ctx.fillStyle = '#191918';
      for (const l of lines) {
        pageState.ctx.fillText(l, marginX + 30, y);
        y += 30;
      }
      y += 6;
    }
    y += 10;
  };

  if (data.deliverables.length > 0) renderListBlock('Deliverables', data.deliverables);
  if (data.features.length > 0) renderListBlock('Interactive Features', data.features);
  if (data.deliverables.length === 0 && data.features.length === 0) {
    renderListBlock(null, ['To be confirmed']);
  }

  drawSectionHeading('Timeline, Budget, Tech & Responsibilities');
  const paramRows = [
    ...data.details.map((d) => ({
      label: d.label,
      value:
        d.badgeTone === 'agreed' || d.badgeTone === 'draft'
          ? `${d.value} (${d.badgeText})`
          : d.value,
      isTbc: d.badgeTone === 'tbc',
    })),
    ...data.constraints.map((c) => ({ label: 'Standard / Constraint', value: c, isTbc: false })),
    ...data.responsibilities.map((r) => ({ label: 'Responsibility', value: r, isTbc: false })),
  ];

  for (const row of paramRows) {
    pageState.ctx.font = '500 21px Figtree, Arial, sans-serif';
    const valLines = wrapTextLines(pageState.ctx, row.value, contentW - 360);
    const rowH = Math.max(46, valLines.length * 29 + 18);
    ensureSpace(rowH);

    pageState.ctx.strokeStyle = '#ece8d8';
    pageState.ctx.lineWidth = 1.5;
    pageState.ctx.strokeRect(marginX, y - 24, contentW, rowH);

    pageState.ctx.fillStyle = '#4a4942';
    pageState.ctx.font = '700 20px Figtree, Arial, sans-serif';
    pageState.ctx.fillText(row.label, marginX + 16, y + 4, 310);

    pageState.ctx.fillStyle = row.isTbc ? '#525b6c' : '#191918';
    pageState.ctx.font = row.isTbc
      ? 'italic 500 21px Figtree, Arial, sans-serif'
      : '500 21px Figtree, Arial, sans-serif';
    valLines.forEach((line, idx) => {
      pageState.ctx.fillText(line, marginX + 344, y + 4 + idx * 29, contentW - 360);
    });

    y += rowH;
  }
  y += 22;

  if (data.exclusions.length > 0) {
    drawSectionHeading('Explicitly Out of Scope');
    renderListBlock(null, data.exclusions);
  }

  if (data.openQuestions.length > 0) {
    drawSectionHeading('Open Questions Still Needing Confirmation');
    pageState.ctx.font = '500 21px Figtree, Arial, sans-serif';
    data.openQuestions.forEach((q, idx) => {
      const qText = `${idx + 1}. ${q.topic}: ${q.question}`;
      const qLines = wrapTextLines(pageState.ctx, qText, contentW - 12);
      ensureSpace(qLines.length * 30 + 12);
      pageState.ctx.fillStyle = '#191918';
      for (const l of qLines) {
        pageState.ctx.fillText(l, marginX, y);
        y += 30;
      }
      y += 8;
    });
  }

  const pdfPages: PdfJpegPage[] = canvases.map((cvs) => ({
    jpegBytes: dataUrlToBytes(cvs.toDataURL('image/jpeg', 0.93)),
    widthPx: W,
    heightPx: H,
    pageWidthPt: 595.28,
    pageHeightPt: 841.89,
  }));

  return assembleJpegPdf(pdfPages);
}
