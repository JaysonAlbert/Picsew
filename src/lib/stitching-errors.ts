import type { ProcessingFailureReason } from "./picsew-utils";

export const STITCHING_FAILURE_CODES = [
  "insufficient_frames",
  "no_scrolling_motion",
  "no_usable_keyframes",
  "unreliable_overlap",
  "media_decode_failed",
  "unexpected_stitching_failure",
] as const;

export type StitchingFailureCode = (typeof STITCHING_FAILURE_CODES)[number];

export type ProcessVideoResult = "success" | "cancelled" | StitchingFailureCode;

const STITCHING_FAILURE_CODE_SET: ReadonlySet<string> = new Set(
  STITCHING_FAILURE_CODES,
);

export class StitchingError extends Error {
  readonly code: StitchingFailureCode;

  constructor(code: StitchingFailureCode, message: string) {
    super(message);
    this.name = "StitchingError";
    this.code = code;
  }
}

export const isStitchingFailureCode = (
  value: string,
): value is StitchingFailureCode => STITCHING_FAILURE_CODE_SET.has(value);

export const normalizeStitchingFailureCode = (
  value: string | null | undefined,
): StitchingFailureCode => {
  if (value && isStitchingFailureCode(value)) {
    return value;
  }
  return "unexpected_stitching_failure";
};

export const mapProcessingFailureReasonToCode = (
  reason: ProcessingFailureReason,
): StitchingFailureCode => {
  switch (reason) {
    case "no_scrolling_area":
      return "no_scrolling_motion";
    case "unverified_overlap":
    case "ambiguous_periodic_content":
    case "conflicting_trajectory":
    case "seam_verification_failed":
      return "unreliable_overlap";
    case "output_too_large":
    case "unknown":
      return "unexpected_stitching_failure";
  }
};
