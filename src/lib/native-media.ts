import { Capacitor, registerPlugin } from "@capacitor/core";
import { FilePicker, type PickedFile } from "@capawesome/capacitor-file-picker";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

type NativeShareOptions = {
  title: string;
  text: string;
  fileName?: string;
};

type PicsewMediaPlugin = {
  saveImageToPhotos(options: {
    dataUrl: string;
    fileName?: string;
  }): Promise<{ saved: boolean }>;
};

const PicsewMedia = registerPlugin<PicsewMediaPlugin>("PicsewMedia");

export type NativeVideoSource = "photos" | "files";

const DEFAULT_IMAGE_FILE_NAME = "long-screenshot.png";

export const isNativeIosApp = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

export const canUseNativeVideoImport = () => isNativeIosApp();

export const canUseNativeShare = () => isNativeIosApp();

export const canUseNativePhotoSave = () => isNativeIosApp();

export const isLikelyUserCancellation = (error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error);

  const normalized = message.toLowerCase();
  return (
    normalized.includes("cancel") ||
    normalized.includes("dismiss") ||
    normalized.includes("aborted")
  );
};

const stripDataUrlPrefix = (value: string) =>
  value.includes(",") ? value.slice(value.indexOf(",") + 1) : value;

const inferMimeType = (pickedFile: PickedFile) => {
  if (pickedFile.mimeType) {
    return pickedFile.mimeType;
  }
  const extension = pickedFile.name?.split(".").at(-1)?.toLowerCase();
  if (extension === "png") return "image/png";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "webp") return "image/webp";
  if (extension === "mp4") return "video/mp4";
  return "video/quicktime";
};

const inferLastModified = (pickedFile: PickedFile) =>
  pickedFile.modifiedAt ?? Date.now();

const fetchPickedBlob = async (pickedFile: PickedFile) => {
  if (pickedFile.blob) {
    return pickedFile.blob;
  }

  if (pickedFile.path) {
    const normalizedPath = Capacitor.convertFileSrc(pickedFile.path);
    const response = await fetch(normalizedPath);
    if (!response.ok) {
      throw new Error(`Failed to read selected file (${response.status}).`);
    }

    return response.blob();
  }

  if (pickedFile.data) {
    const binary = atob(stripDataUrlPrefix(pickedFile.data));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new Blob([bytes], {
      type: inferMimeType(pickedFile),
    });
  }

  throw new Error("Selected file did not include readable data.");
};

const toBrowserFile = async (pickedFile: PickedFile) => {
  const mimeType = inferMimeType(pickedFile);
  const blob = await fetchPickedBlob(pickedFile);
  const defaultName = mimeType.startsWith("image/")
    ? `screenshot.${mimeType.split("/")[1] || "png"}`
    : "video.mov";
  return new File([blob], pickedFile.name || defaultName, {
    type: mimeType,
    lastModified: inferLastModified(pickedFile),
  });
};

export const resolveDataUrl = async (imageUrl: string): Promise<string> => {
  if (imageUrl.startsWith("data:")) {
    return imageUrl;
  }
  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error(`Failed to read generated image (${response.status}).`);
  }
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not encode image as data URL."));
      }
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("Failed to read generated image blob."));
    reader.readAsDataURL(blob);
  });
};

const writeImageToTemporaryFile = async (
  imageUrl: string,
  fileName = DEFAULT_IMAGE_FILE_NAME,
) => {
  const dataUrl = await resolveDataUrl(imageUrl);
  const path = `picsew/${Date.now()}-${fileName}`;
  await Filesystem.writeFile({
    path,
    directory: Directory.Temporary,
    data: stripDataUrlPrefix(dataUrl),
    recursive: true,
  });

  return Filesystem.getUri({
    path,
    directory: Directory.Temporary,
  });
};

const NATIVE_MEDIA_LIMIT = 50;

export const pickNativeMedia = async (
  source: NativeVideoSource,
  options: { imagesOnly?: boolean; limit?: number } = {},
): Promise<File[]> => {
  const limit = options.limit ?? NATIVE_MEDIA_LIMIT;
  const result =
    source === "photos"
      ? options.imagesOnly
        ? await FilePicker.pickImages({ limit })
        : await FilePicker.pickMedia({ limit })
      : await FilePicker.pickFiles({
          limit,
          types: options.imagesOnly
            ? ["image/png", "image/jpeg", "image/webp"]
            : ["video/*", "image/png", "image/jpeg", "image/webp"],
        });

  if (!result.files.length) {
    return [];
  }

  return Promise.all(
    result.files.map((pickedFile) => toBrowserFile(pickedFile)),
  );
};

export const pickNativeVideo = async (source: NativeVideoSource) => {
  const result =
    source === "photos"
      ? await FilePicker.pickVideos({ limit: 1 })
      : await FilePicker.pickFiles({
          limit: 1,
          types: ["video/*"],
        });

  const pickedFile = result.files[0];
  if (!pickedFile) {
    return null;
  }

  return toBrowserFile(pickedFile);
};

export const saveImageToPhotos = async (
  imageUrl: string,
  fileName = DEFAULT_IMAGE_FILE_NAME,
) => {
  if (!canUseNativePhotoSave()) {
    throw new Error("Native photo saving is only available on iOS.");
  }

  const dataUrl = await resolveDataUrl(imageUrl);
  return PicsewMedia.saveImageToPhotos({
    dataUrl,
    fileName,
  });
};

export type ShareableExportFile = {
  fileName: string;
  mimeType: string;
  blob: Blob;
};

type MultiFileShareOptions = {
  title: string;
  text: string;
  fallbackZip?: {
    fileName: string;
    blob: Blob;
  };
};

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
};

export const shareExportFiles = async (
  files: ShareableExportFile[],
  options: MultiFileShareOptions,
) => {
  if (files.length === 0) {
    throw new Error("No files available to share.");
  }

  if (canUseNativeShare()) {
    const timestamp = Date.now();
    const uris: string[] = [];
    for (const file of files) {
      const path = `picsew/${timestamp}-${file.fileName}`;
      const base64 = await blobToBase64(file.blob);
      await Filesystem.writeFile({
        path,
        directory: Directory.Temporary,
        data: base64,
        recursive: true,
      });
      const uri = await Filesystem.getUri({
        path,
        directory: Directory.Temporary,
      });
      uris.push(uri.uri);
    }

    await Share.share({
      title: options.title,
      text: options.text,
      files: uris,
    });
    return;
  }

  if (!navigator.share) {
    throw new Error("Sharing is not supported in this browser.");
  }

  const webFiles = files.map(
    (file) => new File([file.blob], file.fileName, { type: file.mimeType }),
  );

  if (navigator.canShare?.({ files: webFiles })) {
    await navigator.share({
      files: webFiles,
      title: options.title,
      text: options.text,
    });
    return;
  }

  if (webFiles.length > 1 && options.fallbackZip) {
    const zipFile = new File(
      [options.fallbackZip.blob],
      options.fallbackZip.fileName,
      { type: "application/zip" },
    );
    if (navigator.canShare?.({ files: [zipFile] })) {
      await navigator.share({
        files: [zipFile],
        title: options.title,
        text: options.text,
      });
      return;
    }
  }

  throw new Error("File sharing is not supported in this browser.");
};

export const shareGeneratedImage = async (
  imageDataUrl: string,
  options: NativeShareOptions,
) => {
  if (canUseNativeShare()) {
    const fileUri = await writeImageToTemporaryFile(
      imageDataUrl,
      options.fileName,
    );
    await Share.share({
      title: options.title,
      text: options.text,
      files: [fileUri.uri],
    });
    return;
  }

  if (!navigator.share) {
    throw new Error("Sharing is not supported in this browser.");
  }

  const response = await fetch(imageDataUrl);
  const blob = await response.blob();
  const file = new File([blob], options.fileName ?? DEFAULT_IMAGE_FILE_NAME, {
    type: blob.type || "image/png",
  });

  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({
      files: [file],
      title: options.title,
      text: options.text,
    });
    return;
  }

  await navigator.share({
    title: options.title,
    text: options.text,
    url: imageDataUrl,
  });
};

export const supportsImageSharing = () =>
  canUseNativeShare() || typeof navigator.share !== "undefined";

export const getBase64Payload = stripDataUrlPrefix;
