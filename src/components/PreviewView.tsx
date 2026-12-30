import { useEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  Copy,
  Download,
  Share2,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { ExportOptionsSheet } from "./ExportOptionsSheet";
import { ImageWithFallback } from "./figma/ImageWithFallback";
import {
  DEFAULT_EXPORT_OPTIONS,
  type ExportOptions,
} from "../lib/export-engine";
import { shareGeneratedImage, supportsImageSharing } from "../lib/native-media";

interface PreviewViewProps {
  imageUrl: string;
  imageDimensions?: { width: number; height: number };
  onDownload: () => Promise<void> | void;
  onReset: () => void;
  onShare?: () => Promise<void>;
  onCustomExport?: (options: ExportOptions) => Promise<void>;
  onCustomShare?: (options: ExportOptions) => Promise<void>;
  isNativeSave?: boolean;
}

function canCopyImageToClipboard(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

export function PreviewView({
  imageUrl,
  imageDimensions,
  onDownload,
  onReset,
  onShare,
  onCustomExport,
  onCustomShare,
  isNativeSave = false,
}: PreviewViewProps) {
  const { t } = useTranslation();
  const canShare = supportsImageSharing();
  const [canCopy, setCanCopy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [isExportSheetOpen, setIsExportSheetOpen] = useState(false);
  const [exportOptions, setExportOptions] = useState<ExportOptions>(
    DEFAULT_EXPORT_OPTIONS,
  );
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [detectedDimensions, setDetectedDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const effectiveWidth =
    imageDimensions?.width ?? detectedDimensions?.width ?? 720;
  const effectiveHeight =
    imageDimensions?.height ?? detectedDimensions?.height ?? 1280;

  useEffect(() => {
    setCanCopy(canCopyImageToClipboard());
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const toggleZoom = () => setZoom((value) => (value === 1 ? 2 : 1));

  const handleCopy = async () => {
    try {
      const response = await fetch(imageUrl);
      const blob = await response.blob();
      await navigator.clipboard.write([
        new ClipboardItem({ [blob.type || "image/png"]: blob }),
      ]);
      setCopied(true);
      toast.success(t("preview.copy.success"));
    } catch (error) {
      console.error("Failed to copy image:", error);
      toast.error(t("preview.copy.failed"));
    }
  };

  const handleShare = async () => {
    if (!canShare) {
      toast.error(t("preview.share.unsupported"));
      return;
    }

    setShareFailed(false);
    try {
      if (onShare) {
        await onShare();
      } else {
        await shareGeneratedImage(imageUrl, {
          title: t("preview.share.title"),
          text: t("preview.share.text"),
          fileName: "long-screenshot.png",
        });
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setShareFailed(true);
      }
    }
  };

  const handleSheetDownload = async (options: ExportOptions) => {
    setExportError(null);
    setIsExporting(true);
    try {
      if (onCustomExport) {
        await onCustomExport(options);
      } else {
        await onDownload();
      }
      setIsExportSheetOpen(false);
    } catch {
      setExportError(t("preview.export.failed"));
    } finally {
      setIsExporting(false);
    }
  };

  const handleSheetShare = async (options: ExportOptions) => {
    if (!canShare) {
      toast.error(t("preview.share.unsupported"));
      return;
    }

    setExportError(null);
    setIsExporting(true);
    try {
      if (onCustomShare) {
        await onCustomShare(options);
      } else {
        await handleShare();
      }
      setIsExportSheetOpen(false);
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setExportError(t("preview.share.failed"));
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="product-route product-preview-route">
      <header className="product-preview-header">
        <Button
          onClick={onReset}
          aria-label={t("preview.actions.startOver")}
          variant="ghost"
          className="product-new-capture"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("preview.actions.new")}</span>
        </Button>
        <h1>{t("app.routes.preview.title")}</h1>
        <Button
          type="button"
          variant="ghost"
          className="product-zoom-toggle"
          data-zoomed={zoom === 2 ? "true" : "false"}
          onClick={toggleZoom}
          aria-label={
            zoom === 1
              ? t("preview.actions.zoomIn")
              : t("preview.actions.zoomOut")
          }
          aria-pressed={zoom === 2}
        >
          {zoom === 1 ? (
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          )}
          <span className="product-zoom-label">{zoom === 1 ? "1×" : "2×"}</span>
        </Button>
      </header>
      <Card
        data-testid="preview-stage-card"
        className="app-stage-card product-preview-stage"
      >
        <div
          className="product-image-scroll"
          tabIndex={0}
          role="region"
          aria-label={t("preview.result.alt")}
          aria-description={t("preview.result.zoomHint")}
          onDoubleClick={toggleZoom}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              toggleZoom();
            }
          }}
        >
          <ImageWithFallback
            src={imageUrl}
            alt={t("preview.result.alt")}
            className="product-image"
            data-zoom={zoom}
            onLoad={(event) => {
              const target = event.currentTarget;
              if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                setDetectedDimensions({
                  width: target.naturalWidth,
                  height: target.naturalHeight,
                });
              }
            }}
          />
        </div>
      </Card>
      <div data-testid="preview-action-bar" className="app-actions-tray">
        {shareFailed && (
          <p role="alert" className="product-action-feedback">
            {t("preview.share.failed")}
          </p>
        )}
        <div
          className="product-export-actions"
          role="toolbar"
          aria-label={t("preview.actions.download")}
        >
          <Button
            onClick={() => {
              setShareFailed(false);
              void onDownload();
            }}
            className="app-primary-action product-dock-action"
          >
            <Download aria-hidden="true" />
            <span>
              {isNativeSave
                ? t("preview.actions.save")
                : t("preview.actions.download")}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="preview-export-options-btn"
            aria-label={t("preview.actions.exportOptions")}
            aria-haspopup="dialog"
            aria-expanded={isExportSheetOpen}
            onClick={() => {
              setShareFailed(false);
              setExportError(null);
              setIsExportSheetOpen(true);
            }}
            className="app-secondary-action product-dock-action product-dock-tonal"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            <span>{t("preview.actions.exportOptionsShort")}</span>
          </Button>
          {canCopy && !isNativeSave && (
            <Button
              type="button"
              onClick={() => void handleCopy()}
              variant="outline"
              className="app-secondary-action product-dock-action product-dock-tonal"
            >
              {copied ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {copied
                  ? t("preview.actions.copied")
                  : t("preview.actions.copy")}
              </span>
            </Button>
          )}
          {canShare && (
            <Button
              onClick={handleShare}
              variant="outline"
              className="app-secondary-action product-dock-action product-dock-tonal"
            >
              <Share2 aria-hidden="true" />
              <span>{t("preview.actions.share")}</span>
            </Button>
          )}
        </div>
      </div>
      <ExportOptionsSheet
        open={isExportSheetOpen}
        onClose={() => setIsExportSheetOpen(false)}
        options={exportOptions}
        onChange={(next) => {
          setExportError(null);
          setExportOptions(next);
        }}
        imageWidth={effectiveWidth}
        imageHeight={effectiveHeight}
        canShare={canShare}
        isExporting={isExporting}
        errorMessage={exportError}
        onDownload={handleSheetDownload}
        onShare={handleSheetShare}
      />
    </div>
  );
}
