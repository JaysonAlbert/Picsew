import CoreGraphics
import Foundation
import ImageIO
import PicsewMedia
import Testing
import UniformTypeIdentifiers

@testable import PicsewAppCore

@Test("native app pipeline reports progress stages in order")
func pipelineProgressStagesAdvanceInOrder() async throws {
    let pipeline = PicsewNativeAppPipeline()
    let url = try sampleVideoURL()
    let recorder = StageRecorder()

    _ = try await pipeline.run(videoURL: url) { progress in
        recorder.append(progress.stage)
    }

    let stages = recorder.stages()
    #expect(stages == PicsewAppPipelineStage.allCases)
}

@Test("native app pipeline returns a stitched image for the sample video")
func pipelineReturnsStitchedSampleVideoResult() async throws {
    let pipeline = PicsewNativeAppPipeline()
    let url = try sampleVideoURL()

    let result = try await pipeline.run(videoURL: url, onProgress: nil)

    #expect(result.metadata.width == 756)
    #expect(result.metadata.height == 1022)
    #expect(result.selection.candidateIndices.first == 0)
    #expect(result.filtered.cleanIndices.first == result.selection.candidateIndices.first)
    #expect(Set(result.filtered.cleanIndices).isSubset(of: Set(result.selection.candidateIndices)))
    #expect(result.offsetCalculation.totalHeight == result.stitchedImage.height)
    #expect(result.stitchedImage.width == result.metadata.width)
    #expect(result.stitchedImage.bytesPerRow == result.metadata.width * 4)
    #expect(result.stitchedImage.pixels.count == result.stitchedImage.bytesPerRow * result.stitchedImage.height)
}

@Test("native app pipeline stops cooperatively when its task is cancelled")
func pipelineRespectsTaskCancellation() async throws {
    let pipeline = PicsewNativeAppPipeline()
    let url = try sampleVideoURL()
    let recorder = StageRecorder()

    let task = Task {
        try await pipeline.run(videoURL: url) { progress in
            recorder.append(progress.stage)
        }
    }
    task.cancel()

    do {
        _ = try await task.value
        Issue.record("Expected pipeline.run to throw CancellationError when task is cancelled.")
    } catch is CancellationError {
        #expect(recorder.stages().count < PicsewAppPipelineStage.allCases.count)
    }
}

@Test("native app pipeline decodes each full-resolution keyframe only once")
func pipelineDecodesEachFullResolutionKeyframeOnlyOnce() async throws {
    let recorder = DecodedKeyframeRecorder()
    let pipeline = PicsewNativeAppPipeline(
        analyzer: PicsewMediaAnalyzer { frameIndex in
            recorder.append(frameIndex)
        }
    )
    let url = try sampleVideoURL()

    let result = try await pipeline.run(videoURL: url, onProgress: nil)

    #expect(!result.filtered.cleanIndices.isEmpty)
    #expect(recorder.indices() == result.filtered.cleanIndices)
}

@Test("native app pipeline stitches overlapping static screenshots")
func pipelineStitchesOverlappingStaticScreenshots() async throws {
    let pipeline = PicsewNativeAppPipeline()
    let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(
        "picsew-static-tests-\(UUID().uuidString)",
        isDirectory: true
    )
    try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: tempDir) }

    let urls = try makeSyntheticScreenshotSequence(
        in: tempDir,
        width: 180,
        height: 320,
        scrollOffsets: [0, 80, 160]
    )

    let result = try await pipeline.run(imageURLs: urls, onProgress: nil)

    #expect(result.metadata.width == 180)
    #expect(result.metadata.height == 320)
    #expect(result.stitchedImage.width == 180)
    #expect(result.stitchedImage.height == 480)
    #expect(result.stitchedImage.pixels.count == result.stitchedImage.bytesPerRow * result.stitchedImage.height)
}

@Test("native app pipeline rejects fewer than 2 static screenshots")
func pipelineRejectsSingleStaticScreenshot() async throws {
    let pipeline = PicsewNativeAppPipeline()
    let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent(
        "picsew-static-single-\(UUID().uuidString)",
        isDirectory: true
    )
    try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: tempDir) }

    let urls = try makeSyntheticScreenshotSequence(
        in: tempDir,
        width: 180,
        height: 320,
        scrollOffsets: [0]
    )

    await #expect(throws: Error.self) {
        _ = try await pipeline.run(imageURLs: urls, onProgress: nil)
    }
}

private func makeSyntheticScreenshotSequence(
    in directory: URL,
    width: Int,
    height: Int,
    scrollOffsets: [Int]
) throws -> [URL] {
    let headerHeight = 36
    let footerHeight = 36
    let bandHeight = height - headerHeight - footerHeight
    let maxOffset = scrollOffsets.max() ?? 0
    let contentHeight = bandHeight + maxOffset + 40

    var content = [UInt8](repeating: 255, count: width * contentHeight * 4)
    for y in 0..<contentHeight {
        let band = y / 14
        let isRule = (y % 14) < 2
        let isStripe = (y % 29) < 6
        for x in 0..<width {
            let idx = (y * width + x) * 4
            let hash = ((x * 37 + y * 97 + band * 53) ^ (x * y)) & 255
            let block = (x + band * 19) % 44 < 20
            content[idx] = UInt8(min(255, isRule ? 30 : (isStripe && block ? 40 + ((band * 41) % 180) : 180 + (hash % 70))))
            content[idx + 1] = UInt8(min(255, isRule ? 60 : (block ? 50 + ((y * 3 + x) % 170) : 190 + (hash % 60))))
            content[idx + 2] = UInt8(min(255, isRule ? 110 : ((band * 73 + x * 5) % 210) + (isStripe ? 25 : 0)))
            content[idx + 3] = 255
        }
    }

    var urls = [URL]()
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    for (index, offset) in scrollOffsets.enumerated() {
        var frame = [UInt8](repeating: 255, count: width * height * 4)
        for y in 0..<headerHeight {
            for x in 0..<width {
                let idx = (y * width + x) * 4
                frame[idx] = 18
                frame[idx + 1] = 96
                frame[idx + 2] = 92
                frame[idx + 3] = 255
            }
        }
        for y in 0..<bandHeight {
            let srcStart = (offset + y) * width * 4
            let dstStart = (headerHeight + y) * width * 4
            frame.replaceSubrange(dstStart..<(dstStart + width * 4), with: content[srcStart..<(srcStart + width * 4)])
        }
        for y in (height - footerHeight)..<height {
            for x in 0..<width {
                let idx = (y * width + x) * 4
                frame[idx] = 24
                frame[idx + 1] = 28
                frame[idx + 2] = 36
                frame[idx + 3] = 255
            }
        }

        let url = directory.appendingPathComponent("shot-\(index + 1).png")
        let data = Data(frame)
        guard let provider = CGDataProvider(data: data as CFData),
              let cgImage = CGImage(
                  width: width,
                  height: height,
                  bitsPerComponent: 8,
                  bitsPerPixel: 32,
                  bytesPerRow: width * 4,
                  space: colorSpace,
                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                  provider: provider,
                  decode: nil,
                  shouldInterpolate: false,
                  intent: .defaultIntent
              ),
              let destination = CGImageDestinationCreateWithURL(
                  url as CFURL,
                  UTType.png.identifier as CFString,
                  1,
                  nil
              ) else {
            throw NSError(domain: "PicsewAppCoreTests", code: 2)
        }
        CGImageDestinationAddImage(destination, cgImage, nil)
        guard CGImageDestinationFinalize(destination) else {
            throw NSError(domain: "PicsewAppCoreTests", code: 3)
        }
        urls.append(url)
    }

    return urls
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
        domain: "PicsewAppCoreTests",
        code: 1,
        userInfo: [NSLocalizedDescriptionKey: "Could not locate test-video.mp4 from test bundle path."]
    )
}

private final class StageRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var recordedStages = [PicsewAppPipelineStage]()

    func append(_ stage: PicsewAppPipelineStage) {
        lock.lock()
        recordedStages.append(stage)
        lock.unlock()
    }

    func stages() -> [PicsewAppPipelineStage] {
        lock.lock()
        defer { lock.unlock() }
        return recordedStages
    }
}

private final class DecodedKeyframeRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var recordedIndices = [Int]()

    func append(_ index: Int) {
        lock.lock()
        recordedIndices.append(index)
        lock.unlock()
    }

    func indices() -> [Int] {
        lock.lock()
        defer { lock.unlock() }
        return recordedIndices
    }
}
