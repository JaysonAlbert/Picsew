import {
  feedbackStorageRecordSchema,
  validateFeedbackSubmission,
  type FeedbackFieldErrors,
  type FeedbackStorageRecord,
  type FeedbackSubmission,
} from "./feedback";

const FEEDBACK_QUEUE_STORAGE_KEY = "picsew_feedback_queue";
export const GITHUB_FEEDBACK_ISSUE_BASE_URL =
  "https://github.com/JaysonAlbert/Picsew/issues/new";
export const GITHUB_FEEDBACK_MAX_URL_LENGTH = 5800;

export class FeedbackValidationError extends Error {
  readonly fieldErrors: FeedbackFieldErrors;

  constructor(fieldErrors: FeedbackFieldErrors, message: string) {
    super(message);
    this.name = "FeedbackValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export type FeedbackSubmitResult = {
  mode: "remote" | "local_queue";
  record: FeedbackStorageRecord;
};

export type GitHubFeedbackDraftInput = {
  category: FeedbackSubmission["category"];
  stage?: string;
  severity?: string;
  useCase?: string;
  requestedFeature?: string;
  willingToTestBeta?: boolean;
  errorMessage?: string;
  message: string;
  email?: string;
  appVersion?: string;
  locale?: string;
  videoDurationSeconds?: number;
  videoWidth?: number;
  videoHeight?: number;
  logExcerpt?: string;
};

export type GitHubFeedbackUrlResult = {
  url: string;
  title: string;
  fullReport: string;
  truncated: boolean;
};

const trimValue = (value: string, maxLength: number) =>
  value.slice(0, maxLength);

const CATEGORY_TITLE_PREFIX: Record<FeedbackSubmission["category"], string> = {
  bug_report: "[Bug]",
  feature_request: "[Feature]",
  processing_failure: "[Processing Failure]",
};

const CATEGORY_LABEL: Record<FeedbackSubmission["category"], string> = {
  bug_report: "Bug report",
  feature_request: "Feature request",
  processing_failure: "Processing failure",
};

const buildIssueTitle = (input: GitHubFeedbackDraftInput): string => {
  const prefix = CATEGORY_TITLE_PREFIX[input.category];
  const candidate =
    input.category === "feature_request"
      ? input.requestedFeature?.trim() || input.message.trim()
      : input.category === "processing_failure"
        ? input.errorMessage?.trim() || input.message.trim()
        : input.message.trim();
  const firstLine = candidate.split(/\r?\n/)[0]?.trim() || "";
  if (!firstLine) {
    return `${prefix} Picsew web feedback`;
  }
  const summary =
    firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine;
  return `${prefix} ${summary}`;
};

const buildReportSections = (
  input: GitHubFeedbackDraftInput,
  logOverride?: string,
): string => {
  const lines: string[] = [`Category: ${CATEGORY_LABEL[input.category]}`];

  if (input.category === "bug_report") {
    if (input.stage) lines.push(`Stage: ${input.stage}`);
    if (input.severity) lines.push(`Severity: ${input.severity}`);
  } else if (input.category === "processing_failure") {
    if (input.stage) lines.push(`Stage: ${input.stage}`);
  }

  if (input.appVersion) {
    lines.push(`App Version: ${input.appVersion}`);
  }
  if (input.locale) {
    lines.push(`Locale: ${input.locale}`);
  }
  if (input.email?.trim()) {
    lines.push(`Contact: ${input.email.trim()}`);
  }

  if (input.category === "feature_request") {
    if (input.useCase?.trim()) {
      lines.push("", "## Use Case", input.useCase.trim());
    }
    if (input.requestedFeature?.trim()) {
      lines.push("", "## Requested Feature", input.requestedFeature.trim());
    }
    lines.push(
      "",
      `Beta testing opt-in: ${input.willingToTestBeta ? "Yes" : "No"}`,
    );
  }

  if (input.category === "processing_failure" && input.errorMessage?.trim()) {
    lines.push("", "## Error Details", input.errorMessage.trim());
  }

  if (input.message.trim()) {
    lines.push("", "## Details", input.message.trim());
  }

  const hasDiagnostics =
    (input.category === "bug_report" ||
      input.category === "processing_failure") &&
    (typeof input.videoDurationSeconds === "number" ||
      typeof input.videoWidth === "number" ||
      typeof input.videoHeight === "number" ||
      Boolean(input.logExcerpt?.trim()));

  if (hasDiagnostics) {
    const diagMeta: string[] = [];
    if (typeof input.videoDurationSeconds === "number") {
      diagMeta.push(`Duration: ${input.videoDurationSeconds.toFixed(1)}s`);
    }
    if (
      typeof input.videoWidth === "number" &&
      typeof input.videoHeight === "number"
    ) {
      diagMeta.push(`Resolution: ${input.videoWidth}x${input.videoHeight}`);
    }
    lines.push("", "## Diagnostics");
    if (diagMeta.length > 0) {
      lines.push(diagMeta.join(", "));
    }

    const logs = (
      logOverride !== undefined ? logOverride : input.logExcerpt || ""
    ).trim();
    if (logs) {
      lines.push("", "```text", logs, "```");
    }
  }

  return lines.join("\n").trim();
};

const composeGitHubIssueUrl = (title: string, body: string): string => {
  const params = new URLSearchParams();
  params.set("title", title);
  if (body) {
    params.set("body", body);
  }
  return `${GITHUB_FEEDBACK_ISSUE_BASE_URL}?${params.toString()}`;
};

export const buildFeedbackReportText = (
  input: GitHubFeedbackDraftInput,
): string => buildReportSections(input);

export const buildGitHubFeedbackUrl = (
  input: GitHubFeedbackDraftInput,
  maxUrlLength = GITHUB_FEEDBACK_MAX_URL_LENGTH,
): GitHubFeedbackUrlResult => {
  const title = buildIssueTitle(input);
  const fullReport = buildReportSections(input);
  const initialUrl = composeGitHubIssueUrl(title, fullReport);

  if (initialUrl.length <= maxUrlLength) {
    return {
      url: initialUrl,
      title,
      fullReport,
      truncated: false,
    };
  }

  const truncationSuffix =
    "\n\n[Logs truncated to fit URL length limit. Paste copied report if needed.]";

  // First try truncating only the diagnostic logs while preserving the user's message.
  if (input.logExcerpt?.trim()) {
    const rawLogs = input.logExcerpt.trim();
    let low = 0;
    let high = rawLogs.length;
    let bestUrl: string | null = null;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const excerpt =
        mid > 0
          ? `${rawLogs.slice(0, mid)}\n...[truncated]`
          : "[Diagnostic logs omitted due to URL length limit. Paste copied report.]";
      const candidateBody = `${buildReportSections(input, excerpt)}${truncationSuffix}`;
      const candidateUrl = composeGitHubIssueUrl(title, candidateBody);
      if (candidateUrl.length <= maxUrlLength) {
        bestUrl = candidateUrl;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    if (bestUrl) {
      return {
        url: bestUrl,
        title,
        fullReport,
        truncated: true,
      };
    }
  }

  // Fallback: truncate the overall body using binary search so percent-encoded URL stays under limit.
  let low = 0;
  let high = fullReport.length;
  let bestUrl = composeGitHubIssueUrl(title, truncationSuffix.trim());

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidateBody = `${fullReport.slice(0, mid)}${truncationSuffix}`;
    const candidateUrl = composeGitHubIssueUrl(title, candidateBody);
    if (candidateUrl.length <= maxUrlLength) {
      bestUrl = candidateUrl;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return {
    url: bestUrl,
    title,
    fullReport,
    truncated: true,
  };
};

export const getFeedbackAppVersion = () =>
  import.meta.env.VITE_APP_VERSION || "web-dev";

const getFeedbackAuthHeaders = () => {
  const anonKey = import.meta.env.VITE_FEEDBACK_ANON_KEY;
  if (!anonKey) {
    return {} as Record<string, string>;
  }

  return {
    Authorization: `Bearer ${anonKey}`,
    apikey: anonKey,
  } as Record<string, string>;
};

export const getBrowserFeedbackContext = () => ({
  browserOrAppVersion:
    typeof navigator !== "undefined"
      ? trimValue(navigator.userAgent, 64)
      : undefined,
  osVersion:
    typeof navigator !== "undefined"
      ? trimValue(navigator.platform || "unknown", 64)
      : undefined,
});

const getFeedbackStorageSource = () => "web_form" as const;

const getStoredQueue = () => {
  if (typeof localStorage === "undefined") {
    return [] as FeedbackStorageRecord[];
  }

  const raw = localStorage.getItem(FEEDBACK_QUEUE_STORAGE_KEY);
  if (!raw) {
    return [] as FeedbackStorageRecord[];
  }

  try {
    const parsed = JSON.parse(raw) as unknown[];
    return parsed
      .map((item) => feedbackStorageRecordSchema.safeParse(item))
      .filter((result) => result.success)
      .map((result) => result.data);
  } catch {
    return [] as FeedbackStorageRecord[];
  }
};

const persistToLocalQueue = (record: FeedbackStorageRecord) => {
  if (typeof localStorage === "undefined") {
    return;
  }

  const existing = getStoredQueue();
  localStorage.setItem(
    FEEDBACK_QUEUE_STORAGE_KEY,
    JSON.stringify([record, ...existing].slice(0, 50)),
  );
};

export const getQueuedFeedbackRecords = () => getStoredQueue();

export const submitFeedback = async (
  submission: FeedbackSubmission,
): Promise<FeedbackSubmitResult> => {
  const validation = validateFeedbackSubmission(submission);
  if (!validation.success) {
    throw new FeedbackValidationError(
      validation.fieldErrors,
      validation.message,
    );
  }

  const recordResult = feedbackStorageRecordSchema.safeParse({
    ...validation.data,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    status: "new",
    source: getFeedbackStorageSource(),
  });
  if (!recordResult.success) {
    throw new Error("Could not prepare feedback record.");
  }

  const record = recordResult.data;

  const endpoint = import.meta.env.VITE_FEEDBACK_ENDPOINT;
  if (endpoint) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...getFeedbackAuthHeaders(),
    };

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(record),
    });

    if (!response.ok) {
      throw new Error(
        `Feedback submission failed with status ${response.status}`,
      );
    }

    return {
      mode: "remote",
      record,
    };
  }

  persistToLocalQueue(record);
  return {
    mode: "local_queue",
    record,
  };
};
