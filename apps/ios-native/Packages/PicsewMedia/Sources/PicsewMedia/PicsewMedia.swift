import AVFoundation
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation
import ImageIO

public enum PicsewMediaImportSource: String, Sendable, CaseIterable {
    case photos
    case files
}

public struct PicsewVideoAssetDescriptor: Sendable, Equatable {
    public let identifier: String
    public let source: PicsewMediaImportSource
    public let fileExtension: String?

    public init(
        identifier: String,
        source: PicsewMediaImportSource,
        fileExtension: String? = nil
    ) {
        self.identifier = identifier
        self.source = source
        self.fileExtension = fileExtension
    }
}

public struct PicsewVideoMetadata: Sendable, Equatable {
    public let width: Int
    public let height: Int
    public let durationSeconds: Double
    public let frameRate: Double
    public let frameIntervalSeconds: Double
    public let targetFrameCount: Int

    public init(
        width: Int,
        height: Int,
        durationSeconds: Double,
        frameRate: Double,
        frameIntervalSeconds: Double,
        targetFrameCount: Int
    ) {
        self.width = width
        self.height = height
        self.durationSeconds = durationSeconds
        self.frameRate = frameRate
        self.frameIntervalSeconds = frameIntervalSeconds
        self.targetFrameCount = targetFrameCount
    }
}

public struct PicsewFrameExtractionRequest: Sendable, Equatable {
    public let frameRate: Double
    public let maxExtractFrames: Int
    public let resizeScale: Double
    public let frameLimit: Int?

    public init(
        frameRate: Double = 6,
        maxExtractFrames: Int = 480,
        resizeScale: Double = 0.5,
        frameLimit: Int? = nil
    ) {
        self.frameRate = frameRate
        self.maxExtractFrames = maxExtractFrames
        self.resizeScale = resizeScale
        self.frameLimit = frameLimit
    }

    public static let referenceBaseline = PicsewFrameExtractionRequest()
}

public struct PicsewLowResolutionGrayFrame: Sendable, Equatable {
    public let index: Int
    public let timestampSeconds: Double
    public let width: Int
    public let height: Int
    public let pixels: Data

    public init(
        index: Int,
        timestampSeconds: Double,
        width: Int,
        height: Int,
        pixels: Data
    ) {
        self.index = index
        self.timestampSeconds = timestampSeconds
        self.width = width
        self.height = height
        self.pixels = pixels
    }
}

public struct PicsewLowResolutionFrameBatch: Sendable, Equatable {
    public let metadata: PicsewVideoMetadata
    public let frames: [PicsewLowResolutionGrayFrame]

    public init(metadata: PicsewVideoMetadata, frames: [PicsewLowResolutionGrayFrame]) {
        self.metadata = metadata
        self.frames = frames
    }
}

public struct PicsewFullResolutionGrayFrame: Sendable, Equatable {
    public let index: Int
    public let timestampSeconds: Double
    public let width: Int
    public let height: Int
    public let pixels: Data

    public init(
        index: Int,
        timestampSeconds: Double,
        width: Int,
        height: Int,
        pixels: Data
    ) {
        self.index = index
        self.timestampSeconds = timestampSeconds
        self.width = width
        self.height = height
        self.pixels = pixels
    }
}

public struct PicsewFullResolutionKeyframeBatch: Sendable, Equatable {
    public let metadata: PicsewVideoMetadata
    public let keyframeIndices: [Int]
    public let frames: [PicsewFullResolutionGrayFrame]

    public init(
        metadata: PicsewVideoMetadata,
        keyframeIndices: [Int],
        frames: [PicsewFullResolutionGrayFrame]
    ) {
        self.metadata = metadata
        self.keyframeIndices = keyframeIndices
        self.frames = frames
    }
}

public struct PicsewFullResolutionColorFrame: Sendable, Equatable {
    public let index: Int
    public let timestampSeconds: Double
    public let width: Int
    public let height: Int
    public let bytesPerRow: Int
    public let pixels: Data

    public init(
        index: Int,
        timestampSeconds: Double,
        width: Int,
        height: Int,
        bytesPerRow: Int,
        pixels: Data
    ) {
        self.index = index
        self.timestampSeconds = timestampSeconds
        self.width = width
        self.height = height
        self.bytesPerRow = bytesPerRow
        self.pixels = pixels
    }
}

public struct PicsewFullResolutionColorKeyframeBatch: Sendable, Equatable {
    public let metadata: PicsewVideoMetadata
    public let keyframeIndices: [Int]
    public let frames: [PicsewFullResolutionColorFrame]

    public init(
        metadata: PicsewVideoMetadata,
        keyframeIndices: [Int],
        frames: [PicsewFullResolutionColorFrame]
    ) {
        self.metadata = metadata
        self.keyframeIndices = keyframeIndices
        self.frames = frames
    }
}

public struct PicsewFullResolutionCombinedKeyframeBatch: Sendable, Equatable {
    public let metadata: PicsewVideoMetadata
    public let keyframeIndices: [Int]
    public let grayFrames: [PicsewFullResolutionGrayFrame]
    public let colorFrames: [PicsewFullResolutionColorFrame]

    public var grayBatch: PicsewFullResolutionKeyframeBatch {
        PicsewFullResolutionKeyframeBatch(
            metadata: metadata,
            keyframeIndices: keyframeIndices,
            frames: grayFrames
        )
    }

    public var colorBatch: PicsewFullResolutionColorKeyframeBatch {
        PicsewFullResolutionColorKeyframeBatch(
            metadata: metadata,
            keyframeIndices: keyframeIndices,
            frames: colorFrames
        )
    }

    public init(
        metadata: PicsewVideoMetadata,
        keyframeIndices: [Int],
        grayFrames: [PicsewFullResolutionGrayFrame],
        colorFrames: [PicsewFullResolutionColorFrame]
    ) {
        self.metadata = metadata
        self.keyframeIndices = keyframeIndices
        self.grayFrames = grayFrames
        self.colorFrames = colorFrames
    }
}

public enum PicsewMediaError: Error, LocalizedError {
    case missingVideoTrack
    case invalidImageContext
    case failedToReadFrame(Double)
    case invalidFrameIndex(Int)
    case tooFewImages
    case tooManyImages(Int)
    case unsupportedImage(URL)
    case mismatchedImageDimensions

    public var errorDescription: String? {
        switch self {
        case .missingVideoTrack:
            return "No video track was found in the asset."
        case .invalidImageContext:
            return "Unable to create a grayscale rendering context."
        case let .failedToReadFrame(timestamp):
            return "Unable to read a frame at \(timestamp) seconds."
        case let .invalidFrameIndex(index):
            return "The requested frame index \(index) is invalid."
        case .tooFewImages:
            return "Select at least 2 screenshots to stitch."
        case let .tooManyImages(limit):
            return "Up to \(limit) screenshots can be stitched at once."
        case let .unsupportedImage(url):
            return "Unable to open screenshot \"\(url.lastPathComponent)\"."
        case .mismatchedImageDimensions:
            return "Screenshots must have matching dimensions. Remove or replace mismatched images."
        }
    }
}

public struct PicsewMediaAnalyzer: Sendable {
    public static let maxStaticImageCount = 100

    private static let decodeQueue = DispatchQueue(
        label: "com.picsew.media.decode",
        qos: .userInitiated
    )

    private let onFullResolutionKeyframeDecode: (@Sendable (Int) -> Void)?

    public init() {
        self.onFullResolutionKeyframeDecode = nil
    }

    public init(onFullResolutionKeyframeDecode: (@Sendable (Int) -> Void)?) {
        self.onFullResolutionKeyframeDecode = onFullResolutionKeyframeDecode
    }

    public func loadMetadata(
        from url: URL,
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) async throws -> PicsewVideoMetadata {
        try Task.checkCancellation()
        let asset = AVURLAsset(url: url)
        let duration = try await asset.load(.duration)
        try Task.checkCancellation()
        let videoTrack = try await loadVideoTrack(from: asset)
        let naturalSize = try await videoTrack.load(.naturalSize)
        let preferredTransform = try await videoTrack.load(.preferredTransform)
        let orientedSize = naturalSize.applying(preferredTransform)
        let width = max(1, Int(abs(orientedSize.width).rounded()))
        let height = max(1, Int(abs(orientedSize.height).rounded()))
        let durationSeconds = CMTimeGetSeconds(duration)
        let frameIntervalSeconds = 1 / request.frameRate
        let targetFrameCount = min(
            Int(floor(durationSeconds * request.frameRate)),
            request.maxExtractFrames
        )

        return PicsewVideoMetadata(
            width: width,
            height: height,
            durationSeconds: durationSeconds,
            frameRate: request.frameRate,
            frameIntervalSeconds: frameIntervalSeconds,
            targetFrameCount: targetFrameCount
        )
    }

    public func extractLowResolutionGrayFrames(
        from url: URL,
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) async throws -> PicsewLowResolutionFrameBatch {
        let metadata = try await loadMetadata(from: url, request: request)
        return try await extractLowResolutionGrayFrames(
            from: url,
            metadata: metadata,
            request: request
        )
    }

    public func extractLowResolutionGrayFrames(
        from url: URL,
        metadata: PicsewVideoMetadata,
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) async throws -> PicsewLowResolutionFrameBatch {
        try Task.checkCancellation()

        let extractionCount = request.frameLimit.map {
            min($0, metadata.targetFrameCount)
        } ?? metadata.targetFrameCount

        guard extractionCount > 0 else {
            return PicsewLowResolutionFrameBatch(metadata: metadata, frames: [])
        }

        let asset = AVURLAsset(url: url)
        let videoTrack = try await loadVideoTrack(from: asset)
        let preferredTransform = try await videoTrack.load(.preferredTransform)
        let input = SendableVideoReaderInput(
            asset: asset,
            videoTrack: videoTrack,
            preferredTransform: preferredTransform
        )

        let frames = try await Self.runOnDecodeQueue { isCancelled in
            let assetReader = try AVAssetReader(asset: input.asset)
            let outputSettings: [String: Any] = [
                kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA)
            ]
            let trackOutput = AVAssetReaderTrackOutput(
                track: input.videoTrack,
                outputSettings: outputSettings
            )
            trackOutput.alwaysCopiesSampleData = false

            guard assetReader.canAdd(trackOutput) else {
                throw PicsewMediaError.failedToReadFrame(0)
            }
            assetReader.add(trackOutput)

            guard assetReader.startReading() else {
                throw assetReader.error ?? PicsewMediaError.failedToReadFrame(0)
            }
            defer {
                if assetReader.status == .reading {
                    assetReader.cancelReading()
                }
            }

            let timestampEpsilon = 0.0005
            var extractedFrames = [PicsewLowResolutionGrayFrame]()
            extractedFrames.reserveCapacity(extractionCount)

            var nextTargetIndex = 0
            var previousSampleBuffer: CMSampleBuffer?
            var previousRaster: (width: Int, height: Int, pixels: Data)?

            func emitPrevious(for index: Int) throws {
                let timestampSeconds = Double(index) * metadata.frameIntervalSeconds
                let raster: (width: Int, height: Int, pixels: Data)
                if let cached = previousRaster {
                    raster = cached
                } else {
                    guard
                        let sampleBuffer = previousSampleBuffer,
                        let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer)
                    else {
                        throw PicsewMediaError.failedToReadFrame(timestampSeconds)
                    }
                    let computed = try Self.makeGrayRaster(
                        from: pixelBuffer,
                        preferredTransform: input.preferredTransform,
                        timestampSeconds: timestampSeconds,
                        resizeScale: request.resizeScale
                    )
                    previousRaster = computed
                    raster = computed
                }

                extractedFrames.append(
                    PicsewLowResolutionGrayFrame(
                        index: index,
                        timestampSeconds: timestampSeconds,
                        width: raster.width,
                        height: raster.height,
                        pixels: raster.pixels
                    )
                )
            }

            while nextTargetIndex < extractionCount {
                if isCancelled() {
                    assetReader.cancelReading()
                    throw CancellationError()
                }

                guard let sampleBuffer = trackOutput.copyNextSampleBuffer() else {
                    break
                }

                guard CMSampleBufferGetImageBuffer(sampleBuffer) != nil else {
                    continue
                }

                let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
                guard pts.isValid, pts.isNumeric else {
                    continue
                }
                let ptsSeconds = CMTimeGetSeconds(pts)

                if previousSampleBuffer == nil {
                    previousSampleBuffer = sampleBuffer
                    previousRaster = nil
                    continue
                }

                while nextTargetIndex < extractionCount {
                    if isCancelled() {
                        assetReader.cancelReading()
                        throw CancellationError()
                    }
                    let targetTimestamp = Double(nextTargetIndex) * metadata.frameIntervalSeconds
                    if ptsSeconds > targetTimestamp + timestampEpsilon {
                        try emitPrevious(for: nextTargetIndex)
                        nextTargetIndex += 1
                    } else {
                        break
                    }
                }

                previousSampleBuffer = sampleBuffer
                previousRaster = nil
            }

            if isCancelled() {
                assetReader.cancelReading()
                throw CancellationError()
            }

            if assetReader.status == .failed {
                let failedTimestamp = Double(nextTargetIndex) * metadata.frameIntervalSeconds
                throw assetReader.error ?? PicsewMediaError.failedToReadFrame(failedTimestamp)
            }

            while nextTargetIndex < extractionCount {
                if isCancelled() {
                    throw CancellationError()
                }
                try emitPrevious(for: nextTargetIndex)
                nextTargetIndex += 1
            }

            return extractedFrames
        }

        return PicsewLowResolutionFrameBatch(metadata: metadata, frames: frames)
    }

    public func extractFullResolutionKeyframes(
        from url: URL,
        keyframeIndices: [Int],
        metadata: PicsewVideoMetadata? = nil,
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) async throws -> PicsewFullResolutionCombinedKeyframeBatch {
        try Task.checkCancellation()

        for frameIndex in keyframeIndices where frameIndex < 0 {
            throw PicsewMediaError.invalidFrameIndex(frameIndex)
        }

        let resolvedMetadata: PicsewVideoMetadata
        if let metadata {
            resolvedMetadata = metadata
        } else {
            resolvedMetadata = try await loadMetadata(from: url, request: request)
        }

        guard !keyframeIndices.isEmpty else {
            return PicsewFullResolutionCombinedKeyframeBatch(
                metadata: resolvedMetadata,
                keyframeIndices: keyframeIndices,
                grayFrames: [],
                colorFrames: []
            )
        }

        let onDecode = onFullResolutionKeyframeDecode
        return try await Self.runOnDecodeQueue { isCancelled in
            let asset = AVURLAsset(url: url)
            let imageGenerator = AVAssetImageGenerator(asset: asset)
            imageGenerator.appliesPreferredTrackTransform = true
            imageGenerator.requestedTimeToleranceBefore = .zero
            imageGenerator.requestedTimeToleranceAfter = .zero

            var grayResults = [PicsewFullResolutionGrayFrame]()
            var colorResults = [PicsewFullResolutionColorFrame]()
            grayResults.reserveCapacity(keyframeIndices.count)
            colorResults.reserveCapacity(keyframeIndices.count)

            var cachedByIndex = [Int: (PicsewFullResolutionGrayFrame, PicsewFullResolutionColorFrame)]()

            for frameIndex in keyframeIndices {
                if isCancelled() {
                    imageGenerator.cancelAllCGImageGeneration()
                    throw CancellationError()
                }

                if let cached = cachedByIndex[frameIndex] {
                    grayResults.append(cached.0)
                    colorResults.append(cached.1)
                    continue
                }

                let timestampSeconds = Double(frameIndex) * resolvedMetadata.frameIntervalSeconds
                let time = CMTime(seconds: timestampSeconds, preferredTimescale: 600)
                let cgImage = try imageGenerator.copyCGImage(at: time, actualTime: nil)
                onDecode?(frameIndex)

                let colorFrame = try Self.makeFullResolutionColorFrame(
                    from: cgImage,
                    index: frameIndex,
                    timestampSeconds: timestampSeconds
                )
                let grayFrame = try Self.makeFullResolutionGrayFrame(
                    from: cgImage,
                    index: frameIndex,
                    timestampSeconds: timestampSeconds
                )

                cachedByIndex[frameIndex] = (grayFrame, colorFrame)
                grayResults.append(grayFrame)
                colorResults.append(colorFrame)
            }

            return PicsewFullResolutionCombinedKeyframeBatch(
                metadata: resolvedMetadata,
                keyframeIndices: keyframeIndices,
                grayFrames: grayResults,
                colorFrames: colorResults
            )
        }
    }

    public func extractFullResolutionGrayKeyframes(
        from url: URL,
        keyframeIndices: [Int],
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) async throws -> PicsewFullResolutionKeyframeBatch {
        try Task.checkCancellation()

        for frameIndex in keyframeIndices where frameIndex < 0 {
            throw PicsewMediaError.invalidFrameIndex(frameIndex)
        }

        let metadata = try await loadMetadata(from: url, request: request)
        guard !keyframeIndices.isEmpty else {
            return PicsewFullResolutionKeyframeBatch(
                metadata: metadata,
                keyframeIndices: keyframeIndices,
                frames: []
            )
        }

        let onDecode = onFullResolutionKeyframeDecode
        let frames = try await Self.runOnDecodeQueue { isCancelled in
            let asset = AVURLAsset(url: url)
            let imageGenerator = AVAssetImageGenerator(asset: asset)
            imageGenerator.appliesPreferredTrackTransform = true
            imageGenerator.requestedTimeToleranceBefore = .zero
            imageGenerator.requestedTimeToleranceAfter = .zero

            var extracted = [PicsewFullResolutionGrayFrame]()
            extracted.reserveCapacity(keyframeIndices.count)

            for frameIndex in keyframeIndices {
                if isCancelled() {
                    imageGenerator.cancelAllCGImageGeneration()
                    throw CancellationError()
                }

                let timestampSeconds = Double(frameIndex) * metadata.frameIntervalSeconds
                let time = CMTime(seconds: timestampSeconds, preferredTimescale: 600)
                let cgImage = try imageGenerator.copyCGImage(at: time, actualTime: nil)
                onDecode?(frameIndex)
                extracted.append(
                    try Self.makeFullResolutionGrayFrame(
                        from: cgImage,
                        index: frameIndex,
                        timestampSeconds: timestampSeconds
                    )
                )
            }

            return extracted
        }

        return PicsewFullResolutionKeyframeBatch(
            metadata: metadata,
            keyframeIndices: keyframeIndices,
            frames: frames
        )
    }

    public func extractFullResolutionColorKeyframes(
        from url: URL,
        keyframeIndices: [Int],
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) async throws -> PicsewFullResolutionColorKeyframeBatch {
        try Task.checkCancellation()

        for frameIndex in keyframeIndices where frameIndex < 0 {
            throw PicsewMediaError.invalidFrameIndex(frameIndex)
        }

        let metadata = try await loadMetadata(from: url, request: request)
        guard !keyframeIndices.isEmpty else {
            return PicsewFullResolutionColorKeyframeBatch(
                metadata: metadata,
                keyframeIndices: keyframeIndices,
                frames: []
            )
        }

        let onDecode = onFullResolutionKeyframeDecode
        let frames = try await Self.runOnDecodeQueue { isCancelled in
            let asset = AVURLAsset(url: url)
            let imageGenerator = AVAssetImageGenerator(asset: asset)
            imageGenerator.appliesPreferredTrackTransform = true
            imageGenerator.requestedTimeToleranceBefore = .zero
            imageGenerator.requestedTimeToleranceAfter = .zero

            var extracted = [PicsewFullResolutionColorFrame]()
            extracted.reserveCapacity(keyframeIndices.count)

            for frameIndex in keyframeIndices {
                if isCancelled() {
                    imageGenerator.cancelAllCGImageGeneration()
                    throw CancellationError()
                }

                let timestampSeconds = Double(frameIndex) * metadata.frameIntervalSeconds
                let time = CMTime(seconds: timestampSeconds, preferredTimescale: 600)
                let cgImage = try imageGenerator.copyCGImage(at: time, actualTime: nil)
                onDecode?(frameIndex)
                extracted.append(
                    try Self.makeFullResolutionColorFrame(
                        from: cgImage,
                        index: frameIndex,
                        timestampSeconds: timestampSeconds
                    )
                )
            }

            return extracted
        }

        return PicsewFullResolutionColorKeyframeBatch(
            metadata: metadata,
            keyframeIndices: keyframeIndices,
            frames: frames
        )
    }

    private func loadVideoTrack(from asset: AVAsset) async throws -> AVAssetTrack {
        let tracks = try await asset.loadTracks(withMediaType: .video)
        guard let videoTrack = tracks.first else {
            throw PicsewMediaError.missingVideoTrack
        }
        return videoTrack
    }

    private static func runOnDecodeQueue<T: Sendable>(
        _ work: @escaping @Sendable (_ isCancelled: @Sendable () -> Bool) throws -> T
    ) async throws -> T {
        try Task.checkCancellation()
        let cancellationFlag = CancellationFlag()

        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                decodeQueue.async {
                    if cancellationFlag.isCancelled {
                        continuation.resume(throwing: CancellationError())
                        return
                    }
                    do {
                        let result = try work { cancellationFlag.isCancelled }
                        if cancellationFlag.isCancelled {
                            continuation.resume(throwing: CancellationError())
                        } else {
                            continuation.resume(returning: result)
                        }
                    } catch {
                        continuation.resume(throwing: error)
                    }
                }
            }
        } onCancel: {
            cancellationFlag.cancel()
        }
    }

    private static func makeLowResolutionGrayFrame(
        from image: CGImage,
        index: Int,
        timestampSeconds: Double,
        resizeScale: Double
    ) throws -> PicsewLowResolutionGrayFrame {
        let raster = try makeGrayRaster(
            from: image,
            timestampSeconds: timestampSeconds,
            resizeScale: resizeScale
        )
        return PicsewLowResolutionGrayFrame(
            index: index,
            timestampSeconds: timestampSeconds,
            width: raster.width,
            height: raster.height,
            pixels: raster.pixels
        )
    }

    private static func makeFullResolutionGrayFrame(
        from image: CGImage,
        index: Int,
        timestampSeconds: Double
    ) throws -> PicsewFullResolutionGrayFrame {
        let raster = try makeGrayRaster(
            from: image,
            timestampSeconds: timestampSeconds,
            resizeScale: 1
        )
        return PicsewFullResolutionGrayFrame(
            index: index,
            timestampSeconds: timestampSeconds,
            width: raster.width,
            height: raster.height,
            pixels: raster.pixels
        )
    }

    private static func makeFullResolutionColorFrame(
        from image: CGImage,
        index: Int,
        timestampSeconds: Double
    ) throws -> PicsewFullResolutionColorFrame {
        let raster = try makeColorRaster(
            from: image,
            timestampSeconds: timestampSeconds
        )
        return PicsewFullResolutionColorFrame(
            index: index,
            timestampSeconds: timestampSeconds,
            width: raster.width,
            height: raster.height,
            bytesPerRow: raster.bytesPerRow,
            pixels: raster.pixels
        )
    }

    private static func makeGrayRaster(
        from pixelBuffer: CVPixelBuffer,
        preferredTransform: CGAffineTransform,
        timestampSeconds: Double,
        resizeScale: Double
    ) throws -> (width: Int, height: Int, pixels: Data) {
        CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }

        guard let baseAddress = CVPixelBufferGetBaseAddress(pixelBuffer) else {
            throw PicsewMediaError.failedToReadFrame(timestampSeconds)
        }

        let bufferWidth = CVPixelBufferGetWidth(pixelBuffer)
        let bufferHeight = CVPixelBufferGetHeight(pixelBuffer)
        let sourceBytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
        let sourceWidth = CGFloat(bufferWidth)
        let sourceHeight = CGFloat(bufferHeight)

        let transformedRect = CGRect(x: 0, y: 0, width: sourceWidth, height: sourceHeight)
            .applying(preferredTransform)
        let orientedWidth = max(1, Int(abs(transformedRect.width).rounded()))
        let orientedHeight = max(1, Int(abs(transformedRect.height).rounded()))
        let targetWidth = max(1, Int((Double(orientedWidth) * resizeScale).rounded()))
        let targetHeight = max(1, Int((Double(orientedHeight) * resizeScale).rounded()))
        let bytesPerRow = targetWidth
        let grayColorSpace = CGColorSpaceCreateDeviceGray()

        guard let context = CGContext(
            data: nil,
            width: targetWidth,
            height: targetHeight,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: grayColorSpace,
            bitmapInfo: CGImageAlphaInfo.none.rawValue
        ) else {
            throw PicsewMediaError.invalidImageContext
        }

        context.interpolationQuality = .medium

        let fSrc = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: sourceHeight)
        let tNorm = preferredTransform.concatenating(
            CGAffineTransform(translationX: -transformedRect.minX, y: -transformedRect.minY)
        )
        let orientedSpanWidth = max(1.0, abs(transformedRect.width))
        let orientedSpanHeight = max(1.0, abs(transformedRect.height))
        let fDst = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: orientedSpanHeight)
        let scale = CGAffineTransform(
            scaleX: CGFloat(targetWidth) / orientedSpanWidth,
            y: CGFloat(targetHeight) / orientedSpanHeight
        )
        let drawTransform = fSrc
            .concatenating(tNorm)
            .concatenating(fDst)
            .concatenating(scale)

        do {
            let rgbColorSpace = CGColorSpaceCreateDeviceRGB()
            let bitmapInfo = CGBitmapInfo(
                rawValue: CGBitmapInfo.byteOrder32Little.rawValue
                    | CGImageAlphaInfo.noneSkipFirst.rawValue
            )
            guard
                let dataProvider = CGDataProvider(
                    dataInfo: nil,
                    data: baseAddress,
                    size: sourceBytesPerRow * bufferHeight,
                    releaseData: { _, _, _ in }
                ),
                let cgImage = CGImage(
                    width: bufferWidth,
                    height: bufferHeight,
                    bitsPerComponent: 8,
                    bitsPerPixel: 32,
                    bytesPerRow: sourceBytesPerRow,
                    space: rgbColorSpace,
                    bitmapInfo: bitmapInfo,
                    provider: dataProvider,
                    decode: nil,
                    shouldInterpolate: true,
                    intent: .defaultIntent
                )
            else {
                throw PicsewMediaError.failedToReadFrame(timestampSeconds)
            }

            context.concatenate(drawTransform)
            // Bitmap memory already stores CGImage rows from the visual top.
            // drawTransform maps preferredTransform from top-left QuickTime coordinates
            // into bottom-left CGContext coordinates without inverting the raster.
            context.draw(cgImage, in: CGRect(x: 0, y: 0, width: sourceWidth, height: sourceHeight))
        }

        guard let rawData = context.data else {
            throw PicsewMediaError.failedToReadFrame(timestampSeconds)
        }

        let pixels = Data(bytes: rawData, count: bytesPerRow * targetHeight)
        return (targetWidth, targetHeight, pixels)
    }

    private static func makeGrayRaster(
        from image: CGImage,
        timestampSeconds: Double,
        resizeScale: Double
    ) throws -> (width: Int, height: Int, pixels: Data) {
        let width = max(1, Int((Double(image.width) * resizeScale).rounded()))
        let height = max(1, Int((Double(image.height) * resizeScale).rounded()))
        let bytesPerRow = width
        let colorSpace = CGColorSpaceCreateDeviceGray()

        guard let context = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.none.rawValue
        ) else {
            throw PicsewMediaError.invalidImageContext
        }

        context.interpolationQuality = .medium
        // Bitmap memory already stores CGImage rows from the visual top.
        // Reflecting this context would invert the raster consumed by stitching.
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))

        guard let rawData = context.data else {
            throw PicsewMediaError.failedToReadFrame(timestampSeconds)
        }

        let pixels = Data(bytes: rawData, count: bytesPerRow * height)
        return (width, height, pixels)
    }

    private static func makeColorRaster(
        from image: CGImage,
        timestampSeconds: Double
    ) throws -> (width: Int, height: Int, bytesPerRow: Int, pixels: Data) {
        let width = image.width
        let height = image.height
        let bytesPerRow = width * 4
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let bitmapInfo = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue

        guard let context = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: bitmapInfo
        ) else {
            throw PicsewMediaError.invalidImageContext
        }

        context.interpolationQuality = .medium
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))

        guard let rawData = context.data else {
            throw PicsewMediaError.failedToReadFrame(timestampSeconds)
        }

        let pixels = Data(bytes: rawData, count: bytesPerRow * height)
        return (width, height, bytesPerRow, pixels)
    }

    public func loadImageDimensions(from url: URL) throws -> (width: Int, height: Int) {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let pixelWidth = properties[kCGImagePropertyPixelWidth] as? Int,
              let pixelHeight = properties[kCGImagePropertyPixelHeight] as? Int,
              pixelWidth > 0,
              pixelHeight > 0 else {
            throw PicsewMediaError.unsupportedImage(url)
        }

        let orientationRaw = (properties[kCGImagePropertyOrientation] as? UInt32) ?? 1
        let swapsAxes = orientationRaw >= 5 && orientationRaw <= 8
        return swapsAxes ? (pixelHeight, pixelWidth) : (pixelWidth, pixelHeight)
    }

    public func loadStaticImagesMetadata(
        from urls: [URL],
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) throws -> PicsewVideoMetadata {
        guard urls.count >= 2 else {
            throw PicsewMediaError.tooFewImages
        }
        guard urls.count <= Self.maxStaticImageCount else {
            throw PicsewMediaError.tooManyImages(Self.maxStaticImageCount)
        }

        let firstSize = try loadImageDimensions(from: urls[0])
        for url in urls.dropFirst() {
            let size = try loadImageDimensions(from: url)
            guard size.width == firstSize.width && size.height == firstSize.height else {
                throw PicsewMediaError.mismatchedImageDimensions
            }
        }

        return PicsewVideoMetadata(
            width: firstSize.width,
            height: firstSize.height,
            durationSeconds: 0,
            frameRate: request.frameRate,
            frameIntervalSeconds: 1 / request.frameRate,
            targetFrameCount: urls.count
        )
    }

    public func extractLowResolutionGrayFrames(
        fromImageURLs urls: [URL],
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) throws -> PicsewLowResolutionFrameBatch {
        let metadata = try loadStaticImagesMetadata(from: urls, request: request)
        let frames = try urls.enumerated().map { index, url in
            let image = try loadOrientedCGImage(from: url)
            return try Self.makeLowResolutionGrayFrame(
                from: image,
                index: index,
                timestampSeconds: Double(index),
                resizeScale: request.resizeScale
            )
        }
        return PicsewLowResolutionFrameBatch(metadata: metadata, frames: frames)
    }

    public func extractFullResolutionGrayFrames(
        fromImageURLs urls: [URL],
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) throws -> PicsewFullResolutionKeyframeBatch {
        let metadata = try loadStaticImagesMetadata(from: urls, request: request)
        let indices = Array(0..<urls.count)
        let frames = try urls.enumerated().map { index, url in
            let image = try loadOrientedCGImage(from: url)
            return try Self.makeFullResolutionGrayFrame(
                from: image,
                index: index,
                timestampSeconds: Double(index)
            )
        }
        return PicsewFullResolutionKeyframeBatch(
            metadata: metadata,
            keyframeIndices: indices,
            frames: frames
        )
    }

    public func extractFullResolutionColorFrames(
        fromImageURLs urls: [URL],
        request: PicsewFrameExtractionRequest = .referenceBaseline
    ) throws -> PicsewFullResolutionColorKeyframeBatch {
        let metadata = try loadStaticImagesMetadata(from: urls, request: request)
        let indices = Array(0..<urls.count)
        let frames = try urls.enumerated().map { index, url in
            let image = try loadOrientedCGImage(from: url)
            return try Self.makeFullResolutionColorFrame(
                from: image,
                index: index,
                timestampSeconds: Double(index)
            )
        }
        return PicsewFullResolutionColorKeyframeBatch(
            metadata: metadata,
            keyframeIndices: indices,
            frames: frames
        )
    }

    private func loadOrientedCGImage(from url: URL) throws -> CGImage {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            throw PicsewMediaError.unsupportedImage(url)
        }

        let dimensions = try loadImageDimensions(from: url)
        let maxPixelSize = max(dimensions.width, dimensions.height)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
            kCGImageSourceShouldCacheImmediately: false,
        ]
        if let orientedImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) {
            return orientedImage
        }
        if let fallbackImage = CGImageSourceCreateImageAtIndex(source, 0, nil) {
            return fallbackImage
        }
        throw PicsewMediaError.unsupportedImage(url)
    }
}

private final class CancellationFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var cancelled = false

    var isCancelled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return cancelled
    }

    func cancel() {
        lock.lock()
        cancelled = true
        lock.unlock()
    }
}

private struct SendableVideoReaderInput: @unchecked Sendable {
    let asset: AVURLAsset
    let videoTrack: AVAssetTrack
    let preferredTransform: CGAffineTransform
}
