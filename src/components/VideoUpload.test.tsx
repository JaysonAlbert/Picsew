import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { STITCHING_FAILURE_CODES } from "../lib/stitching-errors";
import { VideoUpload } from "./VideoUpload";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe("VideoUpload", () => {
  it("renders the simplified upload stage and local processing note", () => {
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={null}
        videoPreviewUrl={null}
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="ready"
        recordingStatus="ready"
        supportsNativeImport
        isPickingNativeVideo={false}
        onPickFromPhotos={async () => undefined}
        onPickFromFiles={async () => undefined}
      />,
    );

    expect(markup).toContain('data-testid="upload-stage-card"');
    expect(markup).toContain('data-testid="upload-dropzone"');
    expect(markup).toContain("upload.heroTitle");
    expect(markup).toContain("upload.chips.format");
    expect(markup).toContain("upload.native.fromPhotos");
    expect(markup).toContain("upload.native.fromFiles");
    expect(markup).toContain("upload.localProcessingHint");
  });

  it("shows the video thumbnail, replace action, and action tray when a video is selected", () => {
    const file = new File(["demo"], "demo.mp4", { type: "video/mp4" });
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={file}
        videoPreviewUrl="blob:demo"
        videoMetadata={{ durationSeconds: 18.6, width: 1170, height: 2532 }}
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="ready"
        recordingStatus="ready"
      />,
    );

    expect(markup).toContain('data-testid="upload-action-tray"');
    expect(markup).toContain("product-video-thumb");
    expect(markup).toContain("0:19");
    expect(markup).toContain("upload.replaceVideo");
    expect(markup).toContain("upload.startProcessing");
    expect(markup).toContain("demo.mp4");
  });

  it("renders the ordered screenshot strip, add-more tile, and replace files control for multiple screenshots", () => {
    const images = [
      {
        id: "img-1",
        file: new File(["a"], "shot-1.png", { type: "image/png" }),
        previewUrl: "blob:shot-1",
        width: 1170,
        height: 2532,
        status: "ready" as const,
      },
      {
        id: "img-2",
        file: new File(["b"], "shot-2.png", { type: "image/png" }),
        previewUrl: "blob:shot-2",
        width: 1170,
        height: 2532,
        status: "ready" as const,
      },
    ];
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={null}
        videoPreviewUrl={null}
        selectedImages={images}
        onVideoSelect={() => undefined}
        onImagesSelect={() => undefined}
        onImagesAdd={() => undefined}
        onImageRemove={() => undefined}
        onImagesReorder={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="ready"
        recordingStatus="ready"
      />,
    );

    expect(markup).toContain('data-testid="screenshot-strip"');
    expect(markup).toContain('data-testid="screenshot-item-0"');
    expect(markup).toContain('data-testid="screenshot-item-1"');
    expect(markup).toContain('data-testid="add-more-screenshots"');
    expect(markup).toContain("upload.screenshots.replaceFiles");
    expect(markup).toContain("upload.startProcessing");
  });

  it("flags mismatched screenshot widths and disables Create screenshot", () => {
    const images = [
      {
        id: "img-1",
        file: new File(["a"], "shot-1.png", { type: "image/png" }),
        previewUrl: "blob:shot-1",
        width: 1170,
        height: 2532,
        status: "ready" as const,
      },
      {
        id: "img-2",
        file: new File(["b"], "shot-2.png", { type: "image/png" }),
        previewUrl: "blob:shot-2",
        width: 1170,
        height: 2532,
        status: "ready" as const,
      },
      {
        id: "img-3",
        file: new File(["c"], "shot-3.png", { type: "image/png" }),
        previewUrl: "blob:shot-3",
        width: 828,
        height: 1792,
        status: "ready" as const,
      },
    ];
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={null}
        videoPreviewUrl={null}
        selectedImages={images}
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="ready"
        recordingStatus="ready"
      />,
    );

    expect(markup).toContain("product-screenshot-item--error");
    expect(markup).toContain("upload.errors.mismatchedWidths");
  });

  it("renders a cause-specific error banner with Report issue action for every typed failure code", () => {
    const file = new File(["demo"], "demo.mp4", { type: "video/mp4" });
    for (const code of STITCHING_FAILURE_CODES) {
      const markup = renderToStaticMarkup(
        <VideoUpload
          selectedVideo={file}
          videoPreviewUrl="blob:demo"
          onVideoSelect={() => undefined}
          onStartProcessing={() => undefined}
          onReportIssue={() => undefined}
          engineStatus="ready"
          recordingStatus="ready"
          failureCode={code}
        />,
      );

      expect(markup).toContain('role="alert"');
      expect(markup).toContain('data-testid="upload-error-banner"');
      expect(markup).toContain(`data-failure-code="${code}"`);
      expect(markup).toContain(`upload.errors.causes.${code}.title`);
      expect(markup).toContain(`upload.errors.causes.${code}.guidance`);
      expect(markup).toContain('data-testid="upload-report-issue"');
      expect(markup).toContain("upload.errors.reportIssue");
      expect(markup).toContain("upload.retryProcessing");
    }
  });

  it("renders static recording error without Report issue button when video is unreadable", () => {
    const file = new File(["demo"], "bad.mp4", { type: "video/mp4" });
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={file}
        videoPreviewUrl="blob:bad"
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        onReportIssue={() => undefined}
        engineStatus="ready"
        recordingStatus="unreadable"
        failureCode="no_scrolling_motion"
      />,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("upload.errors.recording");
    expect(markup).not.toContain('data-testid="upload-report-issue"');
  });

  it("keeps the primary action disabled without error when engineStatus is idle and no video is selected", () => {
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={null}
        videoPreviewUrl={null}
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="idle"
        recordingStatus="checking"
      />,
    );

    expect(markup).toContain("upload.startProcessing");
    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain("upload.errors.engine");
    expect(markup).toContain("disabled");
  });

  it("shows the preparing label while a video is selected and OpenCV is loading", () => {
    const file = new File(["demo"], "demo.mp4", { type: "video/mp4" });
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={file}
        videoPreviewUrl="blob:demo"
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="loading"
        recordingStatus="ready"
      />,
    );

    expect(markup).toContain("upload.loadingResources");
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain("disabled");
  });

  it("shows the engine error alert and reload button when engineStatus is failed", () => {
    const file = new File(["demo"], "demo.mp4", { type: "video/mp4" });
    const markup = renderToStaticMarkup(
      <VideoUpload
        selectedVideo={file}
        videoPreviewUrl="blob:demo"
        onVideoSelect={() => undefined}
        onStartProcessing={() => undefined}
        engineStatus="failed"
        recordingStatus="ready"
      />,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("upload.errors.engine");
    expect(markup).toContain("upload.reloadPage");
  });
});
