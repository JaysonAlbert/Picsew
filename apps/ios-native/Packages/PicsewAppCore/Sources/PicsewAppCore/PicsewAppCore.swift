import Foundation
import PicsewAlgorithm
import PicsewMedia

public enum PicsewAppPipelineStage: String, CaseIterable, Sendable {
    case metadataLoaded
    case lowResolutionFramesExtracted
    case scrollingWindowDetected
    case candidateKeyframesSelected
    case cleanKeyframesFiltered
    case fullResolutionGrayKeyframesExtracted
    case offsetsCalculated
    case fullResolutionColorKeyframesExtracted
    case stitchedImageReady
}

public struct PicsewAppPipelineProgress: Sendable, Equatable {
    public let stage: PicsewAppPipelineStage
    public let completedStages: Int
    public let totalStages: Int

    public init(stage: PicsewAppPipelineStage, completedStages: Int, totalStages: Int) {
        self.stage = stage
        self.completedStages = completedStages
        self.totalStages = totalStages
    }
}

public struct PicsewAppPipelineResult: Sendable, Equatable {
    public let metadata: PicsewVideoMetadata
    public let detection: PicsewScrollingWindowDetection
    public let selection: PicsewKeyframeSelection
    public let filtered: PicsewFilteredKeyframes
    public let offsetCalculation: PicsewOffsetCalculation
    public let stitchedImage: PicsewStitchedImage

    public init(
        metadata: PicsewVideoMetadata,
        detection: PicsewScrollingWindowDetection,
        selection: PicsewKeyframeSelection,
        filtered: PicsewFilteredKeyframes,
        offsetCalculation: PicsewOffsetCalculation,
        stitchedImage: PicsewStitchedImage
    ) {
        self.metadata = metadata
        self.detection = detection
        self.selection = selection
        self.filtered = filtered
        self.offsetCalculation = offsetCalculation
        self.stitchedImage = stitchedImage
    }
}

public protocol PicsewAppPipelineRunning: Sendable {
    func run(
        videoURL: URL,
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult

    func run(
        imageURLs: [URL],
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult
}

public extension PicsewAppPipelineRunning {
    func run(
        imageURLs: [URL],
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)?
    ) async throws -> PicsewAppPipelineResult {
        throw PicsewMediaError.tooFewImages
    }
}

public struct PicsewNativeAppPipeline: PicsewAppPipelineRunning, Sendable {
    public let analyzer: PicsewMediaAnalyzer
    public let scrollingWindowDetector: PicsewScrollingWindowDetector
    public let keyframeSelector: PicsewKeyframeSelector
    public let keyframeFilter: PicsewKeyframeFilter
    public let offsetCalculator: PicsewOffsetCalculator
    public let stitcher: PicsewStitcher
    public let extractionRequest: PicsewFrameExtractionRequest

    public init(
        analyzer: PicsewMediaAnalyzer = PicsewMediaAnalyzer(),
        scrollingWindowDetector: PicsewScrollingWindowDetector = PicsewScrollingWindowDetector(),
        keyframeSelector: PicsewKeyframeSelector = PicsewKeyframeSelector(),
        keyframeFilter: PicsewKeyframeFilter = PicsewKeyframeFilter(),
        offsetCalculator: PicsewOffsetCalculator = PicsewOffsetCalculator(),
        stitcher: PicsewStitcher = PicsewStitcher(),
        extractionRequest: PicsewFrameExtractionRequest = .referenceBaseline
    ) {
        self.analyzer = analyzer
        self.scrollingWindowDetector = scrollingWindowDetector
        self.keyframeSelector = keyframeSelector
        self.keyframeFilter = keyframeFilter
        self.offsetCalculator = offsetCalculator
        self.stitcher = stitcher
        self.extractionRequest = extractionRequest
    }

    public func run(
        videoURL: URL,
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)? = nil
    ) async throws -> PicsewAppPipelineResult {
        let totalStages = PicsewAppPipelineStage.allCases.count

        func emit(_ stage: PicsewAppPipelineStage) {
            guard !Task.isCancelled, let onProgress else { return }
            let completed = PicsewAppPipelineStage.allCases.firstIndex(of: stage).map { $0 + 1 } ?? 0
            onProgress(
                PicsewAppPipelineProgress(
                    stage: stage,
                    completedStages: completed,
                    totalStages: totalStages
                )
            )
        }

        try Task.checkCancellation()
        let metadata = try await analyzer.loadMetadata(from: videoURL, request: extractionRequest)
        emit(.metadataLoaded)

        try Task.checkCancellation()
        let lowResBatch = try await analyzer.extractLowResolutionGrayFrames(
            from: videoURL,
            metadata: metadata,
            request: extractionRequest
        )
        emit(.lowResolutionFramesExtracted)

        try Task.checkCancellation()
        let detection = try scrollingWindowDetector.detect(in: lowResBatch)
        emit(.scrollingWindowDetected)

        try Task.checkCancellation()
        let selection = try keyframeSelector.selectCandidates(
            in: lowResBatch,
            refinedWindow: detection.refinedWindow
        )
        emit(.candidateKeyframesSelected)

        try Task.checkCancellation()
        let retained = try keyframeFilter.filter(
            candidateIndices: selection.candidateIndices,
            in: lowResBatch,
            outsideMask: detection.outsideMask
        )
        let scale = Double(lowResBatch.frames[0].width) / Double(metadata.width)
        func scaled(_ rect: PicsewRect, by factor: Double) -> PicsewRect {
            PicsewRect(x: Int((Double(rect.x) * factor).rounded()), y: Int((Double(rect.y) * factor).rounded()),
                       width: Int((Double(rect.width) * factor).rounded()), height: Int((Double(rect.height) * factor).rounded()))
        }
        let lowWindow = scaled(detection.refinedWindow, by: scale)
        let controls = PicsewFloatingControls().detect(frames: lowResBatch.frames, window: lowWindow)
        let restored = try PicsewKeyframeContinuity().restore(
            retainedIndices: retained.cleanIndices, candidateIndices: selection.candidateIndices,
            frames: lowResBatch.frames, refinedWindow: lowWindow, excludedRegions: controls
        )
        let filtered = PicsewFilteredKeyframes(cleanIndices: restored)
        emit(.cleanKeyframesFiltered)

        try Task.checkCancellation()
        let fullResolutionKeyframes = try await analyzer.extractFullResolutionKeyframes(
            from: videoURL,
            keyframeIndices: filtered.cleanIndices,
            metadata: metadata,
            request: extractionRequest
        )
        emit(.fullResolutionGrayKeyframesExtracted)

        try Task.checkCancellation()
        let offsetCalculation = try offsetCalculator.calculate(
            in: fullResolutionKeyframes.grayBatch,
            refinedWindow: detection.refinedWindow,
            excludedRegions: controls.map { scaled($0, by: 1 / scale) },
            minimumConfidence: 0.7
        )
        emit(.offsetsCalculated)

        try Task.checkCancellation()
        let colorBatch = fullResolutionKeyframes.colorBatch
        emit(.fullResolutionColorKeyframesExtracted)

        try Task.checkCancellation()
        let stitchedImage = try stitcher.stitch(
            in: colorBatch,
            refinedWindow: detection.refinedWindow,
            offsets: offsetCalculation,
            floatingControls: controls.map { scaled($0, by: 1 / scale) }
        )
        try Task.checkCancellation()
        emit(.stitchedImageReady)

        return PicsewAppPipelineResult(
            metadata: metadata,
            detection: detection,
            selection: selection,
            filtered: filtered,
            offsetCalculation: offsetCalculation,
            stitchedImage: stitchedImage
        )
    }

    public func run(
        imageURLs: [URL],
        onProgress: (@Sendable (PicsewAppPipelineProgress) -> Void)? = nil
    ) async throws -> PicsewAppPipelineResult {
        let totalStages = PicsewAppPipelineStage.allCases.count

        func emit(_ stage: PicsewAppPipelineStage) {
            guard !Task.isCancelled, let onProgress else { return }
            let completed = PicsewAppPipelineStage.allCases.firstIndex(of: stage).map { $0 + 1 } ?? 0
            onProgress(
                PicsewAppPipelineProgress(
                    stage: stage,
                    completedStages: completed,
                    totalStages: totalStages
                )
            )
        }

        try Task.checkCancellation()
        let metadata = try analyzer.loadStaticImagesMetadata(from: imageURLs, request: extractionRequest)
        emit(.metadataLoaded)

        try Task.checkCancellation()
        let lowResBatch = try analyzer.extractLowResolutionGrayFrames(
            fromImageURLs: imageURLs,
            request: extractionRequest
        )
        emit(.lowResolutionFramesExtracted)

        try Task.checkCancellation()
        let detection = resolveStaticScrollingWindow(
            lowResBatch: lowResBatch,
            metadata: metadata,
            imageCount: imageURLs.count
        )
        emit(.scrollingWindowDetected)

        try Task.checkCancellation()
        let allIndices = Array(0..<imageURLs.count)
        let selection = PicsewKeyframeSelection(candidateIndices: allIndices)
        emit(.candidateKeyframesSelected)

        let filtered = PicsewFilteredKeyframes(cleanIndices: allIndices)
        emit(.cleanKeyframesFiltered)

        try Task.checkCancellation()
        let grayBatch = try analyzer.extractFullResolutionGrayFrames(
            fromImageURLs: imageURLs,
            request: extractionRequest
        )
        emit(.fullResolutionGrayKeyframesExtracted)

        try Task.checkCancellation()
        let offsetCalculation = try offsetCalculator.calculate(
            in: grayBatch,
            refinedWindow: detection.refinedWindow,
            excludedRegions: [],
            minimumConfidence: 0.7
        )
        emit(.offsetsCalculated)

        try Task.checkCancellation()
        let colorBatch = try analyzer.extractFullResolutionColorFrames(
            fromImageURLs: imageURLs,
            request: extractionRequest
        )
        emit(.fullResolutionColorKeyframesExtracted)

        try Task.checkCancellation()
        let stitchedImage = try stitcher.stitch(
            in: colorBatch,
            refinedWindow: detection.refinedWindow,
            offsets: offsetCalculation,
            floatingControls: []
        )
        try Task.checkCancellation()
        emit(.stitchedImageReady)

        return PicsewAppPipelineResult(
            metadata: metadata,
            detection: detection,
            selection: selection,
            filtered: filtered,
            offsetCalculation: offsetCalculation,
            stitchedImage: stitchedImage
        )
    }

    private func resolveStaticScrollingWindow(
        lowResBatch: PicsewLowResolutionFrameBatch,
        metadata: PicsewVideoMetadata,
        imageCount: Int
    ) -> PicsewScrollingWindowDetection {
        if imageCount >= 3,
           let detected = try? scrollingWindowDetector.detect(in: lowResBatch),
           detected.refinedWindow.height >= max(24, Int(Double(metadata.height) * 0.2)) {
            return detected
        }

        let topInset = Int((Double(metadata.height) * 0.12).rounded(.down))
        let bottomInset = Int((Double(metadata.height) * 0.12).rounded(.down))
        let bandHeight = max(1, metadata.height - topInset - bottomInset)
        let fallbackWindow = PicsewRect(
            x: 0,
            y: min(topInset, max(0, metadata.height - 1)),
            width: metadata.width,
            height: min(bandHeight, max(1, metadata.height - topInset))
        )
        let lowWidth = lowResBatch.frames.first?.width ?? max(1, metadata.width / 2)
        let lowHeight = lowResBatch.frames.first?.height ?? max(1, metadata.height / 2)
        let emptyMask = PicsewOutsideMask(
            width: lowWidth,
            height: lowHeight,
            pixels: Data(repeating: 0, count: lowWidth * lowHeight)
        )
        return PicsewScrollingWindowDetection(
            originalFullWidthWindow: fallbackWindow,
            refinedWindow: fallbackWindow,
            outsideMask: emptyMask
        )
    }
}
