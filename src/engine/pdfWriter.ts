/**
 * Pure TypeScript PDF 1.4 binary assembler wrapping high-DPI JPEG page images (/DCTDecode).
 * Produces valid standalone multi-page .pdf files without external dependencies or OS print popups.
 */

export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

const ASCII_ENCODER = new TextEncoder();

function encodeAscii(str: string): Uint8Array {
  return ASCII_ENCODER.encode(str);
}

/**
 * Strips the data URL prefix from `canvas.toDataURL('image/jpeg', ...)` into raw JPEG bytes.
 */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx === -1 ? dataUrl : dataUrl.slice(commaIdx + 1);
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function assembleJpegPdf(pages: PdfJpegPage[]): Uint8Array<ArrayBuffer> {
  if (pages.length === 0) {
    throw new Error('Cannot assemble an empty PDF document');
  }

  const parts: Uint8Array[] = [];
  let cursor = 0;
  const pushBytes = (chunk: Uint8Array) => {
    parts.push(chunk);
    cursor += chunk.byteLength;
  };
  const pushAscii = (text: string) => pushBytes(encodeAscii(text));

  // Header with binary marker comment per PDF specification
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const totalObjects = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  // 1 0 obj: Catalog
  offsets[1] = cursor;
  pushAscii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2 0 obj: Pages root
  const kidsRefs = pages.map((_, idx) => `${3 + idx * 3} 0 R`).join(' ');
  offsets[2] = cursor;
  pushAscii(`2 0 obj\n<< /Type /Pages /Kids [ ${kidsRefs} ] /Count ${pages.length} >>\nendobj\n`);

  // Each page consists of: [pageObj, imageXObject, contentStream]
  pages.forEach((page, idx) => {
    const pageObjId = 3 + idx * 3;
    const imgObjId = pageObjId + 1;
    const contentObjId = pageObjId + 2;
    const wPt = Number(page.pageWidthPt.toFixed(2));
    const hPt = Number(page.pageHeightPt.toFixed(2));

    offsets[pageObjId] = cursor;
    pushAscii(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
        `/Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> ` +
        `/Contents ${contentObjId} 0 R >>\nendobj\n`
    );

    offsets[imgObjId] = cursor;
    pushAscii(
      `${imgObjId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${Math.round(page.widthPx)} /Height ${Math.round(page.heightPx)} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.byteLength} >>\nstream\n`
    );
    pushBytes(page.jpegBytes);
    pushAscii('\nendstream\nendobj\n');

    const contentCmd = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = encodeAscii(contentCmd);
    offsets[contentObjId] = cursor;
    pushAscii(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`
    );
    pushBytes(contentBytes);
    pushAscii('endstream\nendobj\n');
  });

  const xrefOffset = cursor;
  pushAscii(`xref\n0 ${totalObjects + 1}\n`);
  pushAscii('0000000000 65535 f \n');
  for (let objId = 1; objId <= totalObjects; objId++) {
    const padded = String(offsets[objId]).padStart(10, '0');
    pushAscii(`${padded} 00000 n \n`);
  }

  pushAscii(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const out = new Uint8Array(new ArrayBuffer(cursor));
  let pos = 0;
  for (const chunk of parts) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}
