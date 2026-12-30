export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  pageWidthPt: number;
  pageHeightPt: number;
  drawXPt: number;
  drawYPt: number;
  drawWidthPt: number;
  drawHeightPt: number;
}

function formatNumber(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function encodeAscii(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i++) {
    bytes[i] = value.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/**
 * Generates a PDF 1.4 document embedding one JPEG (/DCTDecode) image per page.
 * All processing runs locally without external PDF libraries.
 */
export function buildPdfDocument(
  pages: PdfJpegPage[],
): Uint8Array<ArrayBuffer> {
  if (pages.length === 0) {
    throw new Error("Cannot create a PDF without at least one page.");
  }

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // Object 0 is the free head entry
  let byteOffset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.length;
  };

  const pushAscii = (text: string) => {
    pushBytes(encodeAscii(text));
  };

  // PDF 1.4 header + binary comment marker
  pushBytes(
    new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]),
  );
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For page i (0-based):
  //   pageObjId    = 3 + i * 3
  //   imageObjId   = 4 + i * 3
  //   contentObjId = 5 + i * 3
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  // 1 0 obj: Catalog
  offsets.push(byteOffset);
  pushAscii("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2 0 obj: Pages
  offsets.push(byteOffset);
  const kidsList = pageObjIds.map((id) => `${id} 0 R`).join(" ");
  pushAscii(
    `2 0 obj\n<< /Type /Pages /Kids [${kidsList}] /Count ${pages.length} >>\nendobj\n`,
  );

  // Per-page objects
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]!;
    const pageObjId = 3 + i * 3;
    const imageObjId = 4 + i * 3;
    const contentObjId = 5 + i * 3;

    // Page object
    offsets.push(byteOffset);
    pushAscii(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R ` +
        `/MediaBox [0 0 ${formatNumber(page.pageWidthPt)} ${formatNumber(page.pageHeightPt)}] ` +
        `/Resources << /XObject << /Im0 ${imageObjId} 0 R >> >> ` +
        `/Contents ${contentObjId} 0 R >>\n` +
        `endobj\n`,
    );

    // Image XObject (DCTDecode JPEG)
    offsets.push(byteOffset);
    pushAscii(
      `${imageObjId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image ` +
        `/Width ${page.pixelWidth} /Height ${page.pixelHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${page.jpegBytes.length} >>\n` +
        `stream\n`,
    );
    pushBytes(page.jpegBytes);
    pushAscii("\nendstream\nendobj\n");

    // Content stream drawing /Im0 at (drawXPt, drawYPt) with size (drawWidthPt, drawHeightPt)
    const content =
      `q\n` +
      `${formatNumber(page.drawWidthPt)} 0 0 ${formatNumber(page.drawHeightPt)} ` +
      `${formatNumber(page.drawXPt)} ${formatNumber(page.drawYPt)} cm\n` +
      `/Im0 Do\n` +
      `Q\n`;
    const contentBytes = encodeAscii(content);
    offsets.push(byteOffset);
    pushAscii(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`,
    );
    pushBytes(contentBytes);
    pushAscii("endstream\nendobj\n");
  }

  // Cross-reference table
  const xrefOffset = byteOffset;
  const totalObjects = offsets.length;
  pushAscii(`xref\n0 ${totalObjects}\n`);
  pushAscii("0000000000 65535 f \n");
  for (let i = 1; i < totalObjects; i++) {
    const padded = String(offsets[i]!).padStart(10, "0");
    pushAscii(`${padded} 00000 n \n`);
  }

  // Trailer
  pushAscii(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`,
  );

  return concatUint8Arrays(chunks);
}
