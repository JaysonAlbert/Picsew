import { describe, expect, it } from "vitest";
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  calculatePdfPages,
  calculateSliceRanges,
  clampJpgQuality,
  DEFAULT_EXPORT_OPTIONS,
  estimateJpgSizeBytes,
  formatFileSize,
  getExportFileName,
} from "./export-engine";
import { buildPdfDocument } from "./export-pdf";
import { buildZipArchive, crc32 } from "./export-zip";

describe("export-engine calculations", () => {
  it("clamps JPG quality to 60..95", () => {
    expect(clampJpgQuality(20)).toBe(60);
    expect(clampJpgQuality(60)).toBe(60);
    expect(clampJpgQuality(85)).toBe(85);
    expect(clampJpgQuality(100)).toBe(95);
    expect(clampJpgQuality(Number.NaN)).toBe(85);
  });

  it("estimates larger JPG file sizes at higher quality", () => {
    const low = estimateJpgSizeBytes(1179, 4200, 60);
    const mid = estimateJpgSizeBytes(1179, 4200, 85);
    const high = estimateJpgSizeBytes(1179, 4200, 95);

    expect(low).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(mid);
    expect(formatFileSize(512 * 1024)).toBe("512 KB");
    expect(formatFileSize(1.4 * 1024 * 1024)).toBe("1.4 MB");
  });

  it("calculates contiguous non-overlapping slice boundaries for 9:16, 4:5, and 1:1", () => {
    for (const ratio of ["9:16", "4:5", "1:1"] as const) {
      const ranges = calculateSliceRanges(720, 3600, ratio);
      expect(ranges.length).toBeGreaterThan(1);
      expect(ranges[0]?.y).toBe(0);

      let expectedY = 0;
      for (const [idx, range] of ranges.entries()) {
        expect(range.index).toBe(idx);
        expect(range.y).toBe(expectedY);
        expect(range.height).toBeGreaterThan(0);
        expectedY += range.height;
      }
      expect(expectedY).toBe(3600);
    }

    // 720x3600 with 9:16 -> sliceHeight = 1280 -> ceil(3600 / 1280) = 3 slices
    expect(calculateSliceRanges(720, 3600, "9:16")).toEqual([
      { index: 0, y: 0, height: 1280 },
      { index: 1, y: 1280, height: 1280 },
      { index: 2, y: 2560, height: 1040 },
    ]);

    // 720x3600 with 4:5 -> sliceHeight = 900 -> 4 slices
    expect(calculateSliceRanges(720, 3600, "4:5")).toHaveLength(4);

    // 720x3600 with 1:1 -> sliceHeight = 720 -> 5 slices
    expect(calculateSliceRanges(720, 3600, "1:1")).toHaveLength(5);
  });

  it("returns a single slice when image height is shorter than slice height", () => {
    const ranges = calculateSliceRanges(720, 800, "9:16");
    expect(ranges).toEqual([{ index: 0, y: 0, height: 800 }]);
  });

  it("calculates single-page and paginated A4 PDF layouts with full coverage", () => {
    const single = calculatePdfPages(720, 3600, "single-page");
    expect(single).toHaveLength(1);
    expect(single[0]?.sourceY).toBe(0);
    expect(single[0]?.sourceHeight).toBe(3600);
    expect(single[0]?.pageWidthPt).toBeCloseTo(A4_WIDTH_PT, 1);

    const paginated = calculatePdfPages(720, 3600, "paginated-a4");
    expect(paginated.length).toBeGreaterThan(1);
    let covered = 0;
    for (const page of paginated) {
      expect(page.pageWidthPt).toBeCloseTo(A4_WIDTH_PT, 2);
      expect(page.pageHeightPt).toBeCloseTo(A4_HEIGHT_PT, 2);
      expect(page.sourceY).toBe(covered);
      expect(page.sourceHeight).toBeGreaterThan(0);
      covered += page.sourceHeight;
    }
    expect(covered).toBe(3600);
  });

  it("generates format-matched filenames for PNG, JPG, PDF, slices, and ZIP", () => {
    expect(
      getExportFileName({ ...DEFAULT_EXPORT_OPTIONS, format: "png" }),
    ).toBe("long-screenshot.png");
    expect(
      getExportFileName({ ...DEFAULT_EXPORT_OPTIONS, format: "jpg" }),
    ).toBe("long-screenshot.jpg");
    expect(
      getExportFileName({ ...DEFAULT_EXPORT_OPTIONS, format: "pdf" }),
    ).toBe("long-screenshot.pdf");
    expect(
      getExportFileName(
        { ...DEFAULT_EXPORT_OPTIONS, format: "jpg", imageLayout: "slices" },
        4,
      ),
    ).toBe("long-screenshot-slices.zip");
    expect(
      getExportFileName(
        { ...DEFAULT_EXPORT_OPTIONS, format: "jpg", imageLayout: "slices" },
        4,
        0,
      ),
    ).toBe("long-screenshot-01.jpg");
    expect(
      getExportFileName(
        { ...DEFAULT_EXPORT_OPTIONS, format: "png", imageLayout: "slices" },
        4,
        2,
      ),
    ).toBe("long-screenshot-03.png");
  });
});

describe("export-zip", () => {
  it("computes standard IEEE CRC-32", () => {
    const bytes = new TextEncoder().encode("123456789");
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it("builds a valid STORE ZIP archive with local headers, central directory, and EOCD", () => {
    const file1 = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const file2 = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const zip = buildZipArchive([
      { name: "long-screenshot-01.jpg", data: file1 },
      { name: "long-screenshot-02.png", data: file2 },
    ]);

    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    // Local file header signature
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // End of central directory signature at end - 22
    const eocdOffset = zip.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    // Central directory starts at offset stored in EOCD + 16
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50);
  });
});

describe("export-pdf", () => {
  it("builds a valid PDF 1.4 document with header, pages, xref, and EOF", () => {
    const fakeJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9,
    ]);
    const pdf = buildPdfDocument([
      {
        jpegBytes: fakeJpeg,
        pixelWidth: 720,
        pixelHeight: 1000,
        pageWidthPt: A4_WIDTH_PT,
        pageHeightPt: A4_HEIGHT_PT,
        drawXPt: 24,
        drawYPt: 40,
        drawWidthPt: 547.28,
        drawHeightPt: 760,
      },
      {
        jpegBytes: fakeJpeg,
        pixelWidth: 720,
        pixelHeight: 600,
        pageWidthPt: A4_WIDTH_PT,
        pageHeightPt: A4_HEIGHT_PT,
        drawXPt: 24,
        drawYPt: 360,
        drawWidthPt: 547.28,
        drawHeightPt: 456,
      },
    ]);

    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("/Type /Catalog /Pages 2 0 R");
    expect(text).toContain("/Type /Pages /Kids [3 0 R 6 0 R] /Count 2");
    expect(text.match(/\/Type \/Page\b/g)?.length).toBe(2);
    expect(text.match(/\/Filter \/DCTDecode/g)?.length).toBe(2);
    expect(text).toContain("xref\n0 9\n");
    expect(text).toContain("startxref\n");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
