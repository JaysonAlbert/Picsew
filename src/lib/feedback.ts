import { z } from "zod";

export const feedbackPlatformSchema = z.enum(["web", "ios"]);
export const feedbackCategorySchema = z.enum([
  "bug_report",
  "feature_request",
  "processing_failure",
]);
export const feedbackStageSchema = z.enum([
  "upload",
  "processing",
  "preview",
  "export",
]);
export const feedbackSeveritySchema = z.enum(["blocker", "major", "minor"]);
export const feedbackFrequencySchema = z.enum(["once", "sometimes", "often"]);

export const FEEDBACK_MESSAGE_MIN_LENGTH = 10;
export const FEEDBACK_MESSAGE_MAX_LENGTH = 4000;
export const FEEDBACK_FEATURE_FIELD_MIN_LENGTH = 5;
export const FEEDBACK_FEATURE_FIELD_MAX_LENGTH = 1000;
export const FEEDBACK_ERROR_MESSAGE_MIN_LENGTH = 1;
export const FEEDBACK_ERROR_MESSAGE_MAX_LENGTH = 1000;

const optionalString = z.string().trim().max(4000).optional();
const emailValidator = z.string().email();

const feedbackBaseSchema = z.object({
  platform: feedbackPlatformSchema,
  appVersion: z.string().trim().min(1).max(64),
  locale: z.string().trim().min(2).max(16),
  email: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || emailValidator.safeParse(value).success,
      {
        message: "Please enter a valid email address.",
      },
    )
    .optional(),
  message: z
    .string()
    .trim()
    .min(
      FEEDBACK_MESSAGE_MIN_LENGTH,
      `Please enter at least ${FEEDBACK_MESSAGE_MIN_LENGTH} characters.`,
    )
    .max(
      FEEDBACK_MESSAGE_MAX_LENGTH,
      `Please keep details under ${FEEDBACK_MESSAGE_MAX_LENGTH} characters.`,
    ),
});

export const bugReportFeedbackSchema = feedbackBaseSchema.extend({
  category: z.literal("bug_report"),
  stage: feedbackStageSchema.optional(),
  severity: feedbackSeveritySchema.optional(),
  deviceModel: z.string().trim().max(120).optional(),
  osVersion: z.string().trim().max(64).optional(),
  browserOrAppVersion: z.string().trim().max(64).optional(),
  videoDurationSeconds: z.number().nonnegative().max(36000).optional(),
  videoWidth: z.number().int().positive().max(20000).optional(),
  videoHeight: z.number().int().positive().max(20000).optional(),
  logExcerpt: z.string().trim().max(12000).optional(),
  screenshotUrl: z.string().url().optional(),
  sampleVideoConsent: z.boolean().optional(),
});

export const featureRequestFeedbackSchema = feedbackBaseSchema.extend({
  category: z.literal("feature_request"),
  useCase: z
    .string()
    .trim()
    .min(
      FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
      `Please enter at least ${FEEDBACK_FEATURE_FIELD_MIN_LENGTH} characters.`,
    )
    .max(
      FEEDBACK_FEATURE_FIELD_MAX_LENGTH,
      `Please keep your use case under ${FEEDBACK_FEATURE_FIELD_MAX_LENGTH} characters.`,
    ),
  requestedFeature: z
    .string()
    .trim()
    .min(
      FEEDBACK_FEATURE_FIELD_MIN_LENGTH,
      `Please enter at least ${FEEDBACK_FEATURE_FIELD_MIN_LENGTH} characters.`,
    )
    .max(
      FEEDBACK_FEATURE_FIELD_MAX_LENGTH,
      `Please keep your requested feature under ${FEEDBACK_FEATURE_FIELD_MAX_LENGTH} characters.`,
    ),
  frequency: feedbackFrequencySchema.optional(),
  willingToTestBeta: z.boolean().optional(),
});

export const processingFailureFeedbackSchema = feedbackBaseSchema.extend({
  category: z.literal("processing_failure"),
  stage: feedbackStageSchema,
  errorCode: z.string().trim().max(120).optional(),
  errorMessage: z
    .string()
    .trim()
    .min(
      FEEDBACK_ERROR_MESSAGE_MIN_LENGTH,
      "Please describe the error you encountered.",
    )
    .max(
      FEEDBACK_ERROR_MESSAGE_MAX_LENGTH,
      `Please keep error details under ${FEEDBACK_ERROR_MESSAGE_MAX_LENGTH} characters.`,
    ),
  pipelineStep: z.string().trim().max(120).optional(),
  memoryMode: z.enum(["default", "ios_safe"]).optional(),
  videoDurationSeconds: z.number().nonnegative().max(36000).optional(),
  videoWidth: z.number().int().positive().max(20000).optional(),
  videoHeight: z.number().int().positive().max(20000).optional(),
  deviceModel: z.string().trim().max(120).optional(),
  osVersion: z.string().trim().max(64).optional(),
  browserOrAppVersion: z.string().trim().max(64).optional(),
  logExcerpt: z.string().trim().max(12000).optional(),
  sampleVideoConsent: z.boolean().optional(),
});

export const feedbackSubmissionSchema = z.discriminatedUnion("category", [
  bugReportFeedbackSchema,
  featureRequestFeedbackSchema,
  processingFailureFeedbackSchema,
]);

export const feedbackStorageRecordSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: z.string().datetime(),
    status: z.enum(["new", "triaged", "closed"]),
    triageNotes: optionalString,
    source: z.enum(["web_form", "ios_form", "manual_import"]),
  })
  .and(feedbackSubmissionSchema);

export type FeedbackSubmission = z.infer<typeof feedbackSubmissionSchema>;
export type FeedbackStorageRecord = z.infer<typeof feedbackStorageRecordSchema>;
export type FeedbackStage = z.infer<typeof feedbackStageSchema>;
export type FeedbackSeverity = z.infer<typeof feedbackSeveritySchema>;

export type FeedbackFieldName =
  | "message"
  | "useCase"
  | "requestedFeature"
  | "errorMessage"
  | "email";

export type FeedbackFieldErrorCode =
  | "message_too_short"
  | "message_too_long"
  | "use_case_too_short"
  | "use_case_too_long"
  | "requested_feature_too_short"
  | "requested_feature_too_long"
  | "error_message_required"
  | "error_message_too_long"
  | "email_invalid";

export type FeedbackFieldError = {
  code: FeedbackFieldErrorCode;
  message: string;
};

export type FeedbackFieldErrors = Partial<
  Record<FeedbackFieldName, FeedbackFieldError>
>;

export type FeedbackValidationResult =
  | {
      success: true;
      data: FeedbackSubmission;
    }
  | {
      success: false;
      fieldErrors: FeedbackFieldErrors;
      message: string;
    };

const mapIssueToFieldError = (
  issue: z.ZodIssue,
): { field: FeedbackFieldName; error: FeedbackFieldError } | null => {
  const field = issue.path[0];
  if (typeof field !== "string") {
    return null;
  }

  switch (field) {
    case "message":
      return {
        field,
        error: {
          code:
            issue.code === "too_big" ? "message_too_long" : "message_too_short",
          message: issue.message,
        },
      };
    case "useCase":
      return {
        field,
        error: {
          code:
            issue.code === "too_big"
              ? "use_case_too_long"
              : "use_case_too_short",
          message: issue.message,
        },
      };
    case "requestedFeature":
      return {
        field,
        error: {
          code:
            issue.code === "too_big"
              ? "requested_feature_too_long"
              : "requested_feature_too_short",
          message: issue.message,
        },
      };
    case "errorMessage":
      return {
        field,
        error: {
          code:
            issue.code === "too_big"
              ? "error_message_too_long"
              : "error_message_required",
          message: issue.message,
        },
      };
    case "email":
      return {
        field,
        error: {
          code: "email_invalid",
          message: issue.message,
        },
      };
    default:
      return null;
  }
};

export const validateFeedbackSubmission = (
  submission: unknown,
): FeedbackValidationResult => {
  const parsed = feedbackSubmissionSchema.safeParse(submission);
  if (parsed.success) {
    return {
      success: true,
      data: parsed.data,
    };
  }

  const fieldErrors: FeedbackFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const mapped = mapIssueToFieldError(issue);
    if (mapped && !fieldErrors[mapped.field]) {
      fieldErrors[mapped.field] = mapped.error;
    }
  }

  const firstMessage =
    Object.values(fieldErrors)[0]?.message ||
    parsed.error.issues[0]?.message ||
    "Please review the highlighted fields.";

  return {
    success: false,
    fieldErrors,
    message: firstMessage,
  };
};
