import Foundation
import Observation
import PicsewAppCore

@MainActor
@Observable
public final class PicsewAppShellModel {
    public let composition: AppComposition

    public var route: AppRoute
    public var showsOnboarding: Bool
    public var selectedVideoURL: URL?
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
    private var processingTask: Task<Void, Never>?
    private var activeRunID: UUID?

    public init(
        composition: AppComposition = .bootstrap,
        pipeline: any PicsewAppPipelineRunning = PicsewNativeAppPipeline(),
        systemClient: PicsewSystemClient = .unavailable,
        route: AppRoute = .upload,
        showsOnboarding: Bool = true
    ) {
        self.composition = composition
        self.pipeline = pipeline
        self.systemClient = systemClient
        self.route = route
        self.showsOnboarding = showsOnboarding
        self.selectedVideoURL = nil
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

    public var canStartProcessing: Bool {
        selectedVideoURL != nil && !isRunning
    }

    public func dismissOnboarding() {
        showsOnboarding = false
    }

    public func selectVideo(url: URL) {
        selectedVideoURL = url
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

    public func clearSelection() {
        activeRunID = nil
        processingTask?.cancel()
        processingTask = nil
        selectedVideoURL = nil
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
        guard let selectedVideoURL else {
            errorMessage = "Select a video before processing."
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
        let task = Task { [weak self] in
            guard let self else { return }
            do {
                let pipelineResult = try await pipeline.run(
                    videoURL: selectedVideoURL,
                    onProgress: progressBridge.callback
                )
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
