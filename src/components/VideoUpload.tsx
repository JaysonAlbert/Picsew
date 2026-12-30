import type { VideoSelectionSource } from "../lib/analytics-events";
import type { ProcessingFailureReason } from "../lib/picsew-utils";
import type { StitchingFailureCode } from "../lib/stitching-errors";
import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  GripHorizontal,
  Images,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  MAX_WEB_SCREENSHOTS,
  classifyIncomingFiles,
  validateScreenshotBatch,
  type SelectedScreenshot,
} from "../lib/static-images";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

type VideoMetadata = {
  durationSeconds?: number;
  width?: number;
  height?: number;
};

export type UploadNotice = {
  key: string;
  params?: Record<string, string | number>;
};

interface VideoUploadProps {
  selectedVideo: File | null;
  videoPreviewUrl: string | null;
  videoMetadata?: VideoMetadata;
  onVideoSelect: (file: File | null, source?: VideoSelectionSource) => void;
  selectedImages?: SelectedScreenshot[];
  onImagesSelect?: (files: File[], source?: VideoSelectionSource) => void;
  onImagesAdd?: (files: File[], source?: VideoSelectionSource) => void;
  onImageRemove?: (id: string) => void;
  onImagesReorder?: (fromIndex: number, toIndex: number) => void;
  onClearSelection?: () => void;
  onStartProcessing: () => void;
  engineStatus: "idle" | "loading" | "ready" | "failed";
  recordingStatus: "checking" | "ready" | "unreadable";
  generationFailed?: boolean;
  inlineError?: UploadNotice | null;
  onSelectionNotice?: (notice: UploadNotice | null) => void;
  failureCode?: StitchingFailureCode | null;
  generationFailureReason?: ProcessingFailureReason | null;
  onReportIssue?: () => void;
  videoPickerRef?: Ref<HTMLButtonElement>;
  onReload?: () => void;
  supportsNativeImport?: boolean;
  isPickingNativeVideo?: boolean;
  onPickFromPhotos?: () => Promise<void>;
  onPickFromFiles?: () => Promise<void>;
  onAddMorePhotos?: () => Promise<void>;
  onAddMoreFiles?: () => Promise<void>;
}

const REORDER_DRAG_MIME = "application/x-picsew-screenshot-index";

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
  selectedImages = [],
  onImagesSelect,
  onImagesAdd,
  onImageRemove,
  onImagesReorder,
  onClearSelection,
  onStartProcessing,
  engineStatus,
  recordingStatus,
  generationFailed = false,
  inlineError = null,
  onSelectionNotice,
  failureCode = null,
  generationFailureReason = null,
  onReportIssue,
  videoPickerRef,
  onReload,
  supportsNativeImport = false,
  isPickingNativeVideo = false,
  onPickFromPhotos,
  onPickFromFiles,
  onAddMorePhotos,
  onAddMoreFiles,
}: VideoUploadProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickerModeRef = useRef<"replace" | "append">("replace");
  const [isDragging, setIsDragging] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [localNotice, setLocalNotice] = useState<UploadNotice | null>(null);

  const hasImages = selectedImages.length > 0;
  const hasSelection = !!selectedVideo || hasImages;

  const imageValidation = useMemo(
    () => validateScreenshotBatch(selectedImages),
    [selectedImages],
  );

  const emitNotice = (notice: UploadNotice | null) => {
    setLocalNotice(notice);
    onSelectionNotice?.(notice);
  };

  const handleIncomingFiles = (
    incoming: File[],
    source: VideoSelectionSource,
    mode: "replace" | "append",
  ) => {
    if (!incoming.length) return;

    const classification = classifyIncomingFiles(incoming, {
      imagesOnly: mode === "append",
      existingImageCount: mode === "append" ? selectedImages.length : 0,
      maxImages: MAX_WEB_SCREENSHOTS,
    });

    if (classification.kind === "invalid") {
      emitNotice({
        key:
          classification.reason === "mixed_media"
            ? "upload.errors.mixedMedia"
            : "upload.errors.unsupportedFiles",
      });
      return;
    }

    if (classification.kind === "video") {
      emitNotice(
        classification.ignoredUnsupportedCount > 0
          ? { key: "upload.errors.unsupportedFiles" }
          : null,
      );
      onVideoSelect(classification.file, source);
      return;
    }

    if (classification.truncatedCount > 0) {
      emitNotice({
        key: "upload.errors.tooManyImages",
        params: { max: MAX_WEB_SCREENSHOTS },
      });
    } else if (classification.ignoredUnsupportedCount > 0) {
      emitNotice({ key: "upload.errors.unsupportedFiles" });
    } else {
      emitNotice(null);
    }

    if (classification.files.length > 0) {
      if (mode === "append") {
        onImagesAdd?.(classification.files, source);
      } else {
        onImagesSelect?.(classification.files, source);
      }
    }
  };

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

      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.kind === "file") {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            pastedFiles.push(pastedFile);
          }
        }
      }

      if (pastedFiles.length > 0) {
        event.preventDefault();
        handleIncomingFiles(
          pastedFiles,
          "drop",
          hasImages ? "append" : "replace",
        );
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  });

  const canCreate = hasImages
    ? imageValidation.canStitch && engineStatus === "ready"
    : !!selectedVideo &&
      recordingStatus === "ready" &&
      engineStatus === "ready";
  const engineFailed = engineStatus === "failed";
  const recordingUnreadable =
    !!selectedVideo && recordingStatus === "unreadable";
  const effectiveNotice = inlineError ?? localNotice;

  const staticFeedback: UploadNotice | null = engineFailed
    ? { key: "upload.errors.engine" }
    : recordingUnreadable
      ? { key: "upload.errors.recording" }
      : hasImages && imageValidation.hasUnreadable
        ? { key: "upload.errors.unreadableImages" }
        : hasImages && imageValidation.hasMismatchedWidth
          ? { key: "upload.errors.mismatchedWidths" }
          : hasImages && imageValidation.hasTooFew
            ? { key: "upload.errors.tooFewImages" }
            : effectiveNotice
              ? effectiveNotice
              : null;

  const resolvedFailureCode: StitchingFailureCode | null =
    failureCode ??
    (generationFailed && !staticFeedback
      ? "unexpected_stitching_failure"
      : null);
  const hasGenerationFailure = resolvedFailureCode !== null;
  const isStitchingErrorBanner = !staticFeedback && hasGenerationFailure;
  const errorBannerGuidanceKey =
    generationFailureReason === "output_too_large"
      ? "upload.errors.reasons.output_too_large"
      : resolvedFailureCode
        ? `upload.errors.causes.${resolvedFailureCode}.guidance`
        : null;

  const isPreparing = hasImages
    ? imageValidation.isChecking ||
      (imageValidation.canStitch && engineStatus === "loading")
    : !!selectedVideo && !recordingUnreadable && !canCreate;

  const actionLabel = isPreparing
    ? "upload.loadingResources"
    : (hasGenerationFailure || generationFailed) &&
        !recordingUnreadable &&
        canCreate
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
  } else if (hasImages) {
    sourceTitle = imageValidation.isChecking
      ? "upload.screenshots.checkingTitle"
      : imageValidation.canStitch
        ? "upload.readyTitle"
        : "upload.screenshots.needsAttentionTitle";
  }

  const openFilePicker = (mode: "replace" | "append") => {
    pickerModeRef.current = mode;
    if (fileInputRef.current) {
      fileInputRef.current.accept =
        mode === "append"
          ? "image/png,image/jpeg,image/webp"
          : "video/mp4,video/quicktime,video/*,image/png,image/jpeg,image/webp";
      fileInputRef.current.click();
    }
  };

  const isInternalReorderDrag = (e: React.DragEvent) =>
    draggedIndex !== null ||
    Array.from(e.dataTransfer.types).includes(REORDER_DRAG_MIME);

  const handleDragOver = (e: React.DragEvent) => {
    if (isInternalReorderDrag(e)) return;
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (isInternalReorderDrag(e)) return;
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (isInternalReorderDrag(e)) return;
    e.preventDefault();
    setIsDragging(false);

    const droppedFiles = Array.from(e.dataTransfer.files ?? []);
    if (droppedFiles.length > 0) {
      handleIncomingFiles(
        droppedFiles,
        "drop",
        hasImages ? "append" : "replace",
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedFiles = Array.from(e.target.files ?? []);
    const mode = pickerModeRef.current;
    pickerModeRef.current = "replace";
    e.target.value = "";
    if (pickedFiles.length > 0) {
      handleIncomingFiles(pickedFiles, "picker", mode);
    }
  };

  const handleClear = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    emitNotice(null);
    if (onClearSelection) {
      onClearSelection();
    } else {
      onVideoSelect(null);
    }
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

  const statusTone = hasImages
    ? imageValidation.isChecking
      ? "checking"
      : imageValidation.canStitch
        ? "ready"
        : "error"
    : recordingUnreadable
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
          openFilePicker("replace");
        }}
      >
        {variant === "empty" ? (
          <UploadCloud className="h-4.5 w-4.5" aria-hidden="true" />
        ) : (
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        )}
        <span>
          {t(
            variant === "empty"
              ? "upload.chooseVideo"
              : hasImages
                ? "upload.screenshots.replaceFiles"
                : "upload.replaceVideo",
          )}
        </span>
      </Button>
    );

  const canAddMore = selectedImages.length < MAX_WEB_SCREENSHOTS;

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
          className={`product-source ${isDragging ? "product-source-active" : ""} ${hasSelection ? "product-source-selected" : ""} ${hasImages ? "product-source-screenshots" : ""} ${hasSelection && statusTone === "ready" ? "product-source-ready" : ""} ${hasSelection && statusTone === "error" ? "product-source-error" : ""}`}
          data-testid="upload-dropzone"
          onClick={() => {
            if (!supportsNativeImport && !hasSelection) {
              openFilePicker("replace");
            }
          }}
        >
          {hasImages ? (
            <>
              <div className="product-screenshots-header">
                <div>
                  <span
                    className={`product-ready-pill product-ready-pill--${statusTone}`}
                  >
                    {statusTone === "ready" && (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{t(sourceTitle)}</span>
                  </span>
                </div>
                <div className="product-screenshots-title-row">
                  <h2 data-testid="screenshots-selected-heading">
                    {t("upload.screenshots.selectedCount", {
                      count: selectedImages.length,
                    })}
                  </h2>
                  <div className="product-meta-chips">
                    <span className="product-meta-chip">
                      {imageValidation.formatLabel
                        ? t("upload.screenshots.formatCount", {
                            count: selectedImages.length,
                            format: imageValidation.formatLabel,
                          })
                        : t("upload.screenshots.imageCount", {
                            count: selectedImages.length,
                          })}
                    </span>
                    {imageValidation.uniformDimensions && (
                      <span className="product-meta-chip">
                        {t("upload.meta.resolution", {
                          width: imageValidation.uniformDimensions.width,
                          height: imageValidation.uniformDimensions.height,
                        })}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div
                className="product-screenshots-grid"
                data-testid="screenshot-strip"
              >
                {selectedImages.map((item, index) => {
                  const isMismatched = imageValidation.mismatchedIds.has(
                    item.id,
                  );
                  const isUnreadable = item.status === "unreadable";
                  const hasItemError = isMismatched || isUnreadable;

                  return (
                    <div
                      key={item.id}
                      data-testid={`screenshot-item-${index}`}
                      className={`product-screenshot-item ${hasItemError ? "product-screenshot-item--error" : ""} ${draggedIndex === index ? "product-screenshot-item--dragging" : ""} ${dropTargetIndex === index && draggedIndex !== index ? "product-screenshot-item--drop-target" : ""}`}
                      draggable
                      onDragStart={(event) => {
                        setDraggedIndex(index);
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(
                          REORDER_DRAG_MIME,
                          String(index),
                        );
                      }}
                      onDragOver={(event) => {
                        if (!isInternalReorderDrag(event)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        event.dataTransfer.dropEffect = "move";
                        setDropTargetIndex(index);
                      }}
                      onDragLeave={() => {
                        if (dropTargetIndex === index) {
                          setDropTargetIndex(null);
                        }
                      }}
                      onDrop={(event) => {
                        if (!isInternalReorderDrag(event)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const fromRaw =
                          draggedIndex ??
                          Number(event.dataTransfer.getData(REORDER_DRAG_MIME));
                        if (
                          Number.isInteger(fromRaw) &&
                          fromRaw >= 0 &&
                          fromRaw !== index
                        ) {
                          onImagesReorder?.(fromRaw, index);
                        }
                        setDraggedIndex(null);
                        setDropTargetIndex(null);
                      }}
                      onDragEnd={() => {
                        setDraggedIndex(null);
                        setDropTargetIndex(null);
                      }}
                    >
                      <div className="product-screenshot-frame">
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="product-screenshot-img"
                        />
                        <span className="product-screenshot-badge">
                          {index + 1}
                        </span>
                        <button
                          type="button"
                          className="product-screenshot-remove"
                          aria-label={t("upload.screenshots.removeItem", {
                            index: index + 1,
                          })}
                          onClick={(event) => {
                            event.stopPropagation();
                            onImageRemove?.(item.id);
                          }}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {isUnreadable ? (
                          <span className="product-screenshot-error-tag">
                            {t("upload.screenshots.unreadableBadge")}
                          </span>
                        ) : isMismatched ? (
                          <span className="product-screenshot-error-tag">
                            {t("upload.screenshots.widthMismatchBadge")}
                          </span>
                        ) : null}
                      </div>

                      <div className="product-screenshot-controls">
                        <button
                          type="button"
                          className="product-screenshot-reorder-btn"
                          disabled={index === 0}
                          aria-label={t("upload.screenshots.moveEarlier", {
                            index: index + 1,
                          })}
                          onClick={(event) => {
                            event.stopPropagation();
                            onImagesReorder?.(index, index - 1);
                          }}
                        >
                          <ChevronLeft
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </button>
                        <span
                          className="product-screenshot-drag-handle"
                          aria-label={t("upload.screenshots.dragToReorder", {
                            index: index + 1,
                          })}
                          title={t("upload.screenshots.dragToReorder", {
                            index: index + 1,
                          })}
                        >
                          <GripHorizontal
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                        </span>
                        <button
                          type="button"
                          className="product-screenshot-reorder-btn"
                          disabled={index === selectedImages.length - 1}
                          aria-label={t("upload.screenshots.moveLater", {
                            index: index + 1,
                          })}
                          onClick={(event) => {
                            event.stopPropagation();
                            onImagesReorder?.(index, index + 1);
                          }}
                        >
                          <ChevronRight
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {canAddMore && (
                  <div className="product-screenshot-item">
                    <button
                      type="button"
                      data-testid="add-more-screenshots"
                      className="product-screenshot-add-tile"
                      disabled={supportsNativeImport && isPickingNativeVideo}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (supportsNativeImport) {
                          void (onAddMorePhotos ?? onAddMoreFiles)?.();
                        } else {
                          openFilePicker("append");
                        }
                      }}
                    >
                      <Plus className="h-5 w-5" aria-hidden="true" />
                      <span>{t("upload.screenshots.addMore")}</span>
                    </button>
                    <span
                      className="product-screenshot-add-spacer"
                      aria-hidden="true"
                    />
                  </div>
                )}
              </div>
            </>
          ) : selectedVideo ? (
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
        {hasSelection && (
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
          multiple
          accept="video/mp4,video/quicktime,video/*,image/png,image/jpeg,image/webp"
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
          staticFeedback && (
            <p role="alert" className="product-action-feedback">
              {t(staticFeedback.key, staticFeedback.params)}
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
              ((hasGenerationFailure || generationFailed) &&
              !recordingUnreadable ? (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              ))}
            <span>{t(engineFailed ? "upload.reloadPage" : actionLabel)}</span>
          </Button>
          {hasSelection && (
            <Button
              variant="ghost"
              onClick={handleClear}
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
