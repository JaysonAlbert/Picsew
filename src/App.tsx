import { useState, useRef, useEffect } from "react";
import {
  ChevronLeft,
  Moon,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Toaster, toast } from "sonner";
import { AppUtilityMenu } from "./components/AppUtilityMenu";
import { FeedbackPage } from "./components/FeedbackPage";
import { OnboardingDialog } from "./components/OnboardingDialog";
import { VideoUpload, type UploadNotice } from "./components/VideoUpload";
import { ProcessingView } from "./components/ProcessingView";
import { PreviewView } from "./components/PreviewView";
import {
  MAX_WEB_SCREENSHOTS,
  classifyIncomingFiles,
  reorderItems,
  validateScreenshotBatch,
  type SelectedScreenshot,
} from "./lib/static-images";
import { initGA, logPageView, trackEvent } from "./lib/analytics";
import {
  ANALYTICS_EVENTS,
  getVideoFileAnalytics,
  getVideoMetadataAnalytics,
  type TaskErrorCode,
  type VideoSelectionSource,
} from "./lib/analytics-events";
import { AnalyticsTask } from "./lib/analytics-task";
import {
  normalizeStitchingFailureCode,
  type StitchingFailureCode,
} from "./lib/stitching-errors";
import SEO from "./components/SEO";
import { Button } from "./components/ui/button";
import {
  applyThemePreference,
  getResolvedTheme,
  getStoredTheme,
  getSystemTheme,
  type ThemeMode,
} from "./lib/theme";
import {
  canUseNativePhotoSave,
  canUseNativeVideoImport,
  isLikelyUserCancellation,
  isNativeIosApp,
  pickNativeMedia,
  saveImageToPhotos,
  shareExportFiles,
  shareGeneratedImage,
} from "./lib/native-media";
import {
  exportCanvas,
  loadCanvasFromImageUrl,
  type ExportOptions,
} from "./lib/export-engine";
import type { ProcessingFailureReason } from "./lib/picsew-utils";

type AppStep = "upload" | "processing" | "preview";
type AppView = "main" | "feedback";
type VideoMetadata = {
  durationSeconds?: number;
  width?: number;
  height?: number;
};

const ONBOARDING_STORAGE_KEY = "picsew:onboarding-seen:v1";

async function exportCanvasToImageUrl(
  canvas: HTMLCanvasElement,
): Promise<{ url: string; objectUrl: string | null } | null> {
  if (!canvas.width || !canvas.height) return null;
  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) return null;
    const objectUrl = URL.createObjectURL(blob);
    return { url: objectUrl, objectUrl };
  }
  const dataUrl = canvas.toDataURL("image/png");
  if (!dataUrl || dataUrl === "data:,") return null;
  return { url: dataUrl, objectUrl: null };
}

export default function App() {
  const { t } = useTranslation();
  const isNativeIos = isNativeIosApp();
  const [currentStep, setCurrentStep] = useState<AppStep>("upload");
  const [currentView, setCurrentView] = useState<AppView>("main");
  const [selection, setSelection] = useState<{
    file: File;
    source: VideoSelectionSource;
  } | null>(null);
  const selectedVideo = selection?.file ?? null;
  const [selectedImages, setSelectedImages] = useState<SelectedScreenshot[]>(
    [],
  );
  const [uploadNotice, setUploadNotice] = useState<UploadNotice | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [processProgress, setProcessProgress] = useState(0);
  const [generatedImage, setGeneratedImage] = useState<string | null>(null);
  const [imageDimensions, setImageDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [engineStatus, setEngineStatus] = useState<
    "idle" | "loading" | "ready" | "failed"
  >("idle");
  const [recordingStatus, setRecordingStatus] = useState<
    "checking" | "ready" | "unreadable"
  >("checking");
  const [videoMetadata, setVideoMetadata] = useState<VideoMetadata>({});
  const [processingLogs, setProcessingLogs] = useState<string[]>([]);
  const [lastProcessingError, setLastProcessingError] = useState<string | null>(
    null,
  );
  const [lastFailureCode, setLastFailureCode] =
    useState<StitchingFailureCode | null>(null);
  const [processingFailureReason, setProcessingFailureReason] =
    useState<ProcessingFailureReason | null>(null);
  const [isPickingNativeVideo, setIsPickingNativeVideo] = useState(false);
  const [isUtilityMenuOpen, setIsUtilityMenuOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => getResolvedTheme());

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const taskRef = useRef<AnalyticsTask | null>(null);
  const videoPickerRef = useRef<HTMLButtonElement>(null);
  const processingRef = useRef(false);
  const processingAbortRef = useRef<AbortController | null>(null);
  const processingRunIdRef = useRef(0);
  const shouldRestartTaskRef = useRef(false);
  const exportingRef = useRef(false);
  const imageUrlsRef = useRef<Set<string>>(new Set());
  const screenshotCounterRef = useRef(0);
  const generatedObjectUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const openCVLoadPromiseRef = useRef<Promise<void> | null>(null);

  const replaceGeneratedImage = (
    url: string | null,
    objectUrl: string | null = null,
  ) => {
    if (generatedObjectUrlRef.current) {
      URL.revokeObjectURL(generatedObjectUrlRef.current);
    }
    generatedObjectUrlRef.current = objectUrl;
    setGeneratedImage(url);
  };

  useEffect(() => {
    const urls = imageUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
      if (generatedObjectUrlRef.current) {
        URL.revokeObjectURL(generatedObjectUrlRef.current);
        generatedObjectUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      processingAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    initGA();
  }, []);

  useEffect(() => {
    const stored = getStoredTheme();
    applyThemePreference(stored);

    if (typeof window === "undefined" || !window.matchMedia) {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      if (!getStoredTheme()) {
        const next = getSystemTheme();
        setTheme(next);
        applyThemePreference(null);
      }
    };

    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, []);

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyThemePreference(next);
  };

  useEffect(() => {
    logPageView(currentView === "feedback" ? "/feedback" : `/${currentStep}`);
  }, [currentStep, currentView]);

  useEffect(() => {
    if (currentStep === "preview" && generatedImage) {
      trackEvent(ANALYTICS_EVENTS.previewShown);
    }
  }, [currentStep, generatedImage]);

  useEffect(() => {
    if (selection && videoRef.current) {
      const url = URL.createObjectURL(selection.file);
      const videoElement = videoRef.current;

      const task = taskRef.current;
      const handleMetadataError = () => {
        setRecordingStatus("unreadable");
        task?.error("import", "metadata_unreadable");
      };
      const handleLoadedMetadata = () => {
        const { duration, videoWidth, videoHeight } = videoElement;
        if (
          !Number.isFinite(duration) ||
          duration <= 0 ||
          videoWidth <= 0 ||
          videoHeight <= 0
        ) {
          handleMetadataError();
          return;
        }
        setVideoMetadata({
          durationSeconds: duration,
          width: videoWidth,
          height: videoHeight,
        });
        setRecordingStatus("ready");
        task?.imported(
          getVideoMetadataAnalytics(duration, videoWidth, videoHeight),
        );
      };
      videoElement.addEventListener("error", handleMetadataError, {
        once: true,
      });
      videoElement.addEventListener("loadedmetadata", handleLoadedMetadata, {
        once: true,
      });
      videoElement.src = url;
      videoElement.load();
      setVideoPreviewUrl(url);

      return () => {
        videoElement.removeEventListener(
          "loadedmetadata",
          handleLoadedMetadata,
        );
        videoElement.removeEventListener("error", handleMetadataError);
        URL.revokeObjectURL(url);
      };
    }
  }, [selection]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const ensureOpenCVLoaded = () => {
    if (openCVLoadPromiseRef.current) {
      return;
    }
    setEngineStatus("loading");
    const loadPromise = import("./lib/opencv")
      .then((m) => m.getOpenCV())
      .then(
        () => {
          if (isMountedRef.current) {
            setEngineStatus("ready");
          }
        },
        (error) => {
          openCVLoadPromiseRef.current = null;
          if (isMountedRef.current) {
            setEngineStatus("failed");
          }
          console.error("Failed to load OpenCV:", error);
        },
      );
    openCVLoadPromiseRef.current = loadPromise;
  };

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (!window.localStorage.getItem(ONBOARDING_STORAGE_KEY)) {
      setShowOnboarding(true);
    }
  }, []);

  const dismissOnboarding = () => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    }
    setShowOnboarding(false);
  };

  const revokeScreenshotUrls = (items: readonly SelectedScreenshot[]) => {
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl);
      imageUrlsRef.current.delete(item.previewUrl);
    }
  };

  const probeImageDimensions = (item: SelectedScreenshot) => {
    if (typeof Image === "undefined") {
      setSelectedImages((prev) =>
        prev.map((entry) =>
          entry.id === item.id ? { ...entry, status: "ready" } : entry,
        ),
      );
      return;
    }

    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      setSelectedImages((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? width > 0 && height > 0
              ? { ...entry, width, height, status: "ready" }
              : { ...entry, status: "unreadable" }
            : entry,
        ),
      );
    };
    img.onerror = () => {
      setSelectedImages((prev) =>
        prev.map((entry) =>
          entry.id === item.id ? { ...entry, status: "unreadable" } : entry,
        ),
      );
    };
    img.src = item.previewUrl;
  };

  const createScreenshotItems = (files: File[]): SelectedScreenshot[] =>
    files.map((file) => {
      screenshotCounterRef.current += 1;
      const previewUrl = URL.createObjectURL(file);
      imageUrlsRef.current.add(previewUrl);
      return {
        id: `screenshot-${Date.now()}-${screenshotCounterRef.current}`,
        file,
        previewUrl,
        width: null,
        height: null,
        status: "loading",
      };
    });

  const handleVideoSelect = (
    file: File | null,
    source: VideoSelectionSource = "picker",
  ) => {
    taskRef.current?.cancel(file ? "replace" : "clear");
    taskRef.current =
      file && !isNativeIos
        ? new AnalyticsTask(getVideoFileAnalytics(file, source))
        : null;
    setSelectedImages((prev) => {
      revokeScreenshotUrls(prev);
      return [];
    });
    setRecordingStatus("checking");
    setVideoMetadata({});
    setVideoPreviewUrl(null);
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    setProcessingLogs([]);
    if (!file) {
      setUploadNotice(null);
    }
    setSelection(file ? { file, source } : null);
    if (file) {
      ensureOpenCVLoaded();
    }
  };

  const handleImagesSelect = (files: File[]) => {
    taskRef.current?.cancel("replace");
    taskRef.current = null;
    setSelection(null);
    setVideoPreviewUrl(null);
    setVideoMetadata({});
    setRecordingStatus("checking");
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    setProcessingLogs([]);
    if (videoRef.current) {
      videoRef.current.src = "";
    }
    const nextItems = createScreenshotItems(
      files.slice(0, MAX_WEB_SCREENSHOTS),
    );
    setSelectedImages((prev) => {
      revokeScreenshotUrls(prev);
      return nextItems;
    });
    nextItems.forEach(probeImageDimensions);
    if (nextItems.length > 0) {
      ensureOpenCVLoaded();
    }
  };

  const handleImagesAdd = (files: File[]) => {
    const remaining = Math.max(0, MAX_WEB_SCREENSHOTS - selectedImages.length);
    if (remaining <= 0) return;
    const nextItems = createScreenshotItems(files.slice(0, remaining));
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    setSelectedImages((prev) => [...prev, ...nextItems]);
    nextItems.forEach(probeImageDimensions);
    if (nextItems.length > 0) {
      ensureOpenCVLoaded();
    }
  };

  const handleImageRemove = (id: string) => {
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    setUploadNotice(null);
    setSelectedImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        revokeScreenshotUrls([target]);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleImagesReorder = (fromIndex: number, toIndex: number) => {
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    setUploadNotice(null);
    setSelectedImages((prev) => reorderItems(prev, fromIndex, toIndex));
  };

  const handleClearSelection = () => {
    taskRef.current?.cancel("clear");
    taskRef.current = null;
    setSelection(null);
    setSelectedImages((prev) => {
      revokeScreenshotUrls(prev);
      return [];
    });
    setVideoPreviewUrl(null);
    setVideoMetadata({});
    setRecordingStatus("checking");
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    setUploadNotice(null);
    setProcessingLogs([]);
    if (videoRef.current) {
      videoRef.current.src = "";
    }
  };

  const handleStartProcessing = async (): Promise<void> => {
    if (processingRef.current || engineStatus !== "ready") return;

    const isStaticImageBatch = selectedImages.length > 0;
    if (isStaticImageBatch) {
      const validation = validateScreenshotBatch(selectedImages);
      if (!validation.canStitch) return;

      processingRef.current = true;
      const controller = new AbortController();
      processingAbortRef.current = controller;
      const runId = ++processingRunIdRef.current;
      const isStaleRun = () =>
        controller.signal.aborted || processingRunIdRef.current !== runId;
      const canvas = canvasRef.current;
      setIsUtilityMenuOpen(false);
      setShowOnboarding(false);
      setIsCancelling(false);
      setCurrentView("main");
      setCurrentStep("processing");
      setProcessProgress(0);
      setProcessingLogs([]);
      setLastProcessingError(null);
      setLastFailureCode(null);
      setUploadNotice(null);
      setProcessingFailureReason(null);

      try {
        if (!canvas) {
          throw new Error("Canvas ref not available");
        }
        const addProcessingLog = (message: string) => {
          if (isStaleRun()) return;
          console.log(message);
          setProcessingLogs((previous) => [...previous.slice(-199), message]);
        };
        canvas.width = 0;
        canvas.height = 0;
        const { processImages } = await import("./lib/picsew");
        if (isStaleRun()) {
          throw new DOMException("Processing cancelled", "AbortError");
        }
        const result = await processImages(
          selectedImages.map((item) => item.file),
          addProcessingLog,
          canvas,
          (progress) => {
            if (isStaleRun()) return;
            setProcessProgress(Math.round(progress));
          },
          controller.signal,
        );
        if (isStaleRun()) {
          throw new DOMException("Processing cancelled", "AbortError");
        }
        if (result !== "success") {
          const errorNoticeMap: Record<
            Exclude<typeof result, "success">,
            UploadNotice
          > = {
            too_few_images: { key: "upload.errors.tooFewImages" },
            mismatched_dimensions: { key: "upload.errors.mismatchedWidths" },
            unreliable_overlap: { key: "upload.errors.unreliableOverlap" },
            empty_output: { key: "upload.errors.generation" },
            processing_failed: { key: "upload.errors.generation" },
          };
          setUploadNotice(errorNoticeMap[result]);
          throw new Error(`Static screenshot stitching failed: ${result}`);
        }
        const exportedDimensions = {
          width: canvas.width,
          height: canvas.height,
        };
        const exported = await exportCanvasToImageUrl(canvas);
        canvas.width = 0;
        canvas.height = 0;
        if (isStaleRun()) {
          if (exported?.objectUrl) {
            URL.revokeObjectURL(exported.objectUrl);
          }
          throw new DOMException("Processing cancelled", "AbortError");
        }
        if (!exported) {
          setUploadNotice({ key: "upload.errors.generation" });
          throw new Error("No screenshot was generated.");
        }
        setImageDimensions(exportedDimensions);
        replaceGeneratedImage(exported.url, exported.objectUrl);
        setCurrentStep("preview");
      } catch (error) {
        const isCancelled =
          controller.signal.aborted ||
          (error instanceof Error && error.name === "AbortError");
        if (isCancelled) {
          if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
          }
          if (processingRunIdRef.current === runId) {
            setProcessProgress(0);
            setLastProcessingError(null);
            setLastFailureCode(null);
            setProcessingFailureReason(null);
            setUploadNotice(null);
            setCurrentStep("upload");
            toast(t("processing.cancelled"));
          }
          return;
        }
        if (processingRunIdRef.current !== runId) {
          return;
        }
        setLastProcessingError(
          error instanceof Error ? error.message : String(error),
        );
        console.error("Static screenshot processing failed:", error);
        setCurrentStep("upload");
      } finally {
        if (processingRunIdRef.current === runId) {
          processingRef.current = false;
          processingAbortRef.current = null;
          setIsCancelling(false);
        }
      }
      return;
    }

    if (!selection || recordingStatus !== "ready") return;
    processingRef.current = true;
    const controller = new AbortController();
    processingAbortRef.current = controller;
    const runId = ++processingRunIdRef.current;
    const isStaleRun = () =>
      controller.signal.aborted || processingRunIdRef.current !== runId;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (
      (lastProcessingError !== null || shouldRestartTaskRef.current) &&
      video &&
      !isNativeIos
    ) {
      shouldRestartTaskRef.current = false;
      taskRef.current = new AnalyticsTask(
        getVideoFileAnalytics(selection.file, selection.source),
      );
      taskRef.current.imported(
        getVideoMetadataAnalytics(
          video.duration,
          video.videoWidth,
          video.videoHeight,
        ),
      );
    }
    const task = taskRef.current;
    task?.startGeneration();
    setIsUtilityMenuOpen(false);
    setShowOnboarding(false);
    setIsCancelling(false);
    setCurrentView("main");
    setCurrentStep("processing");
    setProcessProgress(0);
    setProcessingLogs([]);
    setLastProcessingError(null);
    setUploadNotice(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);

    let failureCode: TaskErrorCode = "processing_failed";
    let resolvedFailureCode: StitchingFailureCode | null = null;
    let reportedReason: ProcessingFailureReason | null = null;
    try {
      if (!video || !canvas) {
        failureCode = "resources_unavailable";
        resolvedFailureCode = "unexpected_stitching_failure";
        throw new Error("Video or canvas ref not available");
      }
      const addProcessingLog = (message: string) => {
        if (isStaleRun()) return;
        console.log(message);
        setProcessingLogs((previous) => [...previous.slice(-199), message]);
      };
      canvas.width = 0;
      canvas.height = 0;
      const { processVideo } = await import("./lib/picsew");
      if (isStaleRun()) {
        throw new DOMException("Processing cancelled", "AbortError");
      }
      const result = await processVideo(
        video,
        addProcessingLog,
        canvas,
        (progress) => {
          if (isStaleRun()) return;
          setProcessProgress(Math.round(progress));
        },
        !isNativeIos &&
          new URLSearchParams(window.location.search).get("algorithm") === "v2"
          ? "v2"
          : "v1",
        (reason) => {
          reportedReason = reason;
        },
        controller.signal,
      );
      if (isStaleRun()) {
        throw new DOMException("Processing cancelled", "AbortError");
      }
      if (result !== "success") {
        failureCode = result;
        resolvedFailureCode = normalizeStitchingFailureCode(result);
        throw new Error(`Screenshot generation failed (${result}).`);
      }
      const exportedDimensions = {
        width: canvas.width,
        height: canvas.height,
      };
      const exported = await exportCanvasToImageUrl(canvas);
      canvas.width = 0;
      canvas.height = 0;
      if (isStaleRun()) {
        if (exported?.objectUrl) {
          URL.revokeObjectURL(exported.objectUrl);
        }
        throw new DOMException("Processing cancelled", "AbortError");
      }
      if (!exported) {
        failureCode = "empty_output";
        resolvedFailureCode = "unexpected_stitching_failure";
        throw new Error("No screenshot was generated.");
      }
      task?.generated();
      setImageDimensions(exportedDimensions);
      replaceGeneratedImage(exported.url, exported.objectUrl);
      setCurrentStep("preview");
    } catch (error) {
      const isCancelled =
        controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError");
      if (isCancelled) {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (processingRunIdRef.current === runId) {
          shouldRestartTaskRef.current = true;
          setProcessProgress(0);
          setLastProcessingError(null);
          setLastFailureCode(null);
          setProcessingFailureReason(null);
          setCurrentStep("upload");
          toast(t("processing.cancelled"));
        }
        return;
      }
      if (processingRunIdRef.current !== runId) {
        return;
      }
      setLastFailureCode(
        resolvedFailureCode ?? normalizeStitchingFailureCode(failureCode),
      );
      setProcessingFailureReason(reportedReason);
      setLastProcessingError(
        error instanceof Error ? error.message : String(error),
      );
      task?.error("generate", failureCode);
      console.error("Processing failed:", error);
      setCurrentStep("upload");
    } finally {
      if (processingRunIdRef.current === runId) {
        processingRef.current = false;
        processingAbortRef.current = null;
        setIsCancelling(false);
      }
    }
  };

  const handleCancelProcessing = () => {
    if (!processingRef.current || !processingAbortRef.current) {
      return;
    }
    setIsCancelling(true);
    processingAbortRef.current.abort();
  };

  const handleReset = () => {
    processingAbortRef.current?.abort();
    processingAbortRef.current = null;
    processingRef.current = false;
    processingRunIdRef.current += 1;
    shouldRestartTaskRef.current = false;
    setIsCancelling(false);
    taskRef.current?.cancel("reset");
    taskRef.current = null;
    setIsUtilityMenuOpen(false);
    setCurrentView("main");
    setCurrentStep("upload");
    setSelection(null);
    setSelectedImages((prev) => {
      revokeScreenshotUrls(prev);
      return [];
    });
    setUploadNotice(null);
    setVideoPreviewUrl(null);
    setProcessProgress(0);
    replaceGeneratedImage(null, null);
    setImageDimensions(null);
    setRecordingStatus("checking");
    setVideoMetadata({});
    setProcessingLogs([]);
    setLastProcessingError(null);
    setLastFailureCode(null);
    setProcessingFailureReason(null);
    if (videoRef.current) {
      videoRef.current.src = "";
    }
    if (canvasRef.current) {
      canvasRef.current.width = 0;
      canvasRef.current.height = 0;
    }
  };

  const handlePickNativeMedia = async (
    source: "photos" | "files",
    analyticsSource: VideoSelectionSource,
    mode: "replace" | "append" = "replace",
  ) => {
    setIsPickingNativeVideo(true);
    try {
      const files = await pickNativeMedia(source, {
        imagesOnly: mode === "append",
        limit: MAX_WEB_SCREENSHOTS,
      });
      if (!files.length) return;

      const classification = classifyIncomingFiles(files, {
        imagesOnly: mode === "append",
        existingImageCount: mode === "append" ? selectedImages.length : 0,
        maxImages: MAX_WEB_SCREENSHOTS,
      });

      if (classification.kind === "invalid") {
        setUploadNotice({
          key:
            classification.reason === "mixed_media"
              ? "upload.errors.mixedMedia"
              : "upload.errors.unsupportedFiles",
        });
        return;
      }

      if (classification.kind === "video") {
        setUploadNotice(
          classification.ignoredUnsupportedCount > 0
            ? { key: "upload.errors.unsupportedFiles" }
            : null,
        );
        handleVideoSelect(classification.file, analyticsSource);
        return;
      }

      if (classification.truncatedCount > 0) {
        setUploadNotice({
          key: "upload.errors.tooManyImages",
          params: { max: MAX_WEB_SCREENSHOTS },
        });
      } else if (classification.ignoredUnsupportedCount > 0) {
        setUploadNotice({ key: "upload.errors.unsupportedFiles" });
      } else {
        setUploadNotice(null);
      }

      if (classification.files.length > 0) {
        if (mode === "append") {
          handleImagesAdd(classification.files);
        } else {
          handleImagesSelect(classification.files);
        }
      }
    } catch (error) {
      if (!isLikelyUserCancellation(error)) {
        console.error("Failed to import media natively:", error);
        toast.error(t("upload.native.failed"));
      }
    } finally {
      setIsPickingNativeVideo(false);
    }
  };

  const handleDownload = async () => {
    if (!generatedImage) {
      return;
    }

    if (exportingRef.current) return;
    exportingRef.current = true;
    const task = taskRef.current;
    task?.requestExport("download");

    try {
      if (canUseNativePhotoSave()) {
        await saveImageToPhotos(generatedImage, "long-screenshot.png");
        toast.success(t("preview.save.success"));
      } else {
        const link = document.createElement("a");
        link.href = generatedImage;
        link.download = "long-screenshot.png";
        link.click();
        toast.success(t("preview.download.started"));
      }

      task?.dispatched("download");
    } catch (error) {
      task?.error("export", "export_failed", "download");
      console.error("Failed to export image:", error);
      toast.error(t("preview.save.failed"));
    } finally {
      exportingRef.current = false;
    }
  };

  const handleShare = async () => {
    if (!generatedImage || exportingRef.current) return;
    exportingRef.current = true;
    const task = taskRef.current;
    task?.requestExport("share");
    try {
      await shareGeneratedImage(generatedImage, {
        title: t("preview.share.title"),
        text: t("preview.share.text"),
        fileName: "long-screenshot.png",
      });
      task?.dispatched("share");
    } catch (error) {
      // Web Share signals explicit cancellation with AbortError; never classify by raw text.
      if (error instanceof Error && error.name === "AbortError")
        task?.cancel("share_cancelled");
      else task?.error("export", "export_failed", "share");
      throw error;
    } finally {
      exportingRef.current = false;
    }
  };

  const resolveExportCanvas = async (): Promise<{
    canvas: HTMLCanvasElement;
    shouldRelease: boolean;
  }> => {
    const retained = canvasRef.current;
    if (retained && retained.width > 0 && retained.height > 0) {
      return { canvas: retained, shouldRelease: false };
    }
    if (!generatedImage) {
      throw new Error("No stitched screenshot is available to export.");
    }
    const decoded = await loadCanvasFromImageUrl(generatedImage);
    return { canvas: decoded, shouldRelease: true };
  };

  const triggerBlobDownload = (blob: Blob, fileName: string) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") resolve(reader.result);
        else reject(new Error("Failed to encode image for saving."));
      };
      reader.onerror = () =>
        reject(new Error("Failed to encode image for saving."));
      reader.readAsDataURL(blob);
    });

  const handleCustomExport = async (options: ExportOptions) => {
    if (!generatedImage || exportingRef.current) return;
    exportingRef.current = true;
    const task = taskRef.current;
    task?.requestExport("download");

    let resolved: { canvas: HTMLCanvasElement; shouldRelease: boolean } | null =
      null;
    try {
      resolved = await resolveExportCanvas();
      const bundle = await exportCanvas(resolved.canvas, options);

      if (canUseNativePhotoSave() && options.format !== "pdf") {
        for (const file of bundle.files) {
          const dataUrl = await blobToDataUrl(file.blob);
          await saveImageToPhotos(dataUrl, file.fileName);
        }
        toast.success(t("preview.save.success"));
      } else if (canUseNativePhotoSave() && options.format === "pdf") {
        await shareExportFiles(bundle.files, {
          title: t("preview.share.title"),
          text: t("preview.share.text"),
        });
      } else {
        triggerBlobDownload(bundle.downloadBlob, bundle.downloadFileName);
        if (bundle.files.length > 1) {
          toast.success(
            t("preview.export.downloadSlicesStarted", {
              count: bundle.files.length,
            }),
          );
        } else {
          toast.success(
            t("preview.export.downloadStarted", {
              fileName: bundle.downloadFileName,
            }),
          );
        }
      }

      task?.dispatched("download");
    } catch (error) {
      task?.error("export", "export_failed", "download");
      console.error("Failed to export with custom options:", error);
      toast.error(t("preview.export.failed"));
      throw error;
    } finally {
      if (resolved?.shouldRelease) {
        resolved.canvas.width = 0;
        resolved.canvas.height = 0;
      }
      exportingRef.current = false;
    }
  };

  const handleCustomShare = async (options: ExportOptions) => {
    if (!generatedImage || exportingRef.current) return;
    exportingRef.current = true;
    const task = taskRef.current;
    task?.requestExport("share");

    let resolved: { canvas: HTMLCanvasElement; shouldRelease: boolean } | null =
      null;
    try {
      resolved = await resolveExportCanvas();
      const bundle = await exportCanvas(resolved.canvas, options);
      await shareExportFiles(bundle.files, {
        title: t("preview.share.title"),
        text: t("preview.share.text"),
        fallbackZip:
          bundle.files.length > 1
            ? {
                fileName: bundle.downloadFileName,
                blob: bundle.downloadBlob,
              }
            : undefined,
      });
      task?.dispatched("share");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        task?.cancel("share_cancelled");
      } else {
        task?.error("export", "export_failed", "share");
      }
      throw error;
    } finally {
      if (resolved?.shouldRelease) {
        resolved.canvas.width = 0;
        resolved.canvas.height = 0;
      }
      exportingRef.current = false;
    }
  };

  const handleOpenFeedbackPage = () => {
    if (currentStep === "processing" || processingRef.current) {
      return;
    }
    setIsUtilityMenuOpen(false);
    setCurrentView("feedback");
    trackEvent(ANALYTICS_EVENTS.feedbackOpened, {
      feedback_stage: currentStep,
    });
  };

  const handleOpenGuide = () => {
    if (currentStep === "processing" || processingRef.current) {
      return;
    }
    setShowOnboarding(true);
  };

  const isPreview = currentView === "main" && currentStep === "preview";
  const isUploadRoute = currentView === "main" && currentStep === "upload";
  const isProcessingRoute =
    currentView === "main" && currentStep === "processing";

  const overviewSteps = [
    {
      index: "01",
      title: t("upload.desktopOverview.step1Title"),
      description: t("upload.desktopOverview.step1Desc"),
    },
    {
      index: "02",
      title: t("upload.desktopOverview.step2Title"),
      description: t("upload.desktopOverview.step2Desc"),
    },
    {
      index: "03",
      title: t("upload.desktopOverview.step3Title"),
      description: t("upload.desktopOverview.step3Desc"),
    },
  ];

  return (
    <div
      className={`product-shell ${isPreview ? "product-shell--preview" : ""} ${isUploadRoute ? "product-shell--upload" : ""} ${currentView === "main" && currentStep === "processing" ? "product-shell--processing" : ""} ${isNativeIos ? "ios-app-shell" : ""}`}
    >
      <SEO
        title={t("app.title")}
        description={t("app.subtitle")}
        keywords="screenshot, stitching, long screenshot, video to image, picsew"
      />
      <Toaster
        position="top-center"
        offset={{ top: 76 }}
        mobileOffset={{ top: 76 }}
        theme={theme}
      />
      {!isPreview && (
        <header className="product-header ios-safe-top">
          {currentView === "feedback" ? (
            <button
              type="button"
              className="app-secondary-back"
              onClick={() => setCurrentView("main")}
            >
              <ChevronLeft aria-hidden="true" />
              <span>{t("feedback.page.back")}</span>
            </button>
          ) : (
            <>
              <div className="product-brand">
                <span className="product-brand-mark" aria-hidden="true">
                  <ScanLine />
                </span>
                <span>{t("app.brandTitle")}</span>
                <span className="product-brand-badge">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("app.brandBadge")}</span>
                </span>
              </div>
              <div className="product-header-actions">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="app-utility-menu-button product-theme-button"
                  onClick={handleToggleTheme}
                  aria-label={
                    theme === "dark"
                      ? t("app.theme.switchToLight")
                      : t("app.theme.switchToDark")
                  }
                  title={
                    theme === "dark"
                      ? t("app.theme.switchToLight")
                      : t("app.theme.switchToDark")
                  }
                >
                  {theme === "dark" ? (
                    <Sun className="h-4.5 w-4.5" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4.5 w-4.5" aria-hidden="true" />
                  )}
                </Button>
                <AppUtilityMenu
                  open={isProcessingRoute ? false : isUtilityMenuOpen}
                  onOpenChange={setIsUtilityMenuOpen}
                  onOpenFeedbackPage={handleOpenFeedbackPage}
                  onOpenGuide={handleOpenGuide}
                  theme={theme}
                  onToggleTheme={handleToggleTheme}
                  disabled={isProcessingRoute}
                />
              </div>
            </>
          )}
        </header>
      )}
      <main className="product-main">
        {currentView === "feedback" ? (
          <FeedbackPage
            currentStep={currentStep}
            videoMetadata={videoMetadata}
            lastProcessingError={lastProcessingError}
            processingLogs={processingLogs}
            onBack={() => setCurrentView("main")}
          />
        ) : isUploadRoute ? (
          <div className="product-upload-layout">
            <div className="product-upload-intro">
              <div className="product-heading">
                <span className="product-intro-eyebrow">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("upload.desktopOverview.eyebrow")}</span>
                </span>
                <h1>{t("app.routes.upload.title")}</h1>
                <p>{t("app.routes.upload.subtitle")}</p>
              </div>
              <ol className="product-studio-steps" aria-hidden="true">
                {overviewSteps.map((step, index) => (
                  <li key={step.index} className="product-studio-step">
                    <span
                      className={`product-studio-step-num product-studio-step-num--${index + 1}`}
                    >
                      {step.index}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="product-studio-step-title">{step.title}</p>
                      <p className="product-studio-step-desc">
                        {step.description}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="product-upload-workspace">
              <VideoUpload
                selectedVideo={selectedVideo}
                videoPreviewUrl={videoPreviewUrl}
                videoMetadata={videoMetadata}
                onVideoSelect={handleVideoSelect}
                selectedImages={selectedImages}
                onImagesSelect={handleImagesSelect}
                onImagesAdd={handleImagesAdd}
                onImageRemove={handleImageRemove}
                onImagesReorder={handleImagesReorder}
                onClearSelection={handleClearSelection}
                onStartProcessing={handleStartProcessing}
                engineStatus={engineStatus}
                recordingStatus={recordingStatus}
                generationFailed={lastProcessingError !== null}
                inlineError={uploadNotice}
                onSelectionNotice={setUploadNotice}
                failureCode={lastFailureCode}
                generationFailureReason={processingFailureReason}
                onReportIssue={handleOpenFeedbackPage}
                videoPickerRef={videoPickerRef}
                onReload={() => window.location.reload()}
                supportsNativeImport={canUseNativeVideoImport()}
                isPickingNativeVideo={isPickingNativeVideo}
                onPickFromPhotos={() =>
                  handlePickNativeMedia("photos", "native_photos", "replace")
                }
                onPickFromFiles={() =>
                  handlePickNativeMedia("files", "native_files", "replace")
                }
                onAddMorePhotos={() =>
                  handlePickNativeMedia("photos", "native_photos", "append")
                }
                onAddMoreFiles={() =>
                  handlePickNativeMedia("files", "native_files", "append")
                }
              />
            </div>
          </div>
        ) : currentStep === "processing" ? (
          <>
            <div className="product-heading">
              <h1>{t("app.routes.processing.title")}</h1>
              <p>{t("app.routes.processing.subtitle")}</p>
            </div>
            <ProcessingView
              progress={processProgress}
              onCancel={handleCancelProcessing}
              isCancelling={isCancelling}
            />
          </>
        ) : (
          <PreviewView
            imageUrl={generatedImage!}
            imageDimensions={imageDimensions ?? undefined}
            onDownload={handleDownload}
            onShare={handleShare}
            onCustomExport={handleCustomExport}
            onCustomShare={handleCustomShare}
            onReset={handleReset}
            isNativeSave={canUseNativePhotoSave()}
          />
        )}
      </main>

      {/* Hidden elements for processing */}
      <video
        ref={videoRef}
        className="hidden"
        muted
        playsInline
        preload="metadata"
      />
      <canvas ref={canvasRef} className="hidden" />

      <OnboardingDialog
        open={showOnboarding}
        onSkip={dismissOnboarding}
        onStart={dismissOnboarding}
        onRestoreFocus={() => videoPickerRef.current?.focus()}
      />
    </div>
  );
}
