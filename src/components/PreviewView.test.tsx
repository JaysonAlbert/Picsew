import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExportOptionsSheet } from "./ExportOptionsSheet";
import { PreviewView } from "./PreviewView";
import { DEFAULT_EXPORT_OPTIONS } from "../lib/export-engine";
import enLocale from "../locales/en.json";
import zhLocale from "../locales/zh.json";

const supportsImageSharingMock = vi.fn();

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("../lib/native-media", () => ({
  supportsImageSharing: () => supportsImageSharingMock(),
  shareGeneratedImage: vi.fn(),
}));

describe("PreviewView", () => {
  beforeEach(() => {
    supportsImageSharingMock.mockReset();
  });

  it("renders a content-first viewer with compact exports and no technical details", () => {
    supportsImageSharingMock.mockReturnValue(true);

    const markup = renderToStaticMarkup(
      <PreviewView
        imageUrl="data:image/png;base64,ZmFrZQ=="
        onDownload={() => undefined}
        onReset={() => undefined}
        isNativeSave
      />,
    );

    expect(markup).toContain('data-testid="preview-stage-card"');
    expect(markup).toContain('data-testid="preview-action-bar"');
    expect(markup).toContain('role="toolbar"');
    expect(markup).toContain("1×");
    expect(markup).toContain("preview.actions.zoomIn");
    expect(markup).not.toContain("preview.details.title");
    expect(markup).not.toContain("<details open");
    expect(markup).toContain("preview.actions.save");
    expect(markup).toContain("preview.actions.share");
  });

  it("hides the share button when image sharing is unavailable", () => {
    supportsImageSharingMock.mockReturnValue(false);

    const markup = renderToStaticMarkup(
      <PreviewView
        imageUrl="data:image/png;base64,ZmFrZQ=="
        onDownload={() => undefined}
        onReset={() => undefined}
      />,
    );

    expect(markup).toContain("preview.actions.download");
    expect(markup).toContain('data-testid="preview-export-options-btn"');
    expect(markup).not.toContain("preview.actions.share");
  });

  it("aligns English and Chinese preview header accessible names with visible labels", () => {
    const locales = [enLocale, zhLocale] as const;

    for (const messages of locales) {
      const { actions } = messages.preview;

      expect(actions.startOver.startsWith(actions.new)).toBe(true);
      expect(actions.zoomIn.startsWith("1×")).toBe(true);
      expect(actions.zoomOut.startsWith("2×")).toBe(true);
    }
  });

  it("renders JPG quality slider and slice ratio chips in ExportOptionsSheet", () => {
    const markup = renderToStaticMarkup(
      <ExportOptionsSheet
        open
        onClose={() => undefined}
        options={{
          ...DEFAULT_EXPORT_OPTIONS,
          format: "jpg",
          jpgQuality: 85,
          imageLayout: "slices",
          sliceAspectRatio: "4:5",
        }}
        onChange={() => undefined}
        imageWidth={720}
        imageHeight={3600}
        canShare
        isExporting={false}
        errorMessage={null}
        onDownload={() => undefined}
        onShare={() => undefined}
      />,
    );

    expect(markup).toContain('data-testid="export-options-sheet"');
    expect(markup).toContain('data-testid="export-quality-section"');
    expect(markup).toContain('data-testid="export-slice-options"');
    expect(markup).toContain("9:16");
    expect(markup).toContain("4:5");
    expect(markup).toContain("1:1");
    expect(markup).toContain('data-testid="export-sheet-save"');
    expect(markup).toContain('data-testid="export-sheet-share"');
  });

  it("renders PDF single-page and paginated A4 options without JPG quality slider", () => {
    const markup = renderToStaticMarkup(
      <ExportOptionsSheet
        open
        onClose={() => undefined}
        options={{
          ...DEFAULT_EXPORT_OPTIONS,
          format: "pdf",
          pdfLayout: "paginated-a4",
        }}
        onChange={() => undefined}
        imageWidth={720}
        imageHeight={3600}
        canShare={false}
        isExporting={false}
        errorMessage={null}
        onDownload={() => undefined}
        onShare={() => undefined}
      />,
    );

    expect(markup).not.toContain('data-testid="export-quality-section"');
    expect(markup).toContain('data-testid="export-pdf-single-page"');
    expect(markup).toContain('data-testid="export-pdf-paginated-a4"');
    expect(markup).toContain('data-testid="export-pdf-page-count"');
    expect(markup).not.toContain('data-testid="export-sheet-share"');
  });
});
