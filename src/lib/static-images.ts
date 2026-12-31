export const MAX_WEB_SCREENSHOTS = 50;

export const SUPPORTED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

const SUPPORTED_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);
const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  "mp4",
  "mov",
  "webm",
  "m4v",
  "avi",
  "mkv",
]);

export type SelectedScreenshotStatus = "loading" | "ready" | "unreadable";

export interface SelectedScreenshot {
  id: string;
  file: File;
  previewUrl: string;
  width: number | null;
  height: number | null;
  status: SelectedScreenshotStatus;
}

export type MediaBatchClassification =
  | {
      kind: "video";
      file: File;
      ignoredUnsupportedCount: number;
    }
  | {
      kind: "images";
      files: File[];
      ignoredUnsupportedCount: number;
      truncatedCount: number;
    }
  | {
      kind: "invalid";
      reason: "unsupported" | "mixed_media";
    };

function getFileExtension(name: string): string {
  const dotIndex = name.lastIndexOf(".");
  if (dotIndex < 0) return "";
  return name.slice(dotIndex + 1).toLowerCase();
}

export function isSupportedImageFile(file: File): boolean {
  const type = file.type.toLowerCase();
  if (
    type === "image/png" ||
    type === "image/jpeg" ||
    type === "image/jpg" ||
    type === "image/webp"
  ) {
    return true;
  }
  if (!type) {
    return SUPPORTED_IMAGE_EXTENSIONS.has(getFileExtension(file.name));
  }
  return false;
}

export function isSupportedVideoFile(file: File): boolean {
  const type = file.type.toLowerCase();
  if (type.startsWith("video/")) {
    return true;
  }
  if (!type) {
    return SUPPORTED_VIDEO_EXTENSIONS.has(getFileExtension(file.name));
  }
  return false;
}

export function classifyIncomingFiles(
  incoming: Iterable<File>,
  options: {
    imagesOnly?: boolean;
    existingImageCount?: number;
    maxImages?: number;
  } = {},
): MediaBatchClassification {
  const {
    imagesOnly = false,
    existingImageCount = 0,
    maxImages = MAX_WEB_SCREENSHOTS,
  } = options;

  const files = Array.from(incoming);
  const videos: File[] = [];
  const images: File[] = [];
  let ignoredUnsupportedCount = 0;

  for (const file of files) {
    if (isSupportedImageFile(file)) {
      images.push(file);
    } else if (!imagesOnly && isSupportedVideoFile(file)) {
      videos.push(file);
    } else {
      ignoredUnsupportedCount += 1;
    }
  }

  if (videos.length > 0 && images.length > 0) {
    return { kind: "invalid", reason: "mixed_media" };
  }

  if (videos.length > 0) {
    return {
      kind: "video",
      file: videos[0]!,
      ignoredUnsupportedCount: ignoredUnsupportedCount + (videos.length - 1),
    };
  }

  if (images.length > 0) {
    const remainingCapacity = Math.max(0, maxImages - existingImageCount);
    const accepted = images.slice(0, remainingCapacity);
    return {
      kind: "images",
      files: accepted,
      ignoredUnsupportedCount,
      truncatedCount: Math.max(0, images.length - accepted.length),
    };
  }

  return { kind: "invalid", reason: "unsupported" };
}

export function reorderItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export interface ScreenshotBatchValidation {
  isChecking: boolean;
  hasUnreadable: boolean;
  hasTooFew: boolean;
  hasMismatchedWidth: boolean;
  expectedWidth: number | null;
  mismatchedIds: Set<string>;
  uniformDimensions: { width: number; height: number } | null;
  formatLabel: string | null;
  canStitch: boolean;
}

export function validateScreenshotBatch(
  items: readonly SelectedScreenshot[],
): ScreenshotBatchValidation {
  const isChecking = items.some((item) => item.status === "loading");
  const hasUnreadable = items.some((item) => item.status === "unreadable");
  const hasTooFew = items.length > 0 && items.length < 2;

  const readyItems = items.filter(
    (item) =>
      item.status === "ready" &&
      typeof item.width === "number" &&
      item.width > 0 &&
      typeof item.height === "number" &&
      item.height > 0,
  );

  // Use the most frequent width (breaking ties by first appearance) as the expected width
  // so a single outlier screenshot is clearly flagged for removal.
  let expectedWidth: number | null = null;
  if (readyItems.length > 0) {
    const counts = new Map<number, number>();
    for (const item of readyItems) {
      counts.set(item.width!, (counts.get(item.width!) ?? 0) + 1);
    }
    let bestCount = -1;
    for (const [width, count] of counts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        expectedWidth = width;
      }
    }
  }

  const mismatchedIds = new Set<string>();
  if (expectedWidth !== null) {
    for (const item of readyItems) {
      if (item.width !== expectedWidth) {
        mismatchedIds.add(item.id);
      }
    }
  }
  const hasMismatchedWidth = mismatchedIds.size > 0;

  let uniformDimensions: { width: number; height: number } | null = null;
  if (
    readyItems.length === items.length &&
    readyItems.length > 0 &&
    !hasMismatchedWidth
  ) {
    const first = readyItems[0]!;
    const allSameHeight = readyItems.every(
      (item) => item.height === first.height,
    );
    if (allSameHeight) {
      uniformDimensions = { width: first.width!, height: first.height! };
    }
  }

  const formats = new Set<string>();
  for (const item of items) {
    const mime = item.file.type.toLowerCase();
    if (mime === "image/png" || getFileExtension(item.file.name) === "png") {
      formats.add("PNG");
    } else if (
      mime === "image/jpeg" ||
      mime === "image/jpg" ||
      ["jpg", "jpeg"].includes(getFileExtension(item.file.name))
    ) {
      formats.add("JPEG");
    } else if (
      mime === "image/webp" ||
      getFileExtension(item.file.name) === "webp"
    ) {
      formats.add("WebP");
    }
  }
  const formatLabel = formats.size === 1 ? [...formats][0]! : null;

  const canStitch =
    items.length >= 2 && !isChecking && !hasUnreadable && !hasMismatchedWidth;

  return {
    isChecking,
    hasUnreadable,
    hasTooFew,
    hasMismatchedWidth,
    expectedWidth,
    mismatchedIds,
    uniformDimensions,
    formatLabel,
    canStitch,
  };
}
