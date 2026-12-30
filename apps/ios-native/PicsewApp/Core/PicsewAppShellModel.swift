import Foundation
import Observation
import PicsewAppCore
import PicsewMedia

public struct PicsewImageSize: Sendable, Equatable {
    public let width: Int
    public let height: Int

    public init(width: Int, height: Int) {
        self.width = width
        self.height = height
    }
}

@MainActor
@Observable
public final class PicsewAppShellModel {
    public static let maxStaticImageCount = PicsewMediaAnalyzer.maxStaticImageCount

    public let composition: AppComposition

    public var route: AppRoute
    public var showsOnboarding: Bool
    public var selectedVideoURL: URL?
    public var selectedImageURLs: [URL]
    public var selectedImageSizes: [URL: PicsewImageSize]
    public var progress: PicsewAppPipelineProgress?
    public var progressHistory: [PicsewAppPipelineStage]
    public var result: PicsewAppPipelineResult?
    public var errorMessage: String?
    public var exportMessage: String?
    public var shareURL: URL?
    public var isRunning: Bool
    public var isPreparingShare: Bool
    public var isSavingResult: Bool

    private let pipeline: any PicsewAppPipelineRunning
    private let systemClient: PicsewSystemClient
    private let mediaAnalyzer: PicsewMediaAnalyzer

    public init(
        composition: AppComposition = .bootstrap,
        pipeline: any PicsewAppPipelineRunning = PicsewNativeAppPipeline(),
        systemClient: PicsewSystemClient = .unavailable,
        mediaAnalyzer: PicsewMediaAnalyzer = PicsewMediaAnalyzer(),
        route: AppRoute = .upload,
        showsOnboarding: Bool = true
    ) {
        self.composition = composition
        self.pipeline = pipeline
        self.systemClient = systemClient
        self.mediaAnalyzer = mediaAnalyzer
        self.route = route
        self.showsOnboarding = showsOnboarding
        self.selectedVideoURL = nil
        self.selectedImageURLs = []
        self.selectedImageSizes = [:]
        self.progress = nil
        self.progressHistory = []
        self.result = nil
        self.errorMessage = nil
        self.exportMessage = nil
        self.shareURL = nil
        self.isRunning = false
        self.isPreparingShare = false
        self.isSavingResult = false
    }

    public var hasSelection: Bool {
        selectedVideoURL != nil || !selectedImageURLs.isEmpty
    }

    public var expectedImageWidth: Int? {
        let widths = selectedImageURLs.compactMap { selectedImageSizes[$0]?.width }
        guard !widths.isEmpty else { return nil }
        var counts = [Int: Int]()
        for width in widths {
            counts[width, default: 0] += 1
        }
        return widths.max { lhs, rhs in
            (counts[lhs] ?? 0) < (counts[rhs] ?? 0)
        }
    }

    public var mismatchedImageURLs: Set<URL> {
        guard let expectedWidth = expectedImageWidth else { return [] }
        return Set(selectedImageURLs.filter { url in
            guard let size = selectedImageSizes[url] else { return false }
            return size.width != expectedWidth
        })
    }

    public var hasMismatchedImageWidths: Bool {
        !mismatchedImageURLs.isEmpty
    }

    public var uniformImageSize: PicsewImageSize? {
        guard !selectedImageURLs.isEmpty,
              let first = selectedImageSizes[selectedImageURLs[0]],
              selectedImageURLs.allSatisfy({ selectedImageSizes[$0] == first }) else {
            return nil
        }
        return first
    }

    public var canStartProcessing: Bool {
        guard !isRunning else { return false }
        if !selectedImageURLs.isEmpty {
            return selectedImageURLs.count >= 2 && !hasMismatchedImageWidths
        }
        return selectedVideoURL != nil
    }

    public func dismissOnboarding() {
        showsOnboarding = false
    }

    public func selectVideo(url: URL) {
        selectedVideoURL = url
        selectedImageURLs = []
        selectedImageSizes = [:]
        errorMessage = nil
        exportMessage = nil
        shareURL = nil
        result = nil
        route = .upload
    }

    public func selectImages(urls: [URL]) {
        selectedVideoURL = nil
        let capped = Array(urls.prefix(Self.maxStaticImageCount))
        selectedImageURLs = capped
        selectedImageSizes = probeImageSizes(for: capped)
        exportMessage = nil
        shareURL = nil
        result = nil
        route = .upload
        refreshImageValidationError(truncated: urls.count > Self.maxStaticImageCount)
    }

    public func appendImages(urls: [URL]) {
        guard !urls.isEmpty else { return }
        selectedVideoURL = nil
        let remaining = max(0, Self.maxStaticImageCount - selectedImageURLs.count)
        let accepted = Array(urls.prefix(remaining))
        selectedImageURLs.append(contentsOf: accepted)
        for (url, size) in probeImageSizes(for: accepted) {
            selectedImageSizes[url] = size
        }
        exportMessage = nil
        shareURL = nil
        result = nil
        route = .upload
        refreshImageValidationError(truncated: urls.count > accepted.count)
    }

    public func removeImage(at index: Int) {
        guard selectedImageURLs.indices.contains(index) else { return }
        let removed = selectedImageURLs.remove(at: index)
        selectedImageSizes.removeValue(forKey: removed)
        refreshImageValidationError(truncated: false)
    }

    public func moveImage(from sourceIndex: Int, to destinationIndex: Int) {
        guard selectedImageURLs.indices.contains(sourceIndex),
              selectedImageURLs.indices.contains(destinationIndex),
              sourceIndex != destinationIndex else {
            return
        }
        let item = selectedImageURLs.remove(at: sourceIndex)
        selectedImageURLs.insert(item, at: destinationIndex)
        refreshImageValidationError(truncated: false)
    }

    public func clearSelection() {
        selectedVideoURL = nil
        selectedImageURLs = []
        selectedImageSizes = [:]
        progress = nil
        progressHistory = []
        result = nil
        errorMessage = nil
        exportMessage = nil
        shareURL = nil
        isRunning = false
        isPreparingShare = false
        isSavingResult = false
        route = .upload
    }

    public func importPickedVideo(from sourceURL: URL) async {
        do {
            let importedURL = try await systemClient.importVideoFile(sourceURL)
            selectVideo(url: importedURL)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func importPickedImages(from sourceURLs: [URL], append: Bool = false) async {
        guard !sourceURLs.isEmpty else { return }
        do {
            let importedURLs = try await systemClient.importImageFiles(sourceURLs)
            if append && !selectedImageURLs.isEmpty {
                appendImages(urls: importedURLs)
            } else {
                selectImages(urls: importedURLs)
            }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func showFeedback() {
        route = .feedback
    }

    public func returnToUpload() {
        route = .upload
    }

    public func startProcessing() async {
        let isStaticBatch = !selectedImageURLs.isEmpty
        if isStaticBatch {
            guard selectedImageURLs.count >= 2 else {
                errorMessage = "Select at least 2 screenshots to stitch."
                return
            }
            guard !hasMismatchedImageWidths else {
                errorMessage = "Screenshots must have the same width. Remove or replace mismatched images."
                return
            }
        } else if selectedVideoURL == nil {
            errorMessage = "Select a video or at least 2 screenshots before processing."
            return
        }

        route = .processing
        isRunning = true
        errorMessage = nil
        exportMessage = nil
        shareURL = nil
        result = nil
        progress = nil
        progressHistory = []

        let progressBridge = ProgressBridge { [weak self] progress in
            guard let self else { return }
            self.progress = progress
            self.progressHistory.append(progress.stage)
        }

        do {
            let pipelineResult: PicsewAppPipelineResult
            if isStaticBatch {
                pipelineResult = try await pipeline.run(
                    imageURLs: selectedImageURLs,
                    onProgress: progressBridge.callback
                )
            } else if let selectedVideoURL {
                pipelineResult = try await pipeline.run(
                    videoURL: selectedVideoURL,
                    onProgress: progressBridge.callback
                )
            } else {
                throw PicsewMediaError.missingVideoTrack
            }
            result = pipelineResult
            route = .preview
        } catch {
            errorMessage = error.localizedDescription
            route = .upload
        }

        isRunning = false
    }

    private func probeImageSizes(for urls: [URL]) -> [URL: PicsewImageSize] {
        var sizes = [URL: PicsewImageSize]()
        for url in urls {
            if let dims = try? mediaAnalyzer.loadImageDimensions(from: url) {
                sizes[url] = PicsewImageSize(width: dims.width, height: dims.height)
            }
        }
        return sizes
    }

    private func refreshImageValidationError(truncated: Bool) {
        if hasMismatchedImageWidths {
            errorMessage = "Screenshots must have the same width. Remove or replace mismatched images."
        } else if selectedImageURLs.count == 1 {
            errorMessage = "Select at least 2 screenshots to stitch."
        } else if truncated {
            errorMessage = "Up to \(Self.maxStaticImageCount) screenshots can be stitched at once. Extra files were skipped."
        } else {
            errorMessage = nil
        }
    }

    public func prepareShareIfNeeded() async {
        guard !isPreparingShare, shareURL == nil, let stitchedImage = result?.stitchedImage else {
            return
        }

        isPreparingShare = true
        defer { isPreparingShare = false }

        do {
            shareURL = try await systemClient.prepareShareFile(stitchedImage)
        } catch {
            exportMessage = error.localizedDescription
        }
    }

    public func saveResultToPhotos() async {
        guard !isSavingResult, let stitchedImage = result?.stitchedImage else {
            return
        }

        isSavingResult = true
        defer { isSavingResult = false }

        do {
            try await systemClient.saveStitchedImageToPhotos(stitchedImage)
            exportMessage = "Saved to Photos."
        } catch {
            exportMessage = error.localizedDescription
        }
    }
}

private final class ProgressBridge: @unchecked Sendable {
    private let update: @MainActor (PicsewAppPipelineProgress) -> Void

    init(update: @escaping @MainActor (PicsewAppPipelineProgress) -> Void) {
        self.update = update
    }

    var callback: @Sendable (PicsewAppPipelineProgress) -> Void {
        { [bridge = self] progress in
            Task { @MainActor in
                bridge.update(progress)
            }
        }
    }
}
