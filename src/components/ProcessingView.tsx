import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "./ui/card";

interface ProcessingViewProps {
  progress: number;
}

const MILESTONES = [
  { key: "read", start: 0, doneAt: 30 },
  { key: "detect", start: 30, doneAt: 50 },
  { key: "select", start: 50, doneAt: 85 },
  { key: "stitch", start: 85, doneAt: 100 },
] as const;

export function ProcessingView({ progress }: ProcessingViewProps) {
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
              <defs>
                <linearGradient
                  id="picsew-progress-gradient"
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="100%"
                >
                  <stop offset="0%" stopColor="var(--product-accent)" />
                  <stop
                    offset="100%"
                    stopColor="var(--product-accent-secondary)"
                  />
                </linearGradient>
              </defs>
              <circle
                className="product-progress-track"
                cx="80"
                cy="80"
                r="68"
              />
              <circle
                className="product-progress-value"
                cx="80"
                cy="80"
                r="68"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset={100 - value}
              />
            </svg>
            <div className="product-progress-scan" aria-hidden="true" />
            <span aria-hidden="true">{value}%</span>
          </div>

          <div className="product-processing-info">
            <p className="product-progress-stage" aria-live="polite">
              {t(`processing.stages.${stage}`)}
            </p>
            <ol className="product-milestones" aria-hidden="true">
              {MILESTONES.map((milestone) => {
                const isDone = value >= milestone.doneAt;
                const isActive = !isDone && value >= milestone.start;
                return (
                  <li
                    key={milestone.key}
                    className={`product-milestone ${isDone ? "product-milestone--done" : isActive ? "product-milestone--active" : ""}`}
                  >
                    <span className="product-milestone-dot">
                      {isDone ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span>{t(`processing.milestones.${milestone.key}`)}</span>
                  </li>
                );
              })}
            </ol>
            <p className="product-caption">{t("processing.keepOpen")}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
