import type { ProcessingFailureReason } from "./picsew-utils";
import type {
  ProcessVideoResult,
  StitchingFailureCode,
} from "./stitching-errors";

export type { ProcessVideoResult, StitchingFailureCode };

export type StitchAlgorithm = "v1" | "v2";

export type ProcessImagesResult =
  | "success"
  | "too_few_images"
  | "mismatched_dimensions"
  | "unreliable_overlap"
  | "empty_output"
  | "processing_failed";

export interface VideoInfo {
  duration: number;
  width: number;
  height: number;
}

export type MainToWorkerMessage =
  | { type: "init"; id: number }
  | {
      type: "start";
      id: number;
      videoInfo: VideoInfo;
      algorithm: StitchAlgorithm;
      isLikelyIOS: boolean;
      encodePngInWorker: boolean;
    }
  | {
      type: "start-images";
      id: number;
      frameCount: number;
      isLikelyIOS: boolean;
      encodePngInWorker: boolean;
    }
  | {
      type: "frame-response";
      requestId: number;
      width: number;
      height: number;
      buffer: ArrayBuffer;
    }
  | {
      type: "frame-error";
      requestId: number;
      message: string;
      failureCode?: StitchingFailureCode;
    }
  | { type: "cancel"; id: number };

export type WorkerToMainMessage =
  | { type: "init-ok"; id: number }
  | { type: "init-error"; id: number; message: string }
  | { type: "log"; id: number; message: string }
  | { type: "progress"; id: number; progress: number }
  | {
      type: "request-frame";
      id: number;
      requestId: number;
      time: number;
      width: number;
      height: number;
    }
  | {
      type: "request-image-frame";
      id: number;
      requestId: number;
      index: number;
    }
  | {
      type: "done";
      id: number;
      status: ProcessVideoResult;
      failureReason?: ProcessingFailureReason;
      width?: number;
      height?: number;
      rgbaBuffer?: ArrayBuffer;
      pngDataUrl?: string;
    }
  | {
      type: "done-images";
      id: number;
      status: ProcessImagesResult;
      width?: number;
      height?: number;
      rgbaBuffer?: ArrayBuffer;
      pngDataUrl?: string;
    };
