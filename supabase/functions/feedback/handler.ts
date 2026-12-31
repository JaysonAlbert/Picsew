export const MAX_FEEDBACK_BODY_BYTES = 32 * 1024;
export const MAX_FEEDBACK_METADATA_BYTES = 24 * 1024;

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
} as const;

const PLATFORMS = new Set(["web", "ios"]);
const CATEGORIES = new Set([
  "bug_report",
  "feature_request",
  "processing_failure",
]);
const STAGES = new Set(["upload", "processing", "preview", "export"]);
const SEVERITIES = new Set(["blocker", "major", "minor"]);
const FREQUENCIES = new Set(["once", "sometimes", "often"]);
const MEMORY_MODES = new Set(["default", "ios_safe"]);

const COMMON_KEYS = [
  "category",
  "platform",
  "appVersion",
  "locale",
  "email",
  "message",
] as const;

// Deployed web clients send system fields generated on the client.
// Ignore these keys rather than rejecting requests so existing clients keep working.
const IGNORED_CLIENT_SYSTEM_KEYS = [
  "id",
  "createdAt",
  "status",
  "source",
] as const;

const BUG_REPORT_METADATA_KEYS = [
  "stage",
  "severity",
  "deviceModel",
  "osVersion",
  "browserOrAppVersion",
  "videoDurationSeconds",
  "videoWidth",
  "videoHeight",
  "logExcerpt",
  "screenshotUrl",
  "sampleVideoConsent",
] as const;

const FEATURE_REQUEST_METADATA_KEYS = [
  "useCase",
  "requestedFeature",
  "frequency",
  "willingToTestBeta",
] as const;

const PROCESSING_FAILURE_METADATA_KEYS = [
  "stage",
  "errorCode",
  "errorMessage",
  "pipelineStep",
  "memoryMode",
  "videoDurationSeconds",
  "videoWidth",
  "videoHeight",
  "deviceModel",
  "osVersion",
  "browserOrAppVersion",
  "logExcerpt",
  "sampleVideoConsent",
] as const;

const ALLOWED_KEYS_BY_CATEGORY: Record<
  FeedbackCategory,
  ReadonlySet<string>
> = {
  bug_report: new Set([
    ...COMMON_KEYS,
    ...IGNORED_CLIENT_SYSTEM_KEYS,
    ...BUG_REPORT_METADATA_KEYS,
  ]),
  feature_request: new Set([
    ...COMMON_KEYS,
    ...IGNORED_CLIENT_SYSTEM_KEYS,
    ...FEATURE_REQUEST_METADATA_KEYS,
  ]),
  processing_failure: new Set([
    ...COMMON_KEYS,
    ...IGNORED_CLIENT_SYSTEM_KEYS,
    ...PROCESSING_FAILURE_METADATA_KEYS,
  ]),
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const textEncoder = new TextEncoder();

export type FeedbackPlatform = "web" | "ios";
export type FeedbackCategory =
  | "bug_report"
  | "feature_request"
  | "processing_failure";
export type FeedbackSource = "web_form" | "ios_form";

export interface FeedbackInsertRow {
  id: string;
  created_at: string;
  status: "new";
  source: FeedbackSource;
  category: FeedbackCategory;
  platform: FeedbackPlatform;
  app_version: string;
  locale: string;
  email: string | null;
  message: string;
  metadata: Record<string, string | number | boolean>;
}

export interface FeedbackHandlerDeps {
  insertSubmission: (
    row: FeedbackInsertRow,
  ) => Promise<{ error: unknown | null }>;
  generateId?: () => string;
  now?: () => string;
  logError?: (message: string, error: unknown) => void;
}

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

type BoundedReadResult =
  | { ok: true; payload: unknown }
  | { ok: false; status: 400 | 413; error: string };

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const validateRequiredString = (
  value: unknown,
  field: string,
  minLength: number,
  maxLength: number,
): ValidationResult<string> => {
  if (typeof value !== "string") {
    return { ok: false, error: `Field "${field}" must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length < minLength || trimmed.length > maxLength) {
    return {
      ok: false,
      error: `Field "${field}" must be between ${minLength} and ${maxLength} characters`,
    };
  }
  return { ok: true, value: trimmed };
};

const validateOptionalString = (
  value: unknown,
  field: string,
  maxLength: number,
): ValidationResult<string | undefined> => {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof value !== "string") {
    return { ok: false, error: `Field "${field}" must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `Field "${field}" must be at most ${maxLength} characters`,
    };
  }
  return { ok: true, value: trimmed };
};

const validateOptionalEnum = <T extends string>(
  value: unknown,
  field: string,
  allowed: ReadonlySet<string>,
): ValidationResult<T | undefined> => {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof value !== "string" || !allowed.has(value)) {
    return { ok: false, error: `Invalid value for "${field}"` };
  }
  return { ok: true, value: value as T };
};

const validateRequiredEnum = <T extends string>(
  value: unknown,
  field: string,
  allowed: ReadonlySet<string>,
): ValidationResult<T> => {
  if (typeof value !== "string" || !allowed.has(value)) {
    return { ok: false, error: `Invalid value for "${field}"` };
  }
  return { ok: true, value: value as T };
};

const validateOptionalNumber = (
  value: unknown,
  field: string,
  options: {
    min: number;
    max: number;
    integer?: boolean;
    exclusiveMin?: boolean;
  },
): ValidationResult<number | undefined> => {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, error: `Field "${field}" must be a finite number` };
  }
  if (options.integer && !Number.isInteger(value)) {
    return { ok: false, error: `Field "${field}" must be an integer` };
  }
  const belowMin = options.exclusiveMin
    ? value <= options.min
    : value < options.min;
  if (belowMin || value > options.max) {
    return { ok: false, error: `Field "${field}" is out of range` };
  }
  return { ok: true, value };
};

const validateOptionalBoolean = (
  value: unknown,
  field: string,
): ValidationResult<boolean | undefined> => {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof value !== "boolean") {
    return { ok: false, error: `Field "${field}" must be a boolean` };
  }
  return { ok: true, value };
};

const validateOptionalEmail = (
  value: unknown,
): ValidationResult<string | null> => {
  if (value === undefined) {
    return { ok: true, value: null };
  }
  if (typeof value !== "string") {
    return { ok: false, error: 'Field "email" must be a string' };
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  if (trimmed.length > 320 || !EMAIL_PATTERN.test(trimmed)) {
    return { ok: false, error: 'Field "email" must be a valid email address' };
  }
  return { ok: true, value: trimmed };
};

const validateOptionalUrl = (
  value: unknown,
  field: string,
): ValidationResult<string | undefined> => {
  if (value === undefined) {
    return { ok: true, value: undefined };
  }
  if (typeof value !== "string") {
    return { ok: false, error: `Field "${field}" must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) {
    return { ok: false, error: `Field "${field}" must be a valid URL` };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        ok: false,
        error: `Field "${field}" must use http or https protocol`,
      };
    }
    return { ok: true, value: trimmed };
  } catch {
    return { ok: false, error: `Field "${field}" must be a valid URL` };
  }
};

const assignIfDefined = (
  target: Record<string, string | number | boolean>,
  key: string,
  value: string | number | boolean | undefined,
) => {
  if (value !== undefined) {
    target[key] = value;
  }
};

export const readBoundedJsonBody = async (
  request: Request,
  maxBytes = MAX_FEEDBACK_BODY_BYTES,
): Promise<BoundedReadResult> => {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request body exceeds ${maxBytes} byte limit`,
      };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "Request body is required" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return {
          ok: false,
          status: 413,
          error: `Request body exceeds ${maxBytes} byte limit`,
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(combined);
  } catch {
    return { ok: false, status: 400, error: "Invalid UTF-8 request body" };
  }

  try {
    const payload = JSON.parse(text) as unknown;
    return { ok: true, payload };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload" };
  }
};

export const validateFeedbackPayload = (
  rawPayload: unknown,
  options?: { generateId?: () => string; now?: () => string },
): ValidationResult<FeedbackInsertRow> => {
  if (!isPlainObject(rawPayload)) {
    return { ok: false, error: "Payload must be a JSON object" };
  }

  const categoryResult = validateRequiredEnum<FeedbackCategory>(
    rawPayload.category,
    "category",
    CATEGORIES,
  );
  if (!categoryResult.ok) {
    return categoryResult;
  }
  const category = categoryResult.value;

  const allowedKeys = ALLOWED_KEYS_BY_CATEGORY[category];
  const unknownKeys = Object.keys(rawPayload).filter(
    (key) => !allowedKeys.has(key),
  );
  if (unknownKeys.length > 0) {
    return {
      ok: false,
      error: `Unknown field(s): ${unknownKeys.join(", ")}`,
    };
  }

  const platformResult = validateRequiredEnum<FeedbackPlatform>(
    rawPayload.platform,
    "platform",
    PLATFORMS,
  );
  if (!platformResult.ok) {
    return platformResult;
  }

  const appVersionResult = validateRequiredString(
    rawPayload.appVersion,
    "appVersion",
    1,
    64,
  );
  if (!appVersionResult.ok) {
    return appVersionResult;
  }

  const localeResult = validateRequiredString(
    rawPayload.locale,
    "locale",
    2,
    16,
  );
  if (!localeResult.ok) {
    return localeResult;
  }

  const emailResult = validateOptionalEmail(rawPayload.email);
  if (!emailResult.ok) {
    return emailResult;
  }

  const messageResult = validateRequiredString(
    rawPayload.message,
    "message",
    10,
    4000,
  );
  if (!messageResult.ok) {
    return messageResult;
  }

  const metadata: Record<string, string | number | boolean> = {};

  if (category === "bug_report") {
    const stage = validateOptionalEnum(rawPayload.stage, "stage", STAGES);
    if (!stage.ok) return stage;
    const severity = validateOptionalEnum(
      rawPayload.severity,
      "severity",
      SEVERITIES,
    );
    if (!severity.ok) return severity;
    const deviceModel = validateOptionalString(
      rawPayload.deviceModel,
      "deviceModel",
      120,
    );
    if (!deviceModel.ok) return deviceModel;
    const osVersion = validateOptionalString(
      rawPayload.osVersion,
      "osVersion",
      64,
    );
    if (!osVersion.ok) return osVersion;
    const browserOrAppVersion = validateOptionalString(
      rawPayload.browserOrAppVersion,
      "browserOrAppVersion",
      64,
    );
    if (!browserOrAppVersion.ok) return browserOrAppVersion;
    const videoDurationSeconds = validateOptionalNumber(
      rawPayload.videoDurationSeconds,
      "videoDurationSeconds",
      { min: 0, max: 36000 },
    );
    if (!videoDurationSeconds.ok) return videoDurationSeconds;
    const videoWidth = validateOptionalNumber(
      rawPayload.videoWidth,
      "videoWidth",
      { min: 0, max: 20000, integer: true, exclusiveMin: true },
    );
    if (!videoWidth.ok) return videoWidth;
    const videoHeight = validateOptionalNumber(
      rawPayload.videoHeight,
      "videoHeight",
      { min: 0, max: 20000, integer: true, exclusiveMin: true },
    );
    if (!videoHeight.ok) return videoHeight;
    const logExcerpt = validateOptionalString(
      rawPayload.logExcerpt,
      "logExcerpt",
      12000,
    );
    if (!logExcerpt.ok) return logExcerpt;
    const screenshotUrl = validateOptionalUrl(
      rawPayload.screenshotUrl,
      "screenshotUrl",
    );
    if (!screenshotUrl.ok) return screenshotUrl;
    const sampleVideoConsent = validateOptionalBoolean(
      rawPayload.sampleVideoConsent,
      "sampleVideoConsent",
    );
    if (!sampleVideoConsent.ok) return sampleVideoConsent;

    assignIfDefined(metadata, "stage", stage.value);
    assignIfDefined(metadata, "severity", severity.value);
    assignIfDefined(metadata, "deviceModel", deviceModel.value);
    assignIfDefined(metadata, "osVersion", osVersion.value);
    assignIfDefined(metadata, "browserOrAppVersion", browserOrAppVersion.value);
    assignIfDefined(
      metadata,
      "videoDurationSeconds",
      videoDurationSeconds.value,
    );
    assignIfDefined(metadata, "videoWidth", videoWidth.value);
    assignIfDefined(metadata, "videoHeight", videoHeight.value);
    assignIfDefined(metadata, "logExcerpt", logExcerpt.value);
    assignIfDefined(metadata, "screenshotUrl", screenshotUrl.value);
    assignIfDefined(metadata, "sampleVideoConsent", sampleVideoConsent.value);
  } else if (category === "feature_request") {
    const useCase = validateRequiredString(
      rawPayload.useCase,
      "useCase",
      5,
      1000,
    );
    if (!useCase.ok) return useCase;
    const requestedFeature = validateRequiredString(
      rawPayload.requestedFeature,
      "requestedFeature",
      5,
      1000,
    );
    if (!requestedFeature.ok) return requestedFeature;
    const frequency = validateOptionalEnum(
      rawPayload.frequency,
      "frequency",
      FREQUENCIES,
    );
    if (!frequency.ok) return frequency;
    const willingToTestBeta = validateOptionalBoolean(
      rawPayload.willingToTestBeta,
      "willingToTestBeta",
    );
    if (!willingToTestBeta.ok) return willingToTestBeta;

    assignIfDefined(metadata, "useCase", useCase.value);
    assignIfDefined(metadata, "requestedFeature", requestedFeature.value);
    assignIfDefined(metadata, "frequency", frequency.value);
    assignIfDefined(metadata, "willingToTestBeta", willingToTestBeta.value);
  } else {
    const stage = validateRequiredEnum(rawPayload.stage, "stage", STAGES);
    if (!stage.ok) return stage;
    const errorCode = validateOptionalString(
      rawPayload.errorCode,
      "errorCode",
      120,
    );
    if (!errorCode.ok) return errorCode;
    const errorMessage = validateRequiredString(
      rawPayload.errorMessage,
      "errorMessage",
      1,
      1000,
    );
    if (!errorMessage.ok) return errorMessage;
    const pipelineStep = validateOptionalString(
      rawPayload.pipelineStep,
      "pipelineStep",
      120,
    );
    if (!pipelineStep.ok) return pipelineStep;
    const memoryMode = validateOptionalEnum(
      rawPayload.memoryMode,
      "memoryMode",
      MEMORY_MODES,
    );
    if (!memoryMode.ok) return memoryMode;
    const videoDurationSeconds = validateOptionalNumber(
      rawPayload.videoDurationSeconds,
      "videoDurationSeconds",
      { min: 0, max: 36000 },
    );
    if (!videoDurationSeconds.ok) return videoDurationSeconds;
    const videoWidth = validateOptionalNumber(
      rawPayload.videoWidth,
      "videoWidth",
      { min: 0, max: 20000, integer: true, exclusiveMin: true },
    );
    if (!videoWidth.ok) return videoWidth;
    const videoHeight = validateOptionalNumber(
      rawPayload.videoHeight,
      "videoHeight",
      { min: 0, max: 20000, integer: true, exclusiveMin: true },
    );
    if (!videoHeight.ok) return videoHeight;
    const deviceModel = validateOptionalString(
      rawPayload.deviceModel,
      "deviceModel",
      120,
    );
    if (!deviceModel.ok) return deviceModel;
    const osVersion = validateOptionalString(
      rawPayload.osVersion,
      "osVersion",
      64,
    );
    if (!osVersion.ok) return osVersion;
    const browserOrAppVersion = validateOptionalString(
      rawPayload.browserOrAppVersion,
      "browserOrAppVersion",
      64,
    );
    if (!browserOrAppVersion.ok) return browserOrAppVersion;
    const logExcerpt = validateOptionalString(
      rawPayload.logExcerpt,
      "logExcerpt",
      12000,
    );
    if (!logExcerpt.ok) return logExcerpt;
    const sampleVideoConsent = validateOptionalBoolean(
      rawPayload.sampleVideoConsent,
      "sampleVideoConsent",
    );
    if (!sampleVideoConsent.ok) return sampleVideoConsent;

    assignIfDefined(metadata, "stage", stage.value);
    assignIfDefined(metadata, "errorCode", errorCode.value);
    assignIfDefined(metadata, "errorMessage", errorMessage.value);
    assignIfDefined(metadata, "pipelineStep", pipelineStep.value);
    assignIfDefined(metadata, "memoryMode", memoryMode.value);
    assignIfDefined(
      metadata,
      "videoDurationSeconds",
      videoDurationSeconds.value,
    );
    assignIfDefined(metadata, "videoWidth", videoWidth.value);
    assignIfDefined(metadata, "videoHeight", videoHeight.value);
    assignIfDefined(metadata, "deviceModel", deviceModel.value);
    assignIfDefined(metadata, "osVersion", osVersion.value);
    assignIfDefined(metadata, "browserOrAppVersion", browserOrAppVersion.value);
    assignIfDefined(metadata, "logExcerpt", logExcerpt.value);
    assignIfDefined(metadata, "sampleVideoConsent", sampleVideoConsent.value);
  }

  const metadataBytes = textEncoder.encode(JSON.stringify(metadata)).byteLength;
  if (metadataBytes > MAX_FEEDBACK_METADATA_BYTES) {
    return {
      ok: false,
      error: `Metadata exceeds ${MAX_FEEDBACK_METADATA_BYTES} byte limit`,
    };
  }

  const platform = platformResult.value;
  const source: FeedbackSource = platform === "ios" ? "ios_form" : "web_form";
  const id = (options?.generateId ?? (() => crypto.randomUUID()))();
  const createdAt = (options?.now ?? (() => new Date().toISOString()))();

  return {
    ok: true,
    value: {
      id,
      created_at: createdAt,
      status: "new",
      source,
      category,
      platform,
      app_version: appVersionResult.value,
      locale: localeResult.value,
      email: emailResult.value,
      message: messageResult.value,
      metadata,
    },
  };
};

export const createFeedbackHandler = (deps: FeedbackHandlerDeps) => {
  const logError =
    deps.logError ??
    ((message: string, error: unknown) => {
      console.error(message, error);
    });

  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse(405, { ok: false, error: "Method not allowed" });
    }

    try {
      const bodyResult = await readBoundedJsonBody(
        request,
        MAX_FEEDBACK_BODY_BYTES,
      );
      if (!bodyResult.ok) {
        return jsonResponse(bodyResult.status, {
          ok: false,
          error: bodyResult.error,
        });
      }

      const validation = validateFeedbackPayload(bodyResult.payload, {
        generateId: deps.generateId,
        now: deps.now,
      });
      if (!validation.ok) {
        return jsonResponse(400, { ok: false, error: validation.error });
      }

      const row = validation.value;
      const { error } = await deps.insertSubmission(row);

      if (error) {
        logError("Failed to insert feedback submission", error);
        return jsonResponse(500, {
          ok: false,
          error: "Failed to store feedback",
        });
      }

      return jsonResponse(201, {
        ok: true,
        id: row.id,
        status: row.status,
        createdAt: row.created_at,
      });
    } catch (error) {
      logError("Unexpected feedback function error", error);
      return jsonResponse(500, {
        ok: false,
        error: "Unexpected feedback error",
      });
    }
  };
};
