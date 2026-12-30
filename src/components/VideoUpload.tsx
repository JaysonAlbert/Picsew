import type { VideoSelectionSource } from "../lib/analytics-events";
import type { ProcessingFailureReason } from "../lib/picsew-utils";
import type { StitchingFailureCode } from "../lib/stitching-errors";
import { useEffect, useRef, useState, type Ref } from "react";
import {
  AlertCircle,
  Check,
  FolderOpen,
  Images,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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
  engineStatus: "idle" | "loading" | "ready" | "failed";
  recordingStatus: "checking" | "ready" | "unreadable";
  generationFailed?: boolean;
  failureCode?: StitchingFailureCode | null;
  generationFailureReason?: ProcessingFailureReason | null;
  onReportIssue?: () => void;
  videoPickerRef?: Ref<HTMLButtonElement>;
  onReload?: () => void;
  supportsNativeImport?: boolean;
  isPickingNativeVideo?: boolean;
  onPickFromPhotos?: () => Promise<void>;
  onPickFromFiles?: () => Promise<void>;
}

function ScrollRecordingIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="32"
      height="32"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5.5" y="2.5" width="13" height="19" rx="3" strokeWidth="1.8" />
      <polygon
        points="10.2 7.8 15.2 10.7 10.2 13.6 10.2 7.8"
        fill="currentColor"
        stroke="none"
      />
      <path d="m9.5 16.5 2.5 2.2 2.5-2.2" strokeWidth="1.7" />
    </svg>
  );
}

const SUPPORTED_VIDEO_EXTENSION = /\.(mp4|mov|m4v|webm)$/i;

export function isSupportedVideoFile(
  file: Pick<File, "type" | "name">,
): boolean {
  if (file.type) {
    return file.type.startsWith("video/");
  }
  return SUPPORTED_VIDEO_EXTENSION.test(file.name);
}

function formatDurationClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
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
  failureCode = null,
  generationFailureReason = null,
  onReportIssue,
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
  const [unsupportedFileError, setUnsupportedFileError] = useState(false);

  useEffect(() => {
    setUnsupportedFileError(false);
  }, [selectedVideo]);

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

      let sawFileItem = false;
      for (const item of Array.from(items)) {
        if (item.kind !== "file") continue;
        sawFileItem = true;
        const pastedFile = item.getAsFile();
        if (pastedFile && isSupportedVideoFile(pastedFile)) {
          event.preventDefault();
          setUnsupportedFileError(false);
          onVideoSelect(pastedFile, "drop");
          return;
        }
      }

      if (sawFileItem) {
        event.preventDefault();
        setUnsupportedFileError(true);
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
  const resolvedFailureCode: StitchingFailureCode | null =
    failureCode ?? (generationFailed ? "unexpected_stitching_failure" : null);
  const hasGenerationFailure = resolvedFailureCode !== null;
  const isStitchingErrorBanner =
    !engineFailed &&
    !unsupportedFileError &&
    !recordingUnreadable &&
    hasGenerationFailure;
  const staticFeedbackKey = engineFailed
    ? "upload.errors.engine"
    : unsupportedFileError
      ? "upload.errors.unsupportedFile"
      : recordingUnreadable
        ? "upload.errors.recording"
        : null;
  const errorBannerGuidanceKey =
    generationFailureReason === "output_too_large"
      ? "upload.errors.reasons.output_too_large"
      : resolvedFailureCode
        ? `upload.errors.causes.${resolvedFailureCode}.guidance`
        : null;
  const actionLabel =
    selectedVideo && !recordingUnreadable && !canCreate
      ? "upload.loadingResources"
      : hasGenerationFailure && !recordingUnreadable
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
    if (!file) return;
    if (isSupportedVideoFile(file)) {
      setUnsupportedFileError(false);
      onVideoSelect(file, "drop");
    } else {
      setUnsupportedFileError(true);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (isSupportedVideoFile(file)) {
      setUnsupportedFileError(false);
      onVideoSelect(file, "picker");
    } else {
      setUnsupportedFileError(true);
    }
  };

  const handleClearVideo = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setUnsupportedFileError(false);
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

  const statusTone = recordingUnreadable
    ? "error"
    : recordingStatus === "ready"
      ? "ready"
      : "checking";

  const pickerButtons = (variant: "empty" | "selected") =>
    supportsNativeImport ? (
      <>
        <Button
          type="button"
          variant="outline"
          className={
            variant === "empty" ? "app-tonal-action" : "app-secondary-action"
          }
          disabled={isPickingNativeVideo}
          ref={videoPickerRef}
          onClick={(event) => {
            event.stopPropagation();
            void onPickFromPhotos?.();
          }}
        >
          <Images aria-hidden="true" />
          <span>{t("upload.native.fromPhotos")}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={
            variant === "empty" ? "app-tonal-action" : "app-secondary-action"
          }
          disabled={isPickingNativeVideo}
          onClick={(event) => {
            event.stopPropagation();
            void onPickFromFiles?.();
          }}
        >
          <FolderOpen aria-hidden="true" />
          <span>{t("upload.native.fromFiles")}</span>
        </Button>
      </>
    ) : (
      <Button
        type="button"
        variant="outline"
        className={
          variant === "empty" ? "app-tonal-action" : "app-secondary-action"
        }
        ref={videoPickerRef}
        onClick={(event) => {
          event.stopPropagation();
          fileInputRef.current?.click();
        }}
      >
        {variant === "empty" ? (
          <UploadCloud className="h-4.5 w-4.5" aria-hidden="true" />
        ) : (
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        )}
        <span>
          {t(
            variant === "empty" ? "upload.chooseVideo" : "upload.replaceVideo",
          )}
        </span>
      </Button>
    );

  return (
    <div className="product-route product-upload-route">
      <Card
        data-testid="upload-stage-card"
        className={`app-stage-card product-upload-stage ${isDragging ? "product-upload-stage--dragging" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div
          className={`product-source ${isDragging ? "product-source-active" : ""} ${selectedVideo ? "product-source-selected" : ""} ${selectedVideo && recordingStatus === "ready" ? "product-source-ready" : ""} ${recordingUnreadable ? "product-source-error" : ""}`}
          data-testid="upload-dropzone"
          onClick={() => {
            if (!supportsNativeImport && !selectedVideo) {
              fileInputRef.current?.click();
            }
          }}
        >
          {selectedVideo ? (
            <>
              <div className="product-video-thumb" aria-hidden="true">
                <div className="product-video-thumb-notch" />
                <div className="product-video-thumb-screen">
                  <div className="product-vt-bar" />
                  <div className="product-vt-bubble product-vt-left" />
                  <div className="product-vt-bubble product-vt-right" />
                  <div className="product-vt-card" />
                  <div className="product-vt-bubble product-vt-left product-vt-short" />
                  <div className="product-vt-bubble product-vt-right product-vt-short" />
                </div>
                <span className="product-video-thumb-play">
                  <Play className="h-3.5 w-3.5 fill-current" />
                </span>
                {hasDuration && (
                  <span className="product-video-thumb-duration">
                    {formatDurationClock(videoMetadata!.durationSeconds!)}
                  </span>
                )}
              </div>
              <div className="product-selected-meta">
                <span
                  className={`product-ready-pill product-ready-pill--${statusTone}`}
                >
                  {recordingStatus === "ready" && (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{t(sourceTitle)}</span>
                </span>
                <h2 className="product-file-name">{selectedVideo.name}</h2>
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
            </>
          ) : (
            <>
              <div className="product-source-icon" aria-hidden="true">
                {isDragging ? <UploadCloud /> : <ScrollRecordingIcon />}
              </div>
              <h2>{t(sourceTitle)}</h2>
              {isDragging ? (
                <p className="product-caption">{t("upload.dragDropActive")}</p>
              ) : (
                <div className="product-assist-chips">
                  <span className="product-meta-chip">
                    {t("upload.chips.format")}
                  </span>
                  {!supportsNativeImport && (
                    <>
                      <span className="product-meta-chip product-chip-desktop-only">
                        {t("upload.chips.dragDrop")}
                      </span>
                      <span className="product-meta-chip product-chip-desktop-only">
                        {t("upload.chips.paste")}
                      </span>
                    </>
                  )}
                  <span className="product-meta-chip product-chip-mobile-only">
                    {t("app.brandBadge")}
                  </span>
                </div>
              )}
              <div className="product-source-actions product-source-actions--empty">
                {pickerButtons("empty")}
              </div>
            </>
          )}
        </div>
        {selectedVideo && (
          <div className="product-source-actions product-source-actions--selected">
            {pickerButtons("selected")}
          </div>
        )}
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
        <ShieldCheck className="product-privacy-icon" aria-hidden="true" />
        <span>{t("upload.localProcessingHint")}</span>
      </p>
      <div data-testid="upload-action-tray" className="app-actions-tray">
        {isStitchingErrorBanner && resolvedFailureCode ? (
          <div
            role="alert"
            data-testid="upload-error-banner"
            data-failure-code={resolvedFailureCode}
            className="product-error-banner"
          >
            <AlertCircle
              className="product-error-banner-icon"
              aria-hidden="true"
            />
            <div className="product-error-banner-body">
              <p className="product-error-banner-title">
                {t(`upload.errors.causes.${resolvedFailureCode}.title`)}
              </p>
              <p className="product-error-banner-guidance">
                {t(
                  errorBannerGuidanceKey ??
                    `upload.errors.causes.${resolvedFailureCode}.guidance`,
                )}
              </p>
              {onReportIssue && (
                <button
                  type="button"
                  onClick={onReportIssue}
                  data-testid="upload-report-issue"
                  className="product-error-banner-report"
                >
                  <span>{t("upload.errors.reportIssue")}</span>
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          staticFeedbackKey && (
            <p role="alert" className="product-action-feedback">
              {t(staticFeedbackKey)}
            </p>
          )
        )}
        <div className="product-primary-row">
          <Button
            onClick={engineFailed ? onReload : onStartProcessing}
            disabled={!engineFailed && !canCreate}
            className="app-primary-action"
          >
            {canCreate &&
              !engineFailed &&
              (hasGenerationFailure && !recordingUnreadable ? (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              ))}
            <span>{t(engineFailed ? "upload.reloadPage" : actionLabel)}</span>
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
    </div>
  );
}
