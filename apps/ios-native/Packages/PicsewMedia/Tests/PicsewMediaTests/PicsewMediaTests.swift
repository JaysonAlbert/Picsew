import AVFoundation
import CoreGraphics
import Foundation
import Testing

@testable import PicsewMedia

@Test("frame extraction request keeps the TypeScript baseline defaults")
func frameExtractionRequestDefaults() {
    let asset = PicsewVideoAssetDescriptor(
        identifier: "demo4",
        source: .photos,
        fileExtension: "mp4"
    )
    let request = PicsewFrameExtractionRequest.referenceBaseline

    #expect(asset.source == .photos)
    #expect(asset.fileExtension == "mp4")
    #expect(request.frameRate == 6)
    #expect(request.maxExtractFrames == 480)
    #expect(request.resizeScale == 0.5)
    #expect(request.frameLimit == nil)
}

@Test("metadata loader matches the sample video display size and cadence")
func metadataLoaderMatchesSampleVideo() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try sampleVideoURL()

    let metadata = try await analyzer.loadMetadata(from: url)

    #expect(metadata.width == 756)
    #expect(metadata.height == 1022)
    #expect(abs(metadata.durationSeconds - 8.923333) < 0.02)
    #expect(metadata.frameRate == 6)
    #expect(abs(metadata.frameIntervalSeconds - (1 / 6.0)) < 0.0001)
    #expect(metadata.targetFrameCount == 53)
}

@Test("low-resolution extraction produces grayscale half-scale frames")
func lowResolutionExtractionProducesGrayFrames() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try sampleVideoURL()
    let request = PicsewFrameExtractionRequest(
        frameRate: 6,
        maxExtractFrames: 480,
        resizeScale: 0.5,
        frameLimit: 3
    )

    let batch = try await analyzer.extractLowResolutionGrayFrames(from: url, request: request)

    #expect(batch.metadata.width == 756)
    #expect(batch.metadata.height == 1022)
    #expect(batch.frames.count == 3)
    #expect(batch.frames.allSatisfy { $0.width == 378 })
    #expect(batch.frames.allSatisfy { $0.height == 511 })
    #expect(batch.frames.allSatisfy { $0.pixels.count == 378 * 511 })
    #expect(batch.frames[0].timestampSeconds == 0)
    #expect(abs(batch.frames[1].timestampSeconds - (1 / 6.0)) < 0.0001)
}

@Test("full-resolution keyframe extraction preserves original video dimensions")
func fullResolutionKeyframeExtractionPreservesVideoDimensions() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try sampleVideoURL()

    let batch = try await analyzer.extractFullResolutionGrayKeyframes(
        from: url,
        keyframeIndices: [0, 3, 6]
    )

    #expect(batch.metadata.width == 756)
    #expect(batch.metadata.height == 1022)
    #expect(batch.keyframeIndices == [0, 3, 6])
    #expect(batch.frames.count == 3)
    #expect(batch.frames.allSatisfy { $0.width == 756 })
    #expect(batch.frames.allSatisfy { $0.height == 1022 })
    #expect(batch.frames.allSatisfy { $0.pixels.count == 756 * 1022 })
    #expect(batch.frames.map(\.index) == [0, 3, 6])
}

@Test("full-resolution color keyframe extraction preserves rgba row layout")
func fullResolutionColorKeyframeExtractionPreservesRGBA() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try sampleVideoURL()

    let batch = try await analyzer.extractFullResolutionColorKeyframes(
        from: url,
        keyframeIndices: [0, 4]
    )

    #expect(batch.metadata.width == 756)
    #expect(batch.metadata.height == 1022)
    #expect(batch.keyframeIndices == [0, 4])
    #expect(batch.frames.count == 2)
    #expect(batch.frames.allSatisfy { $0.width == 756 })
    #expect(batch.frames.allSatisfy { $0.height == 1022 })
    #expect(batch.frames.allSatisfy { $0.bytesPerRow == 756 * 4 })
    #expect(batch.frames.allSatisfy { $0.pixels.count == 756 * 1022 * 4 })
}

@Test("decoded color rows keep the video's red top and blue bottom")
func decodedColorKeepsVisualTopRow() async throws {
    let batch = try await PicsewMediaAnalyzer().extractFullResolutionColorKeyframes(
        from: orientationVideoURL(), keyframeIndices: [0]
    )
    let frame = try #require(batch.frames.first)
    let pixels = [UInt8](frame.pixels)
    let bottom = (frame.height - 1) * frame.bytesPerRow

    #expect(pixels[0] > 200)
    #expect(pixels[2] < 30)
    #expect(pixels[bottom] < 30)
    #expect(pixels[bottom + 2] > 200)
}

@Test("full and half-scale grayscale rows preserve top-to-bottom luminance")
func decodedGrayKeepsVisualTopRow() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try orientationVideoURL()
    let full = try await analyzer.extractFullResolutionGrayKeyframes(
        from: url, keyframeIndices: [0]
    )
    let half = try await analyzer.extractLowResolutionGrayFrames(
        from: url,
        request: PicsewFrameExtractionRequest(
            frameRate: 6, maxExtractFrames: 480, resizeScale: 0.5, frameLimit: 1
        )
    )

    let fullFrame = try #require(full.frames.first)
    let halfFrame = try #require(half.frames.first)
    for (data, width, height) in [
        (fullFrame.pixels, fullFrame.width, fullFrame.height),
        (halfFrame.pixels, halfFrame.width, halfFrame.height),
    ] {
        let pixels = [UInt8](data)
        #expect(Int(pixels[0]) > Int(pixels[(height - 1) * width]) + 20)
    }
}

@Test("combined full-resolution extraction decodes each keyframe once and matches separate passes")
func combinedFullResolutionExtractionDecodesEachKeyframeOnce() async throws {
    let recorder = DecodedIndexRecorder()
    let analyzer = PicsewMediaAnalyzer { frameIndex in
        recorder.append(frameIndex)
    }
    let url = try sampleVideoURL()
    let indices = [0, 3, 6]

    let combined = try await analyzer.extractFullResolutionKeyframes(
        from: url,
        keyframeIndices: indices
    )

    #expect(recorder.indices() == indices)
    #expect(combined.keyframeIndices == indices)
    #expect(combined.grayFrames.count == indices.count)
    #expect(combined.colorFrames.count == indices.count)

    let referenceAnalyzer = PicsewMediaAnalyzer()
    let separateGray = try await referenceAnalyzer.extractFullResolutionGrayKeyframes(
        from: url,
        keyframeIndices: indices
    )
    let separateColor = try await referenceAnalyzer.extractFullResolutionColorKeyframes(
        from: url,
        keyframeIndices: indices
    )

    #expect(combined.grayBatch == separateGray)
    #expect(combined.colorBatch == separateColor)
}

@Test("rotated video sequential and combined extraction preserve upright orientation")
func rotatedVideoExtractionPreservesUprightOrientation() async throws {
    let tempURL = FileManager.default.temporaryDirectory
        .appendingPathComponent("picsew-rotated-\(UUID().uuidString).mp4")
    defer { try? FileManager.default.removeItem(at: tempURL) }

    try await writeRotatedRedTopBlueBottomVideo(to: tempURL)

    let analyzer = PicsewMediaAnalyzer()
    let metadata = try await analyzer.loadMetadata(from: tempURL)
    #expect(metadata.width == 32)
    #expect(metadata.height == 64)

    let lowRes = try await analyzer.extractLowResolutionGrayFrames(
        from: tempURL,
        metadata: metadata,
        request: PicsewFrameExtractionRequest(
            frameRate: 6,
            maxExtractFrames: 480,
            resizeScale: 0.5,
            frameLimit: 1
        )
    )
    let lowFrame = try #require(lowRes.frames.first)
    #expect(lowFrame.width == 16)
    #expect(lowFrame.height == 32)
    let lowPixels = [UInt8](lowFrame.pixels)
    #expect(Int(lowPixels[0]) > Int(lowPixels[(lowFrame.height - 1) * lowFrame.width]) + 20)

    let combined = try await analyzer.extractFullResolutionKeyframes(
        from: tempURL,
        keyframeIndices: [0],
        metadata: metadata
    )
    let colorFrame = try #require(combined.colorFrames.first)
    let grayFrame = try #require(combined.grayFrames.first)
    #expect(colorFrame.width == 32)
    #expect(colorFrame.height == 64)
    #expect(grayFrame.width == 32)
    #expect(grayFrame.height == 64)

    let colorPixels = [UInt8](colorFrame.pixels)
    let bottom = (colorFrame.height - 1) * colorFrame.bytesPerRow
    #expect(colorPixels[0] > 200)
    #expect(colorPixels[2] < 30)
    #expect(colorPixels[bottom] < 30)
    #expect(colorPixels[bottom + 2] > 200)

    let grayPixels = [UInt8](grayFrame.pixels)
    #expect(Int(grayPixels[0]) > Int(grayPixels[(grayFrame.height - 1) * grayFrame.width]) + 20)
}

@Test("cancelled task halts low-resolution extraction with CancellationError")
func cancelledLowResolutionExtractionThrowsCancellationError() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try sampleVideoURL()

    let task = Task {
        try await analyzer.extractLowResolutionGrayFrames(from: url)
    }
    task.cancel()

    do {
        _ = try await task.value
        Issue.record("Expected CancellationError when extracting on a cancelled task.")
    } catch is CancellationError {
        // Expected cancellation path.
    }
}

@Test("benchmark records baseline seek vs optimized sequential low-resolution extraction")
func benchmarkLowResolutionSequentialVsBaselineSeekExtraction() async throws {
    let analyzer = PicsewMediaAnalyzer()
    let url = try sampleVideoURL()
    let request = PicsewFrameExtractionRequest.referenceBaseline
    let metadata = try await analyzer.loadMetadata(from: url, request: request)

    let baselineStart = Date()
    let asset = AVURLAsset(url: url)
    let imageGenerator = AVAssetImageGenerator(asset: asset)
    imageGenerator.appliesPreferredTrackTransform = true
    imageGenerator.requestedTimeToleranceBefore = .zero
    imageGenerator.requestedTimeToleranceAfter = .zero

    var baselineCount = 0
    for index in 0..<metadata.targetFrameCount {
        let timestampSeconds = Double(index) * metadata.frameIntervalSeconds
        let time = CMTime(seconds: timestampSeconds, preferredTimescale: 600)
        let cgImage = try imageGenerator.copyCGImage(at: time, actualTime: nil)
        let width = max(1, Int((Double(cgImage.width) * request.resizeScale).rounded()))
        let height = max(1, Int((Double(cgImage.height) * request.resizeScale).rounded()))
        if let context = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width,
            space: CGColorSpaceCreateDeviceGray(),
            bitmapInfo: CGImageAlphaInfo.none.rawValue
        ) {
            context.interpolationQuality = .medium
            context.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
            baselineCount += 1
        }
    }
    let baselineMs = Date().timeIntervalSince(baselineStart) * 1000

    let optimizedStart = Date()
    let optimizedBatch = try await analyzer.extractLowResolutionGrayFrames(
        from: url,
        metadata: metadata,
        request: request
    )
    let optimizedMs = Date().timeIntervalSince(optimizedStart) * 1000

    print(
        "Low-resolution extraction benchmark (test-video.mp4, \(metadata.targetFrameCount) frames): "
            + "baseline=\(String(format: "%.1f", baselineMs))ms "
            + "optimized=\(String(format: "%.1f", optimizedMs))ms"
    )

    #expect(baselineCount == metadata.targetFrameCount)
    #expect(optimizedBatch.frames.count == metadata.targetFrameCount)
    #expect(optimizedBatch.frames.allSatisfy { $0.width == 378 && $0.height == 511 })
    #expect(optimizedBatch.frames.allSatisfy { $0.pixels.count == 378 * 511 })
}

private func writeRotatedRedTopBlueBottomVideo(to url: URL) async throws {
    let rawWidth = 64
    let rawHeight = 32

    let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    let videoSettings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: rawWidth,
        AVVideoHeightKey: rawHeight,
    ]
    let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
    videoInput.expectsMediaDataInRealTime = false
    // 90 degrees clockwise maps raw left (x < rawWidth/2) to upright top (y' < rawWidth/2).
    videoInput.transform = CGAffineTransform(rotationAngle: .pi / 2)

    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
        assetWriterInput: videoInput,
        sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA),
            kCVPixelBufferWidthKey as String: rawWidth,
            kCVPixelBufferHeightKey as String: rawHeight,
        ]
    )

    #expect(writer.canAdd(videoInput))
    writer.add(videoInput)
    #expect(writer.startWriting())
    writer.startSession(atSourceTime: .zero)

    var pixelBufferOut: CVPixelBuffer?
    let status = CVPixelBufferCreate(
        kCFAllocatorDefault,
        rawWidth,
        rawHeight,
        kCVPixelFormatType_32BGRA,
        [
            kCVPixelBufferCGImageCompatibilityKey as String: true,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
        ] as CFDictionary,
        &pixelBufferOut
    )
    #expect(status == kCVReturnSuccess)
    let pixelBuffer = try #require(pixelBufferOut)

    CVPixelBufferLockBaseAddress(pixelBuffer, [])
    if let baseAddress = CVPixelBufferGetBaseAddress(pixelBuffer) {
        let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
        let buffer = baseAddress.assumingMemoryBound(to: UInt8.self)
        for y in 0..<rawHeight {
            for x in 0..<rawWidth {
                let offset = y * bytesPerRow + x * 4
                if x < rawWidth / 2 {
                    // Red in BGRA
                    buffer[offset] = 0
                    buffer[offset + 1] = 0
                    buffer[offset + 2] = 255
                    buffer[offset + 3] = 255
                } else {
                    // Blue in BGRA
                    buffer[offset] = 255
                    buffer[offset + 1] = 0
                    buffer[offset + 2] = 0
                    buffer[offset + 3] = 255
                }
            }
        }
    }
    CVPixelBufferUnlockBaseAddress(pixelBuffer, [])

    for frameIndex in 0..<4 {
        while !videoInput.isReadyForMoreMediaData {
            try await Task.sleep(nanoseconds: 5_000_000)
        }
        let pts = CMTime(value: CMTimeValue(frameIndex), timescale: 6)
        #expect(adaptor.append(pixelBuffer, withPresentationTime: pts))
    }

    videoInput.markAsFinished()
    await writer.finishWriting()
    #expect(writer.status == .completed)
}

private final class DecodedIndexRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var recorded = [Int]()

    func append(_ index: Int) {
        lock.lock()
        recorded.append(index)
        lock.unlock()
    }

    func indices() -> [Int] {
        lock.lock()
        defer { lock.unlock() }
        return recorded
    }
}

private func orientationVideoURL(filePath: String = #filePath) throws -> URL {
    var candidate = URL(fileURLWithPath: filePath)
    for _ in 0..<10 {
        let videoURL = candidate.appendingPathComponent(
            "fixtures/media-orientation/red-top-blue-bottom.mp4"
        )
        if FileManager.default.fileExists(atPath: videoURL.path) {
            return videoURL
        }
        candidate.deleteLastPathComponent()
    }
    throw NSError(domain: "PicsewMediaTests", code: 2, userInfo: [
        NSLocalizedDescriptionKey: "Could not locate public orientation fixture."
    ])
}

private func sampleVideoURL(filePath: String = #filePath) throws -> URL {
    var candidate = URL(fileURLWithPath: filePath)

    for _ in 0..<10 {
        let videoURL = candidate.appendingPathComponent("test-video.mp4")
        if FileManager.default.fileExists(atPath: videoURL.path) {
            return videoURL
        }
        candidate.deleteLastPathComponent()
    }

    throw NSError(
        domain: "PicsewMediaTests",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "Could not locate test-video.mp4 from test bundle path."]
    )
}
