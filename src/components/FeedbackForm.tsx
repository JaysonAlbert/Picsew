import { useMemo, useState, type FormEvent } from "react";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { trackEvent } from "../lib/analytics";
import { ANALYTICS_EVENTS } from "../lib/analytics-events";
import {
  buildGitHubFeedbackUrl,
  FeedbackValidationError,
  getBrowserFeedbackContext,
  getFeedbackAppVersion,
  submitFeedback,
  type GitHubFeedbackUrlResult,
} from "../lib/feedback-client";
import {
  FEEDBACK_ERROR_MESSAGE_MAX_LENGTH,
  FEEDBACK_FEATURE_FIELD_MAX_LENGTH,
  FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
  FEEDBACK_MESSAGE_MAX_LENGTH,
  FEEDBACK_MESSAGE_MIN_LENGTH,
  validateFeedbackSubmission,
  type FeedbackFieldError,
  type FeedbackFieldErrors,
  type FeedbackFieldName,
  type FeedbackSeverity,
  type FeedbackStage,
  type FeedbackSubmission,
} from "../lib/feedback";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";

type FeedbackCategory = "bug_report" | "feature_request" | "processing_failure";

type VideoMetadata = {
  durationSeconds?: number;
  width?: number;
  height?: number;
};

interface FeedbackFormProps {
  currentStep: "upload" | "processing" | "preview";
  videoMetadata: VideoMetadata;
  lastProcessingError: string | null;
  processingLogs: string[];
  onCancel?: () => void;
  submitClassName?: string;
  cancelClassName?: string;
}

const DEFAULT_CATEGORY: FeedbackCategory = "bug_report";
const DEFAULT_SEVERITY: FeedbackSeverity = "major";

export const getDefaultFeedbackStage = (
  step: FeedbackFormProps["currentStep"],
): FeedbackStage => {
  switch (step) {
    case "processing":
      return "processing";
    case "preview":
      return "preview";
    default:
      return "upload";
  }
};

export function FeedbackForm({
  currentStep,
  videoMetadata,
  lastProcessingError,
  processingLogs,
  onCancel,
  submitClassName = "",
  cancelClassName = "",
}: FeedbackFormProps) {
  const { t, i18n } = useTranslation();
  const [category, setCategory] = useState<FeedbackCategory>(
    lastProcessingError ? "processing_failure" : DEFAULT_CATEGORY,
  );
  const [stage, setStage] = useState<FeedbackStage>(
    getDefaultFeedbackStage(currentStep),
  );
  const [severity, setSeverity] = useState<FeedbackSeverity>(DEFAULT_SEVERITY);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [useCase, setUseCase] = useState("");
  const [requestedFeature, setRequestedFeature] = useState("");
  const [willingToTestBeta, setWillingToTestBeta] = useState(false);
  const [errorMessage, setErrorMessage] = useState(lastProcessingError || "");
  const [fieldErrors, setFieldErrors] = useState<FeedbackFieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [localFallback, setLocalFallback] =
    useState<GitHubFeedbackUrlResult | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">(
    "idle",
  );

  const logExcerpt = useMemo(
    () => processingLogs.join("\n").slice(0, 12000),
    [processingLogs],
  );

  const hasVideoMetadata =
    typeof videoMetadata.durationSeconds === "number" ||
    (typeof videoMetadata.width === "number" &&
      typeof videoMetadata.height === "number");
  const hasLogs = processingLogs.length > 0;
  const showDiagnostics =
    (category === "bug_report" || category === "processing_failure") &&
    (hasVideoMetadata || hasLogs);

  const diagnosticParts = useMemo(() => {
    const parts: string[] = [];
    if (typeof videoMetadata.durationSeconds === "number") {
      parts.push(
        t("feedback.contextDuration", {
          duration: videoMetadata.durationSeconds.toFixed(1),
        }),
      );
    }
    if (
      typeof videoMetadata.width === "number" &&
      typeof videoMetadata.height === "number"
    ) {
      parts.push(
        t("feedback.contextResolution", {
          width: videoMetadata.width,
          height: videoMetadata.height,
        }),
      );
    }
    if (processingLogs.length > 0) {
      parts.push(
        t("feedback.contextLogs", {
          logs: processingLogs.length,
        }),
      );
    }
    return parts;
  }, [
    processingLogs.length,
    t,
    videoMetadata.durationSeconds,
    videoMetadata.height,
    videoMetadata.width,
  ]);

  const getLocalizedFieldError = (
    error?: FeedbackFieldError,
  ): string | null => {
    if (!error) return null;
    switch (error.code) {
      case "message_too_short":
        return t("feedback.validation.messageMin", {
          min: FEEDBACK_MESSAGE_MIN_LENGTH,
        });
      case "message_too_long":
        return t("feedback.validation.messageMax", {
          max: FEEDBACK_MESSAGE_MAX_LENGTH,
        });
      case "use_case_too_short":
        return t("feedback.validation.useCaseMin", {
          min: FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
        });
      case "use_case_too_long":
        return t("feedback.validation.useCaseMax", {
          max: FEEDBACK_FEATURE_FIELD_MAX_LENGTH,
        });
      case "requested_feature_too_short":
        return t("feedback.validation.requestedFeatureMin", {
          min: FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
        });
      case "requested_feature_too_long":
        return t("feedback.validation.requestedFeatureMax", {
          max: FEEDBACK_FEATURE_FIELD_MAX_LENGTH,
        });
      case "error_message_required":
        return t("feedback.validation.errorMessageRequired");
      case "error_message_too_long":
        return t("feedback.validation.errorMessageMax", {
          max: FEEDBACK_ERROR_MESSAGE_MAX_LENGTH,
        });
      case "email_invalid":
        return t("feedback.validation.emailInvalid");
      default:
        return t("feedback.validation.summary");
    }
  };

  const clearFieldError = (field: FeedbackFieldName) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const buildPayload = (): FeedbackSubmission => {
    const commonPayload = {
      platform: "web" as const,
      appVersion: getFeedbackAppVersion(),
      locale: i18n.resolvedLanguage || i18n.language || "en",
      email,
      message,
      ...getBrowserFeedbackContext(),
    };

    if (category === "feature_request") {
      return {
        ...commonPayload,
        category,
        useCase,
        requestedFeature,
        willingToTestBeta,
      };
    }

    if (category === "processing_failure") {
      return {
        ...commonPayload,
        category,
        stage,
        errorMessage,
        memoryMode: /iPad|iPhone|iPod/.test(navigator.userAgent)
          ? ("ios_safe" as const)
          : ("default" as const),
        videoDurationSeconds: videoMetadata.durationSeconds,
        videoWidth: videoMetadata.width,
        videoHeight: videoMetadata.height,
        logExcerpt: logExcerpt || undefined,
      };
    }

    return {
      ...commonPayload,
      category,
      stage,
      severity,
      videoDurationSeconds: videoMetadata.durationSeconds,
      videoWidth: videoMetadata.width,
      videoHeight: videoMetadata.height,
      logExcerpt: logExcerpt || undefined,
    };
  };

  const buildCurrentGitHubDraft = (): GitHubFeedbackUrlResult =>
    buildGitHubFeedbackUrl({
      category,
      stage:
        category === "bug_report" || category === "processing_failure"
          ? stage
          : undefined,
      severity: category === "bug_report" ? severity : undefined,
      useCase: category === "feature_request" ? useCase : undefined,
      requestedFeature:
        category === "feature_request" ? requestedFeature : undefined,
      willingToTestBeta:
        category === "feature_request" ? willingToTestBeta : undefined,
      errorMessage:
        category === "processing_failure" ? errorMessage : undefined,
      message,
      email,
      appVersion: getFeedbackAppVersion(),
      locale: i18n.resolvedLanguage || i18n.language || "en",
      videoDurationSeconds:
        category === "bug_report" || category === "processing_failure"
          ? videoMetadata.durationSeconds
          : undefined,
      videoWidth:
        category === "bug_report" || category === "processing_failure"
          ? videoMetadata.width
          : undefined,
      videoHeight:
        category === "bug_report" || category === "processing_failure"
          ? videoMetadata.height
          : undefined,
      logExcerpt:
        category === "bug_report" || category === "processing_failure"
          ? logExcerpt
          : undefined,
    });

  const handleCopyReport = async (reportText: string) => {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setCopyStatus("failed");
        return;
      }
      await navigator.clipboard.writeText(reportText);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  };

  const handleOpenGitHubFromForm = () => {
    const draft = buildCurrentGitHubDraft();
    setCopyStatus("idle");
    if (draft.truncated) {
      setLocalFallback(draft);
    }
    window.open(draft.url, "_blank", "noopener,noreferrer");
  };

  const resetForm = (preserveMessages = false) => {
    setCategory(lastProcessingError ? "processing_failure" : DEFAULT_CATEGORY);
    setStage(getDefaultFeedbackStage(currentStep));
    setSeverity(DEFAULT_SEVERITY);
    setEmail("");
    setMessage("");
    setUseCase("");
    setRequestedFeature("");
    setWillingToTestBeta(false);
    setErrorMessage(lastProcessingError || "");
    setFieldErrors({});
    if (!preserveMessages) {
      setSubmitMessage(null);
      setSubmitError(null);
      setLocalFallback(null);
      setCopyStatus("idle");
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitMessage(null);
    setLocalFallback(null);
    setCopyStatus("idle");

    const payload = buildPayload();
    const validation = validateFeedbackSubmission(payload);
    if (!validation.success) {
      setFieldErrors(validation.fieldErrors);
      if (Object.keys(validation.fieldErrors).length === 0) {
        setSubmitError(t("feedback.validation.summary"));
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const result = await submitFeedback(validation.data);
      trackEvent(ANALYTICS_EVENTS.feedbackSubmitted, {
        feedback_category: category,
        feedback_mode: result.mode,
      });

      const savedFallback =
        result.mode === "local_queue"
          ? buildGitHubFeedbackUrl({
              category: result.record.category,
              stage: "stage" in result.record ? result.record.stage : undefined,
              severity:
                "severity" in result.record
                  ? result.record.severity
                  : undefined,
              useCase:
                "useCase" in result.record ? result.record.useCase : undefined,
              requestedFeature:
                "requestedFeature" in result.record
                  ? result.record.requestedFeature
                  : undefined,
              willingToTestBeta:
                "willingToTestBeta" in result.record
                  ? result.record.willingToTestBeta
                  : undefined,
              errorMessage:
                "errorMessage" in result.record
                  ? result.record.errorMessage
                  : undefined,
              message: result.record.message,
              email: result.record.email,
              appVersion: result.record.appVersion,
              locale: result.record.locale,
              videoDurationSeconds:
                "videoDurationSeconds" in result.record
                  ? result.record.videoDurationSeconds
                  : undefined,
              videoWidth:
                "videoWidth" in result.record
                  ? result.record.videoWidth
                  : undefined,
              videoHeight:
                "videoHeight" in result.record
                  ? result.record.videoHeight
                  : undefined,
              logExcerpt:
                "logExcerpt" in result.record
                  ? result.record.logExcerpt
                  : undefined,
            })
          : null;

      resetForm(true);
      setLocalFallback(savedFallback);
      setSubmitMessage(
        result.mode === "remote"
          ? t("feedback.success.remote")
          : t("feedback.success.localQueue"),
      );
    } catch (error) {
      if (error instanceof FeedbackValidationError) {
        setFieldErrors(error.fieldErrors);
        if (Object.keys(error.fieldErrors).length === 0) {
          setSubmitError(t("feedback.validation.summary"));
        }
      } else {
        setSubmitError(t("feedback.error.generic"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const messageErrorText = getLocalizedFieldError(fieldErrors.message);
  const useCaseErrorText = getLocalizedFieldError(fieldErrors.useCase);
  const requestedFeatureErrorText = getLocalizedFieldError(
    fieldErrors.requestedFeature,
  );
  const errorMessageErrorText = getLocalizedFieldError(
    fieldErrors.errorMessage,
  );
  const emailErrorText = getLocalizedFieldError(fieldErrors.email);

  const trimmedMessageLength = message.trim().length;
  const trimmedUseCaseLength = useCase.trim().length;
  const trimmedRequestedFeatureLength = requestedFeature.trim().length;

  return (
    <form className="product-feedback-form" onSubmit={handleSubmit} noValidate>
      <div className="product-feedback-field">
        <Label htmlFor="feedback-category">
          {t("feedback.category.label")}
        </Label>
        <Select
          value={category}
          onValueChange={(value) => {
            setCategory(value as FeedbackCategory);
            setFieldErrors({});
            setSubmitError(null);
          }}
        >
          <SelectTrigger id="feedback-category">
            <SelectValue placeholder={t("feedback.category.placeholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="bug_report">
              {t("feedback.category.options.bugReport")}
            </SelectItem>
            <SelectItem value="feature_request">
              {t("feedback.category.options.featureRequest")}
            </SelectItem>
            <SelectItem value="processing_failure">
              {t("feedback.category.options.processingFailure")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {category === "bug_report" && (
        <div className="product-feedback-row-2">
          <div className="product-feedback-field">
            <Label htmlFor="feedback-stage">{t("feedback.stage.label")}</Label>
            <Select
              value={stage}
              onValueChange={(value) => setStage(value as FeedbackStage)}
            >
              <SelectTrigger id="feedback-stage">
                <SelectValue placeholder={t("feedback.stage.placeholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="upload">
                  {t("feedback.stage.upload")}
                </SelectItem>
                <SelectItem value="processing">
                  {t("feedback.stage.processing")}
                </SelectItem>
                <SelectItem value="preview">
                  {t("feedback.stage.preview")}
                </SelectItem>
                <SelectItem value="export">
                  {t("feedback.stage.export")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="product-feedback-field">
            <Label htmlFor="feedback-severity">
              {t("feedback.severity.label")}
            </Label>
            <Select
              value={severity}
              onValueChange={(value) => setSeverity(value as FeedbackSeverity)}
            >
              <SelectTrigger id="feedback-severity">
                <SelectValue placeholder={t("feedback.severity.placeholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="blocker">
                  {t("feedback.severity.blocker")}
                </SelectItem>
                <SelectItem value="major">
                  {t("feedback.severity.major")}
                </SelectItem>
                <SelectItem value="minor">
                  {t("feedback.severity.minor")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {category === "processing_failure" && (
        <div className="product-feedback-field">
          <Label htmlFor="feedback-stage">{t("feedback.stage.label")}</Label>
          <Select
            value={stage}
            onValueChange={(value) => setStage(value as FeedbackStage)}
          >
            <SelectTrigger id="feedback-stage">
              <SelectValue placeholder={t("feedback.stage.placeholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="upload">
                {t("feedback.stage.upload")}
              </SelectItem>
              <SelectItem value="processing">
                {t("feedback.stage.processing")}
              </SelectItem>
              <SelectItem value="preview">
                {t("feedback.stage.preview")}
              </SelectItem>
              <SelectItem value="export">
                {t("feedback.stage.export")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {category === "feature_request" && (
        <>
          <div className="product-feedback-field">
            <Label htmlFor="feedback-use-case">
              {t("feedback.useCase.label")}
            </Label>
            <Textarea
              id="feedback-use-case"
              value={useCase}
              onChange={(event) => {
                setUseCase(event.target.value);
                clearFieldError("useCase");
              }}
              placeholder={t("feedback.useCase.placeholder")}
              minLength={FEEDBACK_FEATURE_FIELD_MIN_LENGTH}
              aria-invalid={Boolean(useCaseErrorText)}
              aria-describedby="feedback-use-case-feedback"
              className={
                useCaseErrorText ? "product-feedback-input--error" : ""
              }
              rows={3}
            />
            <div
              id="feedback-use-case-feedback"
              className="product-feedback-field-meta"
            >
              {useCaseErrorText ? (
                <p className="product-feedback-field-error" role="alert">
                  {useCaseErrorText}
                </p>
              ) : (
                <span className="product-feedback-field-hint">
                  {t("feedback.validation.minCharactersHint", {
                    min: FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
                  })}
                </span>
              )}
              <span className="product-feedback-counter">
                {t("feedback.validation.counter", {
                  count: trimmedUseCaseLength,
                  min: FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
                })}
              </span>
            </div>
          </div>

          <div className="product-feedback-field">
            <Label htmlFor="feedback-requested-feature">
              {t("feedback.requestedFeature.label")}
            </Label>
            <Textarea
              id="feedback-requested-feature"
              value={requestedFeature}
              onChange={(event) => {
                setRequestedFeature(event.target.value);
                clearFieldError("requestedFeature");
              }}
              placeholder={t("feedback.requestedFeature.placeholder")}
              minLength={FEEDBACK_FEATURE_FIELD_MIN_LENGTH}
              aria-invalid={Boolean(requestedFeatureErrorText)}
              aria-describedby="feedback-requested-feature-feedback"
              className={
                requestedFeatureErrorText ? "product-feedback-input--error" : ""
              }
              rows={3}
            />
            <div
              id="feedback-requested-feature-feedback"
              className="product-feedback-field-meta"
            >
              {requestedFeatureErrorText ? (
                <p className="product-feedback-field-error" role="alert">
                  {requestedFeatureErrorText}
                </p>
              ) : (
                <span className="product-feedback-field-hint">
                  {t("feedback.validation.minCharactersHint", {
                    min: FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
                  })}
                </span>
              )}
              <span className="product-feedback-counter">
                {t("feedback.validation.counter", {
                  count: trimmedRequestedFeatureLength,
                  min: FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
                })}
              </span>
            </div>
          </div>

          <div className="product-feedback-consent">
            <input
              id="feedback-willing-to-test-beta"
              type="checkbox"
              className="product-feedback-consent-checkbox"
              checked={willingToTestBeta}
              onChange={(event) => setWillingToTestBeta(event.target.checked)}
            />
            <Label
              htmlFor="feedback-willing-to-test-beta"
              className="product-feedback-consent-label"
            >
              {t("feedback.willingToTestBeta.label")}
            </Label>
          </div>
        </>
      )}

      {category === "processing_failure" && (
        <div className="product-feedback-field">
          <Label htmlFor="feedback-error-message">
            {t("feedback.errorMessage.label")}
          </Label>
          <Textarea
            id="feedback-error-message"
            value={errorMessage}
            onChange={(event) => {
              setErrorMessage(event.target.value);
              clearFieldError("errorMessage");
            }}
            placeholder={t("feedback.errorMessage.placeholder")}
            aria-invalid={Boolean(errorMessageErrorText)}
            aria-describedby={
              errorMessageErrorText ? "feedback-error-message-error" : undefined
            }
            className={
              errorMessageErrorText ? "product-feedback-input--error" : ""
            }
            rows={3}
          />
          {errorMessageErrorText && (
            <p
              id="feedback-error-message-error"
              className="product-feedback-field-error"
              role="alert"
            >
              {errorMessageErrorText}
            </p>
          )}
        </div>
      )}

      <div className="product-feedback-field">
        <Label htmlFor="feedback-message">{t("feedback.message.label")}</Label>
        <Textarea
          id="feedback-message"
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
            clearFieldError("message");
          }}
          placeholder={t("feedback.message.placeholder")}
          minLength={FEEDBACK_MESSAGE_MIN_LENGTH}
          aria-invalid={Boolean(messageErrorText)}
          aria-describedby="feedback-message-feedback"
          className={messageErrorText ? "product-feedback-input--error" : ""}
          rows={3}
        />
        <div
          id="feedback-message-feedback"
          className="product-feedback-field-meta"
        >
          {messageErrorText ? (
            <p className="product-feedback-field-error" role="alert">
              {messageErrorText}
            </p>
          ) : (
            <span className="product-feedback-field-hint">
              {t("feedback.validation.minCharactersHint", {
                min: FEEDBACK_MESSAGE_MIN_LENGTH,
              })}
            </span>
          )}
          <span className="product-feedback-counter">
            {t("feedback.validation.counter", {
              count: trimmedMessageLength,
              min: FEEDBACK_MESSAGE_MIN_LENGTH,
            })}
          </span>
        </div>
      </div>

      <div className="product-feedback-field">
        <Label htmlFor="feedback-email">{t("feedback.email.label")}</Label>
        <Input
          id="feedback-email"
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            clearFieldError("email");
          }}
          placeholder={t("feedback.email.placeholder")}
          aria-invalid={Boolean(emailErrorText)}
          aria-describedby={emailErrorText ? "feedback-email-error" : undefined}
          className={emailErrorText ? "product-feedback-input--error" : ""}
        />
        {emailErrorText && (
          <p
            id="feedback-email-error"
            className="product-feedback-field-error"
            role="alert"
          >
            {emailErrorText}
          </p>
        )}
      </div>

      {showDiagnostics && diagnosticParts.length > 0 && (
        <div
          className="product-feedback-context"
          data-testid="feedback-diagnostics"
        >
          <p className="product-feedback-context-title">
            {t("feedback.contextTitle")}
          </p>
          <p>{diagnosticParts.join(" · ")}</p>
        </div>
      )}

      {(submitMessage || localFallback) && (
        <div
          role="status"
          className="product-feedback-banner product-feedback-banner--success space-y-2.5"
        >
          {submitMessage && <p>{submitMessage}</p>}
          {localFallback && (
            <div className="space-y-2">
              {localFallback.truncated && (
                <p className="text-xs opacity-90">
                  {t("feedback.github.truncatedNotice")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="sm" variant="outline">
                  <a
                    href={localFallback.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="feedback-github-link"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t("feedback.actions.openGitHub")}
                  </a>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleCopyReport(localFallback.fullReport)}
                  data-testid="feedback-copy-report"
                >
                  {copyStatus === "copied" ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      {t("feedback.actions.copied")}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      {t("feedback.actions.copyReport")}
                    </>
                  )}
                </Button>
              </div>
              {copyStatus === "failed" && (
                <p className="text-xs">{t("feedback.actions.copyFailed")}</p>
              )}
            </div>
          )}
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="product-feedback-banner product-feedback-banner--error"
        >
          {submitError}
        </div>
      )}

      <div className="product-feedback-actions">
        <div className="product-feedback-actions-primary">
          <Button
            type="submit"
            className={`product-feedback-submit ${submitClassName}`.trim()}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("feedback.submitting")}
              </>
            ) : (
              t("feedback.submit")
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="product-feedback-github"
            onClick={handleOpenGitHubFromForm}
          >
            {t("feedback.actions.openGitHub")}
          </Button>
        </div>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            className={`product-feedback-cancel ${cancelClassName}`.trim()}
            onClick={() => {
              onCancel();
              resetForm();
            }}
          >
            {t("feedback.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
