import { Check, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

interface ProcessingViewProps {
  progress: number;
  onCancel?: () => void;
  isCancelling?: boolean;
}

const MILESTONES = [
  { key: "read", start: 0, doneAt: 30 },
  { key: "detect", start: 30, doneAt: 50 },
  { key: "select", start: 50, doneAt: 85 },
  { key: "stitch", start: 85, doneAt: 100 },
] as const;

export function ProcessingView({
  progress,
  onCancel,
  isCancelling = false,
}: ProcessingViewProps) {
  const { t } = useTranslation();
  const value = Number.isFinite(progress)
    ? Math.min(100, Math.max(0, Math.round(progress)))
    : 0;
  const stage =
    value < 10
      ? "preparing"
      : value < 30
        ? "extracting"
        : value < 50
          ? "finding"
          : value < 70
            ? "selecting"
            : value < 85
              ? "filtering"
              : value < 95
                ? "stitching"
                : "generating";

  let trackDashArray: string | null = null;
  let trackDashOffset = 0;
  if (value <= 0) {
    trackDashArray = "100 0";
    trackDashOffset = 0;
  } else if (value < 90) {
    const gap = 5;
    const trackLen = Math.max(0, 95 - value - gap);
    if (trackLen > 0) {
      trackDashArray = `${trackLen} ${100 - trackLen}`;
      trackDashOffset = -(value + gap);
    }
  } else if (value < 100) {
    const trackLen = Math.max(0, 100 - value - 4);
    if (trackLen > 0) {
      trackDashArray = `${trackLen} ${100 - trackLen}`;
      trackDashOffset = -(value + 2);
    }
  }

  return (
    <div className="product-route">
      <Card
        data-testid="processing-stage-card"
        className="app-stage-card product-processing-stage"
      >
        <div className="product-processing-layout">
          <div
            className="product-progress"
            role="progressbar"
            aria-label={t("processing.title")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={value}
          >
            <svg viewBox="0 0 160 160" aria-hidden="true">
              {trackDashArray && (
                <circle
                  className="product-progress-track"
                  cx="80"
                  cy="80"
                  r="66"
                  pathLength={100}
                  strokeDasharray={trackDashArray}
                  strokeDashoffset={trackDashOffset}
                />
              )}
              {value > 0 && (
                <circle
                  className="product-progress-value"
                  cx="80"
                  cy="80"
                  r="66"
                  pathLength={100}
                  strokeDasharray={`${value} ${100 - value}`}
                  strokeDashoffset={0}
                />
              )}
              {value < 96 && (
                <circle
                  className="product-progress-stop"
                  cx="142.8"
                  cy="59.6"
                  r="2.8"
                />
              )}
            </svg>
            <span className="product-progress-pct" aria-hidden="true">
              {value}
              <small>%</small>
            </span>
          </div>

          <div className="product-processing-info">
            <p className="product-progress-stage" aria-live="polite">
              {t(`processing.stages.${stage}`)}
            </p>
            <div className="product-seg-bar" aria-hidden="true">
              {MILESTONES.map((milestone) => {
                const isDone = value >= milestone.doneAt;
                const isActive = !isDone && value >= milestone.start;
                return (
                  <div
                    key={milestone.key}
                    className={`product-seg-pill ${isDone ? "product-seg-pill--done" : isActive ? "product-seg-pill--active" : ""}`}
                  />
                );
              })}
            </div>
            <ol className="product-milestones" aria-hidden="true">
              {MILESTONES.map((milestone) => {
                const isDone = value >= milestone.doneAt;
                const isActive = !isDone && value >= milestone.start;
                return (
                  <li
                    key={milestone.key}
                    className={`product-milestone ${isDone ? "product-milestone--done" : isActive ? "product-milestone--active" : ""}`}
                  >
                    {isDone ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                    <span>{t(`processing.milestones.${milestone.key}`)}</span>
                  </li>
                );
              })}
            </ol>
            <p className="product-keep-open-pill">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("processing.keepOpen")}</span>
            </p>
            {onCancel && (
              <Button
                type="button"
                variant="outline"
                data-testid="processing-cancel-button"
                className="product-processing-cancel"
                disabled={isCancelling}
                onClick={onCancel}
              >
                {t(
                  isCancelling ? "processing.cancelling" : "processing.cancel",
                )}
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
