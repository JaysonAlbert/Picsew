import Foundation
import Testing

@testable import PicsewApp
import PicsewAlgorithm
import PicsewAppCore
import PicsewMedia

@Test("route presentation keeps the expected titles and active step mapping")
func routePresentationKeepsExpectedMetadata() {
    #expect(AppRoute.upload.presentation.title == "Create a long screenshot")
    #expect(AppRoute.upload.presentation.activeStepIndex == 0)

    #expect(AppRoute.processing.presentation.title == "Stitching your recording")
    #expect(AppRoute.processing.presentation.activeStepIndex == 1)

    #expect(AppRoute.preview.presentation.title == "Your screenshot")
    #expect(AppRoute.preview.presentation.activeStepIndex == 2)

    #expect(AppRoute.feedback.presentation.title == "Feedback")
    #expect(AppRoute.feedback.presentation.activeStepIndex == nil)
    #expect(AppRoute.feedback.presentation.showsJourneyDots == false)
}

@Test("automation configuration reads the preview scenario")
func automationConfigurationReadsPreviewScenario() {
    let configuration = PicsewAutomationConfiguration(arguments: [
        PicsewAutomationConfiguration.scenarioKey: "preview",
    ])

    #expect(configuration?.scenario == .preview)
}

@Test("automation model bootstraps preview state with fixture data")
@MainActor
func automationModelBootstrapsPreviewState() async throws {
    let model = PicsewAppShellModel.automationModel(for: .preview)

    #expect(model.route == .preview)
    #expect(model.showsOnboarding == false)
    #expect(model.selectedVideoURL?.lastPathComponent == "picsew-automation-input.mov")
    #expect(model.result != nil)
    #expect(model.shareURL == nil)
    await model.prepareShareIfNeeded()
    let shareURL = try #require(model.shareURL)
    #expect(shareURL.lastPathComponent == "picsew-automation-share.png")
    let png = try Data(contentsOf: shareURL)
    #expect(Array(png.prefix(8)) == [137, 80, 78, 71, 13, 10, 26, 10])
}

@Test("automation onboarding scenario keeps the onboarding cover visible")
@MainActor
func automationOnboardingScenarioKeepsOnboardingVisible() async throws {
    let model = PicsewAppShellModel.automationModel(for: .onboarding)

    #expect(model.route == .upload)
    #expect(model.showsOnboarding == true)
    #expect(model.selectedVideoURL == nil)
}

@Test("shell model transitions from upload to preview on pipeline success")
@MainActor
func shellTransitionsToPreviewOnSuccess() async throws {
    let model = PicsewAppShellModel(
        pipeline: MockSuccessPipeline()
    )

    model.selectVideo(url: URL(fileURLWithPath: "/tmp/demo.mp4"))
    await model.startProcessing()

    #expect(model.route == .preview)
    #expect(model.result != nil)
    #expect(model.errorMessage == nil)
    #expect(model.progressHistory == PicsewAppPipelineStage.allCases)
    #expect(model.progress?.stage == .stitchedImageReady)
}

@Test("shell model returns to upload with an error on pipeline failure")
@MainActor
func shellReturnsToUploadOnFailure() async throws {
    let model = PicsewAppShellModel(
        pipeline: MockFailurePipeline()
    )

    model.selectVideo(url: URL(fileURLWithPath: "/tmp/demo.mp4"))
    await model.startProcessing()

    #expect(model.route == .upload)
    #expect(model.result == nil)
    #expect(model.failureCode == .unexpectedStitchingFailure)
    #expect(model.errorMessage == "Couldn’t create a screenshot")
    #expect(model.failureGuidance == "Try again or choose another recording.")
}

@Test("algorithm and media errors map to plain-language guidance without internal jargon")
@MainActor
func algorithmAndMediaErrorsMapToPlainLanguage() async {
    let cases: [(any Error, PicsewStitchingFailureCode)] = [
        (PicsewScrollingWindowError.noFrames, .insufficientFrames),
        (PicsewScrollingWindowError.noConsistentMotion, .noScrollingMotion),
        (PicsewScrollingWindowError.mismatchedFrameDimensions, .mediaDecodeFailed),
        (PicsewKeyframeSelectionError.noFrames, .insufficientFrames),
        (PicsewKeyframeSelectionError.invalidRefinedWindow, .noScrollingMotion),
        (PicsewKeyframeSelectionError.mismatchedFrameDimensions, .mediaDecodeFailed),
        (PicsewKeyframeFilteringError.invalidOutsideMask, .noUsableKeyframes),
        (PicsewKeyframeFilteringError.mismatchedFrameDimensions, .mediaDecodeFailed),
        (PicsewOffsetCalculationError.unreliableOverlap, .unreliableOverlap),
        (PicsewOffsetCalculationError.noFrames, .noUsableKeyframes),
        (PicsewStitchingError.noFrames, .noUsableKeyframes),
        (PicsewStitchingError.invalidOffsetCount, .unexpectedStitchingFailure),
        (PicsewMediaError.missingVideoTrack, .mediaDecodeFailed),
        (PicsewMediaError.invalidImageContext, .mediaDecodeFailed),
        (PicsewMediaError.failedToReadFrame(1.5), .mediaDecodeFailed),
        (PicsewMediaError.invalidFrameIndex(4), .mediaDecodeFailed),
    ]

    let forbiddenTerms = [
        "refined window",
        "outside mask",
        "low-resolution frames",
        "grayscale rendering context",
    ]

    for (error, expectedCode) in cases {
        let model = PicsewAppShellModel(
            pipeline: MockErrorPipeline(error: error)
        )
        model.selectVideo(url: URL(fileURLWithPath: "/tmp/demo.mp4"))
        await model.startProcessing()

        #expect(model.route == .upload)
        #expect(model.failureCode == expectedCode)
        let title = model.errorMessage ?? ""
        let guidance = model.failureGuidance ?? ""
        #expect(!title.isEmpty)
        #expect(!guidance.isEmpty)
        let combined = "\(title) \(guidance)".lowercased()
        for term in forbiddenTerms {
            #expect(!combined.contains(term))
        }

        model.clearSelection()
        #expect(model.failureCode == nil)
        #expect(model.errorMessage == nil)
        #expect(model.failureGuidance == nil)
    }
}

@Test("stitched image preview adapter builds a cg image")
func stitchedImagePreviewAdapterBuildsCGImage() {
    let image = PicsewStitchedImage(
        width: 2,
        height: 2,
        bytesPerRow: 8,
        pixels: Data([
            255, 0, 0, 255, 0, 255, 0, 255,
            0, 0, 255, 255, 255, 255, 255, 255,
        ])
    )

    let cgImage = image.makeCGImage()

    #expect(cgImage != nil)
    #expect(cgImage?.width == 2)
    #expect(cgImage?.height == 2)
}

@Test("imported file selection updates the active video through the system client")
@MainActor
func importedFileSelectionUpdatesActiveVideo() async throws {
    let importedURL = URL(fileURLWithPath: "/tmp/imported-demo.mov")
    let model = PicsewAppShellModel(
        systemClient: MockSystemClient(importedVideoURL: importedURL).makeClient()
    )

    await model.importPickedVideo(from: URL(fileURLWithPath: "/tmp/source.mov"))

    #expect(model.selectedVideoURL == importedURL)
    #expect(model.errorMessage == nil)
    #expect(model.canStartProcessing)
}

@Test("share preparation stores a share URL for the current stitched result")
@MainActor
func sharePreparationStoresShareURL() async throws {
    let expectedURL = URL(fileURLWithPath: "/tmp/picsew-share.png")
    let systemClient = MockSystemClient(shareURL: expectedURL)
    let model = PicsewAppShellModel(systemClient: systemClient.makeClient())
    model.result = MockFixtures.makeResult()

    await model.prepareShareIfNeeded()

    #expect(model.shareURL == expectedURL)
    #expect(model.exportMessage == nil)
}

@Test("save delegates to the system client and reports success")
@MainActor
func saveDelegatesToSystemClient() async throws {
    let tracker = SaveTracker()
    let model = PicsewAppShellModel(
        systemClient: MockSystemClient(saveTracker: tracker).makeClient()
    )
    model.result = MockFixtures.makeResult()

    await model.saveResultToPhotos()

    #expect(await tracker.savedValue())
    #expect(model.exportMessage == "Saved to Photos.")
}

@Test("import errors surface on the shell model")
@MainActor
func importErrorsSurfaceOnShellModel() async throws {
    let model = PicsewAppShellModel(
        systemClient: MockSystemClient(importError: NSError(
            domain: "PicsewAppTests",
            code: 99,
            userInfo: [NSLocalizedDescriptionKey: "Mock import failure."]
        )).makeClient()
    )

    await model.importPickedVideo(from: URL(fileURLWithPath: "/tmp/source.mov"))

    #expect(model.selectedVideoURL == nil)
    #expect(model.errorMessage == "Mock import failure.")
}

@Test("shell model stitches ordered static screenshots and transitions to preview")
@MainActor
func shellTransitionsToPreviewForStaticImages() async throws {
    let model = PicsewAppShellModel(
        pipeline: MockSuccessPipeline()
    )
    let first = URL(fileURLWithPath: "/tmp/shot-1.png")
    let second = URL(fileURLWithPath: "/tmp/shot-2.png")
    let third = URL(fileURLWithPath: "/tmp/shot-3.png")

    model.selectImages(urls: [first, second])
    model.appendImages(urls: [third])
    #expect(model.selectedImageURLs == [first, second, third])
    #expect(model.canStartProcessing)

    model.moveImage(from: 2, to: 0)
    #expect(model.selectedImageURLs == [third, first, second])

    model.removeImage(at: 1)
    #expect(model.selectedImageURLs == [third, second])

    await model.startProcessing()

    #expect(model.route == .preview)
    #expect(model.result != nil)
    #expect(model.errorMessage == nil)
}

@Test("shell model requires at least 2 screenshots before stitching")
@MainActor
func shellRejectsSingleStaticImage() async {
    let model = PicsewAppShellModel(
        pipeline: MockSuccessPipeline()
    )
    model.selectImages(urls: [URL(fileURLWithPath: "/tmp/only-one.png")])

    #expect(model.canStartProcessing == false)
    await model.startProcessing()

    #expect(model.route == .upload)
    #expect(model.result == nil)
    #expect(model.errorMessage == "Select at least 2 screenshots to stitch.")
}

private struct MockSuccessPipeline: PicsewAppPipelineRunning {
    func run(
        videoURL: URL,
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        for (index, stage) in PicsewAppPipelineStage.allCases.enumerated() {
            onProgress?(
                PicsewAppPipelineProgress(
                    stage: stage,
                    completedStages: index + 1,
                    totalStages: PicsewAppPipelineStage.allCases.count
                )
            )
            await Task.yield()
        }

        return MockFixtures.makeResult()
    }

    func run(
        imageURLs: [URL],
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        try await run(videoURL: imageURLs[0], onProgress: onProgress)
    }
}

private struct MockFailurePipeline: PicsewAppPipelineRunning {
    func run(
        videoURL: URL,
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        throw NSError(
            domain: "PicsewAppTests",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: "Mock pipeline failure."]
        )
    }

    func run(
        imageURLs: [URL],
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        throw NSError(
            domain: "PicsewAppTests",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: "Mock pipeline failure."]
        )
    }
}

private struct MockErrorPipeline: PicsewAppPipelineRunning {
    let error: any Error

    func run(
        videoURL: URL,
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        throw error
    }
}

private enum MockFixtures {
    static func makeResult() -> PicsewAppPipelineResult {
        PicsewAppPipelineResult(
            metadata: PicsewVideoMetadata(
                width: 100,
                height: 200,
                durationSeconds: 3,
                frameRate: 6,
                frameIntervalSeconds: 1 / 6,
                targetFrameCount: 18
            ),
            detection: PicsewScrollingWindowDetection(
                originalFullWidthWindow: PicsewRect(x: 0, y: 20, width: 100, height: 120),
                refinedWindow: PicsewRect(x: 0, y: 30, width: 100, height: 100),
                outsideMask: PicsewOutsideMask(
                    width: 50,
                    height: 100,
                    pixels: Data(repeating: 0, count: 5_000)
                )
            ),
            selection: PicsewKeyframeSelection(candidateIndices: [0, 5, 9]),
            filtered: PicsewFilteredKeyframes(cleanIndices: [0, 5, 9]),
            offsetCalculation: PicsewOffsetCalculation(
                offsets: [
                    PicsewStitchOffset(vOffset: 20, hOffset: 0),
                    PicsewStitchOffset(vOffset: 20, hOffset: 0),
                ],
                headerHeight: 30,
                footerHeight: 70,
                totalHeight: 220
            ),
            stitchedImage: PicsewStitchedImage(
                width: 100,
                height: 220,
                bytesPerRow: 400,
                pixels: Data(repeating: 255, count: 88_000)
            )
        )
    }
}

private struct MockSystemClient {
    var importedVideoURL: URL = URL(fileURLWithPath: "/tmp/mock-import.mov")
    var importError: Error?
    var shareURL: URL = URL(fileURLWithPath: "/tmp/mock-share.png")
    var shareError: Error?
    var saveTracker: SaveTracker?
    var saveError: Error?

    func makeClient() -> PicsewSystemClient {
        PicsewSystemClient(
            importVideoFile: { _ in
                if let importError {
                    throw importError
                }
                return importedVideoURL
            },
            saveStitchedImageToPhotos: { _ in
                if let saveError {
                    throw saveError
                }
                await saveTracker?.markSaved()
            },
            prepareShareFile: { _ in
                if let shareError {
                    throw shareError
                }
                return shareURL
            }
        )
    }
}

actor SaveTracker {
    private(set) var didSave = false

    func markSaved() {
        didSave = true
    }

    func savedValue() -> Bool {
        didSave
    }
}


@Test("empty upload cannot start a pipeline without a selected recording")
@MainActor
func emptyUploadDoesNotStartProcessing() async {
    let model = PicsewAppShellModel(pipeline: MockSuccessPipeline())
    await model.startProcessing()
    #expect(model.route == .upload)
    #expect(model.result == nil)
    #expect(model.isRunning == false)
    #expect(model.canStartProcessing == false)
    #expect(model.errorMessage == "Select a video or at least 2 screenshots before processing.")
}

@Test("automation export failures preserve the result and surface both failures")
@MainActor
func automationExportFailuresKeepPreview() async throws {
    let configuration = try #require(PicsewAutomationConfiguration(arguments: [
        "picsewAutomationScenario": "preview",
        "picsewAutomationExportBehavior": "failure",
    ]))
    let model = PicsewAppShellModel.automationModel(for: configuration)
    await model.prepareShareIfNeeded()
    #expect(model.shareURL == nil)
    #expect(model.exportMessage == "Automation share export failed.")
    await model.saveResultToPhotos()
    #expect(model.exportMessage == "Automation save failed.")
    #expect(model.result != nil)
    #expect(model.route == .preview)
}

@Test("missing and traversing seeded videos cannot pretend to be processed")
@MainActor
func missingSeededVideoRemainsOnUpload() throws {
    for filename in ["missing-\(UUID().uuidString).mp4", "../outside.mp4", "nested/video.mp4"] {
        let configuration = try #require(PicsewAutomationConfiguration(arguments: [
            "picsewAutomationScenario": "live-demo-upload",
            "picsewAutomationSeededVideoFilename": filename,
        ]))
        let model = PicsewAppShellModel.automationModel(for: configuration)
        #expect(model.route == .upload)
        #expect(model.selectedVideoURL == nil)
        #expect(model.canStartProcessing == false)
        #expect(model.result == nil)
        #expect(model.errorMessage == "Seeded demo video is unavailable for automation.")
    }
}

@Test("legacy empty-upload spellings both produce an empty import screen")
@MainActor
func emptyUploadAutomationCompatibility() throws {
    for scenario in ["uploadEmpty", "upload-empty"] {
        let configuration = try #require(PicsewAutomationConfiguration(arguments: [
            "picsewAutomationScenario": scenario,
        ]))
        let model = PicsewAppShellModel.automationModel(for: configuration)
        #expect(model.route == .upload)
        #expect(model.selectedVideoURL == nil)
        #expect(model.canStartProcessing == false)
    }
}

@Test("native exporter encodes valid JPEG data across quality levels")
func nativeExporterEncodesJPEGWithQuality() throws {
    let image = makeGradientStitchedImage(width: 120, height: 320)
    let lowData = try image.jpegData(quality: 60)
    let highData = try image.jpegData(quality: 95)

    // JPEG SOI (FF D8) and EOI (FF D9)
    #expect(Array(lowData.prefix(2)) == [0xFF, 0xD8])
    #expect(Array(lowData.suffix(2)) == [0xFF, 0xD9])
    #expect(Array(highData.prefix(2)) == [0xFF, 0xD8])
    #expect(Array(highData.suffix(2)) == [0xFF, 0xD9])
    #expect(highData.count >= lowData.count)
    #expect(image.estimatedJPGByteCount(quality: 95) > image.estimatedJPGByteCount(quality: 60))
}

@Test("native exporter generates valid PDF header and pages for single-page and paginated A4")
func nativeExporterGeneratesPDFDocument() throws {
    let image = makeGradientStitchedImage(width: 120, height: 600)

    let singlePDF = try image.pdfData(layout: .singlePage)
    let singleHeader = String(decoding: singlePDF.prefix(5), as: UTF8.self)
    #expect(singleHeader == "%PDF-")
    #expect(image.pdfPageLayouts(for: .singlePage).count == 1)

    let a4Layouts = image.pdfPageLayouts(for: .paginatedA4)
    #expect(a4Layouts.count > 1)
    #expect(a4Layouts.reduce(0) { $0 + $1.sourceHeight } == 600)

    let paginatedPDF = try image.pdfData(layout: .paginatedA4)
    let paginatedHeader = String(decoding: paginatedPDF.prefix(5), as: UTF8.self)
    #expect(paginatedHeader == "%PDF-")
    #expect(paginatedPDF.count > 100)
}

@Test("native exporter calculates contiguous slice boundaries and exports sliced artifacts")
func nativeExporterCalculatesAndExportsSlices() throws {
    let image = makeGradientStitchedImage(width: 120, height: 600)

    // 120x600 at 4:5 -> sliceHeight = 150 -> 4 slices
    let ranges = image.sliceRanges(for: .fourByFive)
    #expect(ranges.count == 4)
    #expect(ranges.first?.y == 0)
    #expect(ranges.reduce(0) { $0 + $1.height } == 600)

    let options = PicsewExportOptions(
        format: .jpg,
        jpgQuality: 85,
        imageLayout: .slices(.fourByFive)
    )
    let artifacts = try image.exportArtifacts(options: options, filePrefix: "picsew-test")
    #expect(artifacts.count == 4)
    #expect(artifacts[0].fileName == "picsew-test-01.jpg")
    #expect(artifacts[3].fileName == "picsew-test-04.jpg")
    for artifact in artifacts {
        #expect(Array(artifact.data.prefix(2)) == [0xFF, 0xD8])
    }
}

@Test("shell model prepares multi-file share URLs and saves sliced exports")
@MainActor
func shellModelSupportsCustomExportOptions() async throws {
    let model = PicsewAppShellModel.automationModel(for: .preview)
    let sliceOptions = PicsewExportOptions(
        format: .jpg,
        jpgQuality: 80,
        imageLayout: .slices(.fourByFive)
    )

    await model.prepareCustomShare(options: sliceOptions)
    #expect(model.customShareURLs.count > 1)
    #expect(model.customShareURLs.allSatisfy { $0.pathExtension == "jpg" })

    let saved = await model.saveExportToPhotos(options: sliceOptions)
    #expect(saved == true)
    #expect(model.exportMessage?.contains("slices to Photos") == true)
}

private func makeGradientStitchedImage(width: Int, height: Int) -> PicsewStitchedImage {
    var pixels = Data(count: width * height * 4)
    pixels.withUnsafeMutableBytes { rawBuffer in
        guard let base = rawBuffer.bindMemory(to: UInt8.self).baseAddress else { return }
        for y in 0..<height {
            for x in 0..<width {
                let offset = (y * width + x) * 4
                base[offset] = UInt8((x * 255) / max(1, width - 1))
                base[offset + 1] = UInt8((y * 255) / max(1, height - 1))
                base[offset + 2] = UInt8(((x + y) * 127) / max(1, width + height))
                base[offset + 3] = 255
            }
        }
    }
    return PicsewStitchedImage(
        width: width,
        height: height,
        bytesPerRow: width * 4,
        pixels: pixels
    )
}

@Test("cancelling processing stops the active task, suppresses stale callbacks, and returns to upload without errors")
@MainActor
func cancelProcessingReturnsToUploadAndSuppressesStaleCallbacks() async throws {
    let pipeline = CancellableMockPipeline()
    let model = PicsewAppShellModel(pipeline: pipeline)
    let videoURL = URL(fileURLWithPath: "/tmp/demo.mp4")

    model.selectVideo(url: videoURL)
    let runTask = Task {
        await model.startProcessing()
    }

    await pipeline.waitUntilStarted()
    #expect(model.route == .processing)
    #expect(model.isRunning == true)

    // Feedback navigation must stay locked while processing runs
    model.showFeedback()
    #expect(model.route == .processing)

    model.cancelProcessing()
    await runTask.value

    // Allow any stale callback dispatched right after cancellation to settle on MainActor
    await Task.yield()

    #expect(await pipeline.didObserveCancellation() == true)
    #expect(model.route == .upload)
    #expect(model.isRunning == false)
    #expect(model.isCancelling == false)
    #expect(model.selectedVideoURL == videoURL)
    #expect(model.canStartProcessing == true)
    #expect(model.result == nil)
    #expect(model.errorMessage == nil)
    #expect(model.statusMessage == "Stitching cancelled. Your recording is still selected.")
    #expect(model.progress == nil)
    #expect(model.progressHistory.isEmpty)
}

private actor CancellableMockPipeline: PicsewAppPipelineRunning {
    private var started = false
    private var cancelled = false
    private var startWaiters: [CheckedContinuation<Void, Never>] = []

    func waitUntilStarted() async {
        if started { return }
        await withCheckedContinuation { continuation in
            startWaiters.append(continuation)
        }
    }

    func didObserveCancellation() -> Bool {
        cancelled
    }

    private func markStarted() {
        started = true
        let waiters = startWaiters
        startWaiters = []
        waiters.forEach { $0.resume() }
    }

    private func markCancelled() {
        cancelled = true
    }

    nonisolated func run(
        videoURL: URL,
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        onProgress?(
            PicsewAppPipelineProgress(
                stage: .metadataLoaded,
                completedStages: 1,
                totalStages: PicsewAppPipelineStage.allCases.count
            )
        )
        await markStarted()

        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 10_000_000)
        }

        await markCancelled()
        // Emit a stale progress callback after cancellation to verify suppression
        onProgress?(
            PicsewAppPipelineProgress(
                stage: .stitchedImageReady,
                completedStages: PicsewAppPipelineStage.allCases.count,
                totalStages: PicsewAppPipelineStage.allCases.count
            )
        )
        throw CancellationError()
    }
}

@Test("feedback GitHub link builder prefills title and body query items from typed text")
func feedbackGitHubLinkBuilderPrefillsTypedText() throws {
    let message = "Stitching clipped the bottom footer on iPhone 16 Pro.\nSteps: record Safari scrolling."
    let draft = FeedbackGitHubIssueBuilder.build(from: message)

    #expect(draft.wasTruncated == false)
    #expect(draft.url.host == "github.com")
    #expect(draft.url.path == "/JaysonAlbert/Picsew/issues/new")
    #expect(draft.url.absoluteString.count <= FeedbackGitHubIssueBuilder.maxURLLength)

    let components = try #require(URLComponents(url: draft.url, resolvingAgainstBaseURL: false))
    let queryItems = components.queryItems ?? []
    let title = queryItems.first(where: { $0.name == "title" })?.value
    let body = queryItems.first(where: { $0.name == "body" })?.value

    #expect(title == "[iOS Feedback] Stitching clipped the bottom footer on iPhone 16 Pro.")
    #expect(body?.contains("Steps: record Safari scrolling.") == true)
}

@Test("feedback GitHub link builder truncates very long text under safe URL length limits")
func feedbackGitHubLinkBuilderTruncatesLongText() throws {
    let longMessage = String(repeating: "Scrolling seam mismatch on long chat thread. ", count: 300)
    let draft = FeedbackGitHubIssueBuilder.build(from: longMessage)

    #expect(draft.wasTruncated == true)
    #expect(draft.url.absoluteString.count < 6_000)
    #expect(draft.fullText.contains("Scrolling seam mismatch"))
    let components = try #require(URLComponents(url: draft.url, resolvingAgainstBaseURL: false))
    let body = components.queryItems?.first(where: { $0.name == "body" })?.value
    #expect(body?.contains("Copy feedback") == true)
}
