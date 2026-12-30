import { useEffect, useId, useMemo, useRef, type CSSProperties } from "react";
import { Download, Share2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import {
  calculatePdfPages,
  calculateSliceRanges,
  clampJpgQuality,
  estimateJpgSizeBytes,
  formatFileSize,
  MAX_JPG_QUALITY,
  MIN_JPG_QUALITY,
  SLICE_ASPECT_RATIOS,
  type ExportFormat,
  type ExportOptions,
} from "../lib/export-engine";

interface ExportOptionsSheetProps {
  open: boolean;
  onClose: () => void;
  options: ExportOptions;
  onChange: (next: ExportOptions) => void;
  imageWidth: number;
  imageHeight: number;
  canShare: boolean;
  isExporting: boolean;
  errorMessage: string | null;
  onDownload: (options: ExportOptions) => Promise<void> | void;
  onShare: (options: ExportOptions) => Promise<void> | void;
}

const FORMATS: readonly ExportFormat[] = ["png", "jpg", "pdf"] as const;

export function ExportOptionsSheet({
  open,
  onClose,
  options,
  onChange,
  imageWidth,
  imageHeight,
  canShare,
  isExporting,
  errorMessage,
  onDownload,
  onShare,
}: ExportOptionsSheetProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const qualityInputId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isExporting) {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isExporting, onClose]);

  const safeWidth = Math.max(1, imageWidth || 720);
  const safeHeight = Math.max(1, imageHeight || 1280);

  const sliceCount = useMemo(
    () =>
      calculateSliceRanges(safeWidth, safeHeight, options.sliceAspectRatio)
        .length,
    [safeWidth, safeHeight, options.sliceAspectRatio],
  );

  const pdfPageCount = useMemo(
    () => calculatePdfPages(safeWidth, safeHeight, options.pdfLayout).length,
    [safeWidth, safeHeight, options.pdfLayout],
  );

  const quality = clampJpgQuality(options.jpgQuality);
  const estimatedSizeLabel = useMemo(() => {
    const bytes = estimateJpgSizeBytes(safeWidth, safeHeight, quality);
    return formatFileSize(bytes);
  }, [safeWidth, safeHeight, quality]);

  if (!open) {
    return null;
  }

  const sliderPct =
    ((quality - MIN_JPG_QUALITY) / (MAX_JPG_QUALITY - MIN_JPG_QUALITY)) * 100;

  const isImageFormat = options.format === "png" || options.format === "jpg";
  const isSliced = isImageFormat && options.imageLayout === "slices";

  const primaryLabel = isExporting
    ? t("preview.export.exporting")
    : isSliced
      ? t("preview.export.saveSlices", { count: sliceCount })
      : t("preview.export.saveImage", {
          format: t(`preview.export.formats.${options.format}`),
        });

  return (
    <div
      className="product-export-backdrop"
      data-testid="export-options-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isExporting) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="export-options-sheet"
        className="product-export-sheet"
      >
        <div className="product-export-handle-wrap" aria-hidden="true">
          <div className="product-export-handle" />
        </div>

        <div className="product-export-header">
          <h2 id={titleId} className="product-export-title">
            {t("preview.export.title")}
          </h2>
          <Button
            ref={closeButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="product-export-close"
            onClick={onClose}
            disabled={isExporting}
            aria-label={t("preview.export.close")}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        <div className="product-export-body">
          {/* Format segmented control */}
          <div className="product-export-section">
            <div className="product-export-label">
              {t("preview.export.formatLabel")}
            </div>
            <div
              className="product-export-segmented"
              role="tablist"
              aria-label={t("preview.export.formatLabel")}
            >
              {FORMATS.map((format) => {
                const selected = options.format === format;
                return (
                  <button
                    key={format}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={isExporting}
                    data-testid={`export-format-${format}`}
                    className={`product-export-segment ${
                      selected ? "product-export-segment--active" : ""
                    }`}
                    onClick={() => onChange({ ...options, format })}
                  >
                    {t(`preview.export.formats.${format}`)}
                  </button>
                );
              })}
            </div>
            <p className="product-export-helper">
              {t(`preview.export.helpers.${options.format}`)}
            </p>
          </div>

          {/* JPG Quality slider */}
          {options.format === "jpg" && (
            <div
              className="product-export-section"
              data-testid="export-quality-section"
            >
              <div className="product-export-row-between">
                <label
                  htmlFor={qualityInputId}
                  className="product-export-label"
                >
                  {t("preview.export.qualityLabel")}
                </label>
                <span
                  className="product-export-quality-value"
                  data-testid="export-quality-value"
                >
                  {t("preview.export.estimatedSize", {
                    quality,
                    size: estimatedSizeLabel,
                  })}
                </span>
              </div>
              <div className="product-export-slider-wrap">
                <input
                  id={qualityInputId}
                  type="range"
                  min={MIN_JPG_QUALITY}
                  max={MAX_JPG_QUALITY}
                  step={1}
                  value={quality}
                  disabled={isExporting}
                  aria-label={t("preview.export.qualityLabel")}
                  className="product-export-slider"
                  style={
                    {
                      "--slider-pct": `${sliderPct}%`,
                    } as CSSProperties
                  }
                  onChange={(event) =>
                    onChange({
                      ...options,
                      jpgQuality: clampJpgQuality(Number(event.target.value)),
                    })
                  }
                />
              </div>
            </div>
          )}

          {/* Layout section */}
          <div className="product-export-section">
            <div className="product-export-label">
              {t("preview.export.layoutLabel")}
            </div>

            {isImageFormat ? (
              <>
                <div className="product-export-layout-grid">
                  <button
                    type="button"
                    disabled={isExporting}
                    aria-pressed={options.imageLayout === "single"}
                    data-testid="export-layout-single"
                    className={`product-export-layout-btn ${
                      options.imageLayout === "single"
                        ? "product-export-layout-btn--active"
                        : ""
                    }`}
                    onClick={() =>
                      onChange({ ...options, imageLayout: "single" })
                    }
                  >
                    {t("preview.export.layout.single")}
                  </button>
                  <button
                    type="button"
                    disabled={isExporting}
                    aria-pressed={options.imageLayout === "slices"}
                    data-testid="export-layout-slices"
                    className={`product-export-layout-btn ${
                      options.imageLayout === "slices"
                        ? "product-export-layout-btn--active"
                        : ""
                    }`}
                    onClick={() =>
                      onChange({ ...options, imageLayout: "slices" })
                    }
                  >
                    {t("preview.export.layout.slices")}
                  </button>
                </div>

                {options.imageLayout === "slices" && (
                  <div
                    className="product-export-slice-row"
                    data-testid="export-slice-options"
                  >
                    <div
                      className="product-export-ratio-chips"
                      role="group"
                      aria-label={t("preview.export.layout.slices")}
                    >
                      {SLICE_ASPECT_RATIOS.map((ratio) => {
                        const active = options.sliceAspectRatio === ratio;
                        return (
                          <button
                            key={ratio}
                            type="button"
                            disabled={isExporting}
                            aria-pressed={active}
                            data-testid={`export-ratio-${ratio}`}
                            className={`product-export-ratio-chip ${
                              active ? "product-export-ratio-chip--active" : ""
                            }`}
                            onClick={() =>
                              onChange({ ...options, sliceAspectRatio: ratio })
                            }
                          >
                            {ratio}
                          </button>
                        );
                      })}
                    </div>
                    <span
                      className="product-export-badge"
                      data-testid="export-slice-count"
                    >
                      {t("preview.export.sliceCount", { count: sliceCount })}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="product-export-layout-grid">
                  <button
                    type="button"
                    disabled={isExporting}
                    aria-pressed={options.pdfLayout === "single-page"}
                    data-testid="export-pdf-single-page"
                    className={`product-export-layout-btn ${
                      options.pdfLayout === "single-page"
                        ? "product-export-layout-btn--active"
                        : ""
                    }`}
                    onClick={() =>
                      onChange({ ...options, pdfLayout: "single-page" })
                    }
                  >
                    {t("preview.export.layout.singlePage")}
                  </button>
                  <button
                    type="button"
                    disabled={isExporting}
                    aria-pressed={options.pdfLayout === "paginated-a4"}
                    data-testid="export-pdf-paginated-a4"
                    className={`product-export-layout-btn ${
                      options.pdfLayout === "paginated-a4"
                        ? "product-export-layout-btn--active"
                        : ""
                    }`}
                    onClick={() =>
                      onChange({ ...options, pdfLayout: "paginated-a4" })
                    }
                  >
                    {t("preview.export.layout.paginatedA4")}
                  </button>
                </div>

                {options.pdfLayout === "paginated-a4" && (
                  <div className="product-export-pdf-meta">
                    <span
                      className="product-export-badge"
                      data-testid="export-pdf-page-count"
                    >
                      {t("preview.export.pageCount", { count: pdfPageCount })}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {errorMessage && (
            <p role="alert" className="product-action-feedback">
              {errorMessage}
            </p>
          )}
        </div>

        <div className="product-export-footer">
          <Button
            type="button"
            disabled={isExporting}
            data-testid="export-sheet-save"
            className="app-primary-action product-export-footer-save"
            onClick={() => void onDownload(options)}
          >
            <Download className="h-4.5 w-4.5" aria-hidden="true" />
            <span>{primaryLabel}</span>
          </Button>
          {canShare && (
            <Button
              type="button"
              variant="outline"
              disabled={isExporting}
              data-testid="export-sheet-share"
              className="app-secondary-action product-dock-tonal product-export-footer-share"
              onClick={() => void onShare(options)}
            >
              <Share2 className="h-4.5 w-4.5" aria-hidden="true" />
              <span>{t("preview.actions.share")}</span>
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
