import type { VideoSelectionSource } from "../lib/analytics-events";
import type { ProcessingFailureReason } from "../lib/picsew-utils";
import { useEffect, useRef, useState, type Ref } from "react";
import {
  Check,
  Film,
  FolderOpen,
  Images,
  Lock,
  UploadCloud,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

type VideoMetadata = {
  durationSeconds?: number;
  width?: number;
  height?: number;
};

interface VideoUploadProps {
  selectedVideo: File | null;
  videoPreviewUrl: string | null;
  videoMetadata?: VideoMetadata;
  onVideoSelect: (file: File | null, source?: VideoSelectionSource) => void;
  onStartProcessing: () => void;
  engineStatus: "loading" | "ready" | "failed";
  recordingStatus: "checking" | "ready" | "unreadable";
  generationFailed?: boolean;
  generationFailureReason?: ProcessingFailureReason | null;
  videoPickerRef?: Ref<HTMLButtonElement>;
  onReload?: () => void;
  supportsNativeImport?: boolean;
  isPickingNativeVideo?: boolean;
  onPickFromPhotos?: () => Promise<void>;
  onPickFromFiles?: () => Promise<void>;
}

export function VideoUpload({
  selectedVideo,
  videoPreviewUrl,
  videoMetadata,
  onVideoSelect,
  onStartProcessing,
  engineStatus,
  recordingStatus,
  generationFailed = false,
  generationFailureReason = null,
  videoPickerRef,
  onReload,
  supportsNativeImport = false,
  isPickingNativeVideo = false,
  onPickFromPhotos,
  onPickFromFiles,
}: VideoUploadProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (supportsNativeImport || typeof window === "undefined") {
      return;
    }

    const handlePaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const items = event.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("video/")) {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            event.preventDefault();
            onVideoSelect(pastedFile, "drop");
            return;
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [onVideoSelect, supportsNativeImport]);

  const canCreate =
    !!selectedVideo && recordingStatus === "ready" && engineStatus === "ready";
  const engineFailed = engineStatus === "failed";
  const recordingUnreadable =
    !!selectedVideo && recordingStatus === "unreadable";
  const feedback = engineFailed
    ? "upload.errors.engine"
    : recordingUnreadable
      ? "upload.errors.recording"
      : generationFailed
        ? generationFailureReason && generationFailureReason !== "unknown"
          ? `upload.errors.reasons.${generationFailureReason}`
          : "upload.errors.generation"
        : null;
  const actionLabel =
    selectedVideo && !recordingUnreadable && !canCreate
      ? "upload.loadingResources"
      : generationFailed && !recordingUnreadable
        ? "upload.retryProcessing"
        : "upload.startProcessing";

  let sourceTitle = "upload.heroTitle";
  if (selectedVideo) {
    sourceTitle =
      recordingStatus === "checking"
        ? "upload.checkingTitle"
        : recordingUnreadable
          ? "upload.unreadableTitle"
          : "upload.readyTitle";
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("video/")) {
      onVideoSelect(file, "drop");
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && file.type.startsWith("video/")) {
      onVideoSelect(file, "picker");
    }
  };

  const handleClearVideo = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    onVideoSelect(null);
  };

  const hasDuration =
    typeof videoMetadata?.durationSeconds === "number" &&
    Number.isFinite(videoMetadata.durationSeconds) &&
    videoMetadata.durationSeconds > 0;
  const hasResolution =
    typeof videoMetadata?.width === "number" &&
    typeof videoMetadata?.height === "number" &&
    videoMetadata.width > 0 &&
    videoMetadata.height > 0;

  return (
    <div className="product-route">
      <Card
        data-testid="upload-stage-card"
        className={`app-stage-card product-upload-stage ${isDragging ? "product-upload-stage--dragging" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div
          className={`product-source ${isDragging ? "product-source-active" : ""} ${selectedVideo && recordingStatus === "ready" ? "product-source-ready" : ""}`}
          data-testid="upload-dropzone"
          onClick={() => {
            if (!supportsNativeImport && !selectedVideo) {
              fileInputRef.current?.click();
            }
          }}
        >
          <div
            className={`product-source-icon ${selectedVideo && recordingStatus === "ready" ? "product-source-icon--ready" : ""}`}
            aria-hidden="true"
          >
            {selectedVideo && recordingStatus === "ready" ? (
              <Check />
            ) : isDragging ? (
              <UploadCloud />
            ) : (
              <Film />
            )}
          </div>
          <h2>{t(sourceTitle)}</h2>
          {selectedVideo ? (
            <div className="product-selected-meta">
              <p className="product-file-name">{selectedVideo.name}</p>
              <div className="product-meta-chips">
                <span className="product-meta-chip">
                  {(selectedVideo.size / 1024 / 1024).toFixed(2)} MB
                </span>
                {hasDuration && (
                  <span className="product-meta-chip">
                    {t("upload.meta.duration", {
                      seconds: videoMetadata!.durationSeconds!.toFixed(1),
                    })}
                  </span>
                )}
                {hasResolution && (
                  <span className="product-meta-chip">
                    {t("upload.meta.resolution", {
                      width: videoMetadata!.width,
                      height: videoMetadata!.height,
                    })}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <>
              <p className="product-caption">
                {t(
                  isDragging ? "upload.dragDropActive" : "upload.supportFormat",
                )}
              </p>
              {!supportsNativeImport && !isDragging && (
                <p className="product-drop-hint">{t("upload.pasteHint")}</p>
              )}
            </>
          )}
        </div>
        <div className="product-source-actions">
          {supportsNativeImport ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="app-secondary-action"
                disabled={isPickingNativeVideo}
                ref={videoPickerRef}
                onClick={() => void onPickFromPhotos?.()}
              >
                <Images aria-hidden="true" />
                {t("upload.native.fromPhotos")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="app-secondary-action"
                disabled={isPickingNativeVideo}
                onClick={() => void onPickFromFiles?.()}
              >
                <FolderOpen aria-hidden="true" />
                {t("upload.native.fromFiles")}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="app-secondary-action"
              ref={videoPickerRef}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              {t("upload.chooseVideo")}
            </Button>
          )}
        </div>
        {selectedVideo && recordingStatus === "ready" && videoPreviewUrl && (
          <details className="product-details product-video-details">
            <summary>{t("upload.previewVideo")}</summary>
            <video
              src={videoPreviewUrl}
              controls
              playsInline
              className="product-video"
            />
          </details>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/*"
          onChange={handleFileChange}
          className="hidden"
        />
      </Card>
      <p className="product-caption product-privacy">
        <Lock className="product-privacy-icon" aria-hidden="true" />
        <span>{t("upload.localProcessingHint")}</span>
      </p>
      <div data-testid="upload-action-tray" className="app-actions-tray">
        {feedback && (
          <p role="alert" className="product-action-feedback">
            {t(feedback)}
          </p>
        )}
        <Button
          onClick={engineFailed ? onReload : onStartProcessing}
          disabled={!engineFailed && !canCreate}
          className="app-primary-action"
        >
          {t(engineFailed ? "upload.reloadPage" : actionLabel)}
        </Button>
        {selectedVideo && (
          <Button
            variant="ghost"
            onClick={handleClearVideo}
            className="app-secondary-action product-clear"
          >
            {t("upload.clearSelection")}
          </Button>
        )}
      </div>
    </div>
  );
}
