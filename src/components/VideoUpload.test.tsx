import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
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
