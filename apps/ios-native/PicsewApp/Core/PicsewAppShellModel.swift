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
    public var failureCode: PicsewStitchingFailureCode?
    public var errorMessage: String?
    public var failureGuidance: String?
    public var statusMessage: String?
    public var exportMessage: String?
    public var shareURLs: [URL]
    public var customShareURLs: [URL]
    public var exportOptions: PicsewExportOptions
    public var isRunning: Bool
    public var isCancelling: Bool
    public var isPreparingShare: Bool
    public var isPreparingCustomShare: Bool
    public var isSavingResult: Bool

    public var shareURL: URL? {
        shareURLs.first
    }

    private let pipeline: any PicsewAppPipelineRunning
    private let systemClient: PicsewSystemClient
    private let mediaAnalyzer: PicsewMediaAnalyzer
    private var processingTask: Task<Void, Never>?
    private var activeRunID: UUID?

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
        self.failureCode = nil
        self.errorMessage = nil
        self.failureGuidance = nil
        self.statusMessage = nil
        self.exportMessage = nil
        self.shareURLs = []
        self.customShareURLs = []
        self.exportOptions = .default
        self.isRunning = false
        self.isCancelling = false
        self.isPreparingShare = false
        self.isPreparingCustomShare = false
        self.isSavingResult = false
        self.processingTask = nil
        self.activeRunID = nil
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
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
        statusMessage = nil
        exportMessage = nil
        shareURLs = []
        customShareURLs = []
        result = nil
        route = .upload
    }

    public func selectImages(urls: [URL]) {
        selectedVideoURL = nil
        let capped = Array(urls.prefix(Self.maxStaticImageCount))
        selectedImageURLs = capped
        selectedImageSizes = probeImageSizes(for: capped)
        failureCode = nil
        failureGuidance = nil
        statusMessage = nil
        exportMessage = nil
        shareURLs = []
        customShareURLs = []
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
        failureCode = nil
        failureGuidance = nil
        statusMessage = nil
        exportMessage = nil
        shareURLs = []
        customShareURLs = []
        result = nil
        route = .upload
        refreshImageValidationError(truncated: urls.count > accepted.count)
    }

    public func removeImage(at index: Int) {
        guard selectedImageURLs.indices.contains(index) else { return }
        let removed = selectedImageURLs.remove(at: index)
        selectedImageSizes.removeValue(forKey: removed)
        failureCode = nil
        failureGuidance = nil
        statusMessage = nil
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
        failureCode = nil
        failureGuidance = nil
        statusMessage = nil
        refreshImageValidationError(truncated: false)
    }

    public func clearSelection() {
        activeRunID = nil
        processingTask?.cancel()
        processingTask = nil
        selectedVideoURL = nil
        selectedImageURLs = []
        selectedImageSizes = [:]
        progress = nil
        progressHistory = []
        result = nil
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
        statusMessage = nil
        exportMessage = nil
        shareURLs = []
        customShareURLs = []
        exportOptions = .default
        isRunning = false
        isCancelling = false
        isPreparingShare = false
        isPreparingCustomShare = false
        isSavingResult = false
        route = .upload
    }

    public func importPickedVideo(from sourceURL: URL) async {
        do {
            let importedURL = try await systemClient.importVideoFile(sourceURL)
            selectVideo(url: importedURL)
        } catch {
            failureCode = nil
            failureGuidance = nil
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
            failureCode = nil
            failureGuidance = nil
            errorMessage = error.localizedDescription
        }
    }

    public func showFeedback() {
        guard route != .processing, !isRunning else { return }
        route = .feedback
    }

    public func returnToUpload() {
        route = .upload
    }

    public func cancelProcessing() {
        guard isRunning else { return }
        isCancelling = true
        let taskToCancel = processingTask
        activeRunID = nil
        processingTask = nil
        taskToCancel?.cancel()

        result = nil
        progress = nil
        progressHistory = []
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
        statusMessage = "Stitching cancelled. Your recording is still selected."
        isRunning = false
        isCancelling = false
        route = .upload
    }

    public func startProcessing() async {
        guard !isRunning else { return }
        let isStaticBatch = !selectedImageURLs.isEmpty
        if isStaticBatch {
            guard selectedImageURLs.count >= 2 else {
                failureCode = nil
                failureGuidance = nil
                errorMessage = "Select at least 2 screenshots to stitch."
                return
            }
            guard !hasMismatchedImageWidths else {
                failureCode = nil
                failureGuidance = nil
                errorMessage = "Screenshots must have the same width. Remove or replace mismatched images."
                return
            }
        } else if selectedVideoURL == nil {
            failureCode = nil
            failureGuidance = nil
            errorMessage = "Select a video or at least 2 screenshots before processing."
            return
        }

        let runID = UUID()
        activeRunID = runID
        route = .processing
        isRunning = true
        isCancelling = false
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
        statusMessage = nil
        exportMessage = nil
        shareURLs = []
        customShareURLs = []
        result = nil
        progress = nil
        progressHistory = []

        let progressBridge = ProgressBridge { [weak self] progress in
            guard let self, self.activeRunID == runID, !self.isCancelling else { return }
            self.progress = progress
            self.progressHistory.append(progress.stage)
        }

        let pipeline = self.pipeline
        let imageURLs = self.selectedImageURLs
        let videoURL = self.selectedVideoURL
        let task = Task { [weak self] in
            guard let self else { return }
            do {
                let pipelineResult: PicsewAppPipelineResult
                if isStaticBatch {
                    pipelineResult = try await pipeline.run(
                        imageURLs: imageURLs,
                        onProgress: progressBridge.callback
                    )
                } else if let videoURL {
                    pipelineResult = try await pipeline.run(
                        videoURL: videoURL,
                        onProgress: progressBridge.callback
                    )
                } else {
                    throw PicsewMediaError.missingVideoTrack
                }
                try Task.checkCancellation()
                guard self.activeRunID == runID else { return }
                self.result = pipelineResult
                self.route = .preview
            } catch is CancellationError {
                guard self.activeRunID == runID else { return }
                self.result = nil
                self.progress = nil
                self.progressHistory = []
                self.failureCode = nil
                self.errorMessage = nil
                self.failureGuidance = nil
                self.statusMessage = "Stitching cancelled. Your recording is still selected."
                self.route = .upload
            } catch {
                guard self.activeRunID == runID else { return }
                if Task.isCancelled {
                    self.result = nil
                    self.progress = nil
                    self.progressHistory = []
                    self.failureCode = nil
                    self.errorMessage = nil
                    self.failureGuidance = nil
                    self.statusMessage = "Stitching cancelled. Your recording is still selected."
                    self.route = .upload
                } else {
                    let presentation = PicsewStitchingFailureMapper.presentation(for: error)
                    self.failureCode = presentation.code
                    self.errorMessage = presentation.title
                    self.failureGuidance = presentation.guidance
                    self.statusMessage = nil
                    self.route = .upload
                }
            }

            if self.activeRunID == runID {
                self.isRunning = false
                self.isCancelling = false
                self.processingTask = nil
                self.activeRunID = nil
            }
        }

        processingTask = task
        await task.value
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
        guard !isPreparingShare, shareURLs.isEmpty, let stitchedImage = result?.stitchedImage else {
            return
        }

        isPreparingShare = true
        defer { isPreparingShare = false }

        do {
            shareURLs = try await systemClient.prepareShareFiles(stitchedImage, .default)
        } catch {
            exportMessage = error.localizedDescription
        }
    }

    public func prepareCustomShare(options: PicsewExportOptions) async {
        guard let stitchedImage = result?.stitchedImage else {
            return
        }

        isPreparingCustomShare = true
        customShareURLs = []
        defer { isPreparingCustomShare = false }

        do {
            customShareURLs = try await systemClient.prepareShareFiles(stitchedImage, options)
        } catch {
            exportMessage = error.localizedDescription
        }
    }

    public func saveResultToPhotos() async {
        await saveExportToPhotos(options: .default)
    }

    @discardableResult
    public func saveExportToPhotos(options: PicsewExportOptions) async -> Bool {
        guard !isSavingResult, let stitchedImage = result?.stitchedImage else {
            return false
        }

        isSavingResult = true
        defer { isSavingResult = false }

        do {
            try await systemClient.saveStitchedImageToPhotos(stitchedImage, options)
            if case .slices(let ratio) = options.imageLayout, options.format != .pdf {
                let count = stitchedImage.sliceRanges(for: ratio).count
                exportMessage = count > 1 ? "Saved \(count) slices to Photos." : "Saved to Photos."
            } else {
                exportMessage = "Saved to Photos."
            }
            return true
        } catch {
            exportMessage = error.localizedDescription
            return false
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
