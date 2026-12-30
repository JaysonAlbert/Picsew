import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { STITCHING_FAILURE_CODES } from "../lib/stitching-errors";
import { VideoUpload, isSupportedVideoFile } from "./VideoUpload";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe("isSupportedVideoFile", () => {
  it("accepts standard video MIME types and empty-MIME supported video extensions", () => {
    expect(isSupportedVideoFile({ name: "clip.mp4", type: "video/mp4" })).toBe(
      true,
    );
    expect(
      isSupportedVideoFile({ name: "clip.mov", type: "video/quicktime" }),
    ).toBe(true);
    expect(isSupportedVideoFile({ name: "clip.mp4", type: "" })).toBe(true);
    expect(isSupportedVideoFile({ name: "clip.MOV", type: "" })).toBe(true);
    expect(isSupportedVideoFile({ name: "clip.m4v", type: "" })).toBe(true);
    expect(isSupportedVideoFile({ name: "clip.webm", type: "" })).toBe(true);
  });

  it("rejects non-video MIME types and unknown empty-MIME extensions", () => {
    expect(isSupportedVideoFile({ name: "photo.png", type: "image/png" })).toBe(
      false,
    );
    expect(isSupportedVideoFile({ name: "fake.mp4", type: "image/png" })).toBe(
      false,
    );
    expect(isSupportedVideoFile({ name: "notes.txt", type: "" })).toBe(false);
    expect(isSupportedVideoFile({ name: "photo.jpg", type: "" })).toBe(false);
  });
});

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
