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
    public var exportMessage: String?
    public var shareURL: URL?
    public var isRunning: Bool
    public var isPreparingShare: Bool
    public var isSavingResult: Bool

    private let pipeline: any PicsewAppPipelineRunning
    private let systemClient: PicsewSystemClient
    private var processingTask: Task<Void, Never>?
    private var processingToken: UUID?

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
        self.exportMessage = nil
        self.shareURL = nil
        self.isRunning = false
        self.isPreparingShare = false
        self.isSavingResult = false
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
        exportMessage = nil
        shareURL = nil
        result = nil
        route = .upload
    }

    public func clearSelection() {
        processingToken = nil
        processingTask?.cancel()
        processingTask = nil
        selectedVideoURL = nil
        progress = nil
        progressHistory = []
        result = nil
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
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
            failureCode = nil
            failureGuidance = nil
            errorMessage = error.localizedDescription
        }
    }

    public func showFeedback() {
        route = .feedback
    }

    public func returnToUpload() {
        route = .upload
    }

    public func cancelProcessing() {
        guard isRunning || processingTask != nil else { return }
        processingToken = nil
        processingTask?.cancel()
        processingTask = nil
        isRunning = false
        progress = nil
        progressHistory = []
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
        route = .upload
    }

    public func startProcessing() async {
        guard !isRunning else { return }
        guard let selectedVideoURL else {
            errorMessage = "Select a video before processing."
            return
        }

        let runToken = UUID()
        processingToken = runToken
        route = .processing
        isRunning = true
        failureCode = nil
        errorMessage = nil
        failureGuidance = nil
        exportMessage = nil
        shareURL = nil
        result = nil
        progress = nil
        progressHistory = []

        let progressBridge = ProgressBridge { [weak self] progress in
            guard let self, self.processingToken == runToken, self.isRunning else { return }
            self.progress = progress
            self.progressHistory.append(progress.stage)
        }

        let task = Task { [weak self] in
            guard let self else { return }
            do {
                let pipelineResult = try await self.pipeline.run(
                    videoURL: selectedVideoURL,
                    onProgress: progressBridge.callback
                )
                try Task.checkCancellation()
                guard self.processingToken == runToken else { return }
                self.result = pipelineResult
                self.route = .preview
            } catch is CancellationError {
                guard self.processingToken == runToken else { return }
                self.progress = nil
                self.progressHistory = []
                self.failureCode = nil
                self.errorMessage = nil
                self.failureGuidance = nil
                self.route = .upload
            } catch {
                guard self.processingToken == runToken else { return }
                if Task.isCancelled {
                    self.progress = nil
                    self.progressHistory = []
                    self.failureCode = nil
                    self.errorMessage = nil
                    self.failureGuidance = nil
                } else {
                    let presentation = PicsewStitchingFailureMapper.presentation(for: error)
                    self.failureCode = presentation.code
                    self.errorMessage = presentation.title
                    self.failureGuidance = presentation.guidance
                }
                self.route = .upload
            }

            if self.processingToken == runToken {
                self.isRunning = false
                self.processingTask = nil
                self.processingToken = nil
            }
        }

        processingTask = task
        await task.value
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
