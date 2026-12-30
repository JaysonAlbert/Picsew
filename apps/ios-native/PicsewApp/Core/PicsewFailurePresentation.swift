import Foundation
import PicsewAlgorithm
import PicsewMedia

public enum PicsewStitchingFailureCode: String, CaseIterable, Sendable, Equatable {
    case insufficientFrames = "insufficient_frames"
    case noScrollingMotion = "no_scrolling_motion"
    case noUsableKeyframes = "no_usable_keyframes"
    case unreliableOverlap = "unreliable_overlap"
    case mediaDecodeFailed = "media_decode_failed"
    case unexpectedStitchingFailure = "unexpected_stitching_failure"
}

public struct PicsewFailurePresentation: Sendable, Equatable {
    public let code: PicsewStitchingFailureCode
    public let title: String
    public let guidance: String

    public init(code: PicsewStitchingFailureCode, title: String, guidance: String) {
        self.code = code
        self.title = title
        self.guidance = guidance
    }
}

public enum PicsewStitchingFailureMapper {
    public static func failureCode(for error: any Error) -> PicsewStitchingFailureCode {
        switch error {
        case let error as PicsewScrollingWindowError:
            switch error {
            case .noFrames:
                return .insufficientFrames
            case .noConsistentMotion:
                return .noScrollingMotion
            case .mismatchedFrameDimensions:
                return .mediaDecodeFailed
            }
        case let error as PicsewKeyframeSelectionError:
            switch error {
            case .noFrames:
                return .insufficientFrames
            case .invalidRefinedWindow:
                return .noScrollingMotion
            case .mismatchedFrameDimensions:
                return .mediaDecodeFailed
            }
        case let error as PicsewKeyframeFilteringError:
            switch error {
            case .invalidOutsideMask:
                return .noUsableKeyframes
            case .mismatchedFrameDimensions:
                return .mediaDecodeFailed
            }
        case let error as PicsewOffsetCalculationError:
            switch error {
            case .unreliableOverlap:
                return .unreliableOverlap
            case .noFrames:
                return .noUsableKeyframes
            case .invalidRefinedWindow, .mismatchedFrameDimensions:
                return .unexpectedStitchingFailure
            }
        case let error as PicsewStitchingError:
            switch error {
            case .noFrames:
                return .noUsableKeyframes
            case .invalidRefinedWindow, .invalidOffsetCount, .mismatchedFrameDimensions:
                return .unexpectedStitchingFailure
            }
        case let error as PicsewMediaError:
            switch error {
            case .missingVideoTrack, .invalidImageContext, .failedToReadFrame, .invalidFrameIndex, .unsupportedImage:
                return .mediaDecodeFailed
            case .tooFewImages:
                return .insufficientFrames
            case .tooManyImages, .mismatchedImageDimensions:
                return .unexpectedStitchingFailure
            }
        default:
            return .unexpectedStitchingFailure
        }
    }

    public static func presentation(for code: PicsewStitchingFailureCode) -> PicsewFailurePresentation {
        switch code {
        case .insufficientFrames:
            return PicsewFailurePresentation(
                code: code,
                title: "Recording is too short",
                guidance: "Record a slightly longer scroll so there are enough frames to stitch, then try again."
            )
        case .noScrollingMotion:
            return PicsewFailurePresentation(
                code: code,
                title: "No scrolling motion detected",
                guidance: "Record a steady vertical scroll with visible overlap, then try again."
            )
        case .noUsableKeyframes:
            return PicsewFailurePresentation(
                code: code,
                title: "Couldn’t find clear frames to stitch",
                guidance: "Keep the page steady while scrolling without covering the screen, then try again."
            )
        case .unreliableOverlap:
            return PicsewFailurePresentation(
                code: code,
                title: "Scrolling moved too fast to align",
                guidance: "Scroll more slowly so consecutive frames overlap clearly, then try again."
            )
        case .mediaDecodeFailed:
            return PicsewFailurePresentation(
                code: code,
                title: "Couldn’t read frames from this recording",
                guidance: "Export or re-record as a standard MP4 or MOV video, then try again."
            )
        case .unexpectedStitchingFailure:
            return PicsewFailurePresentation(
                code: code,
                title: "Couldn’t create a screenshot",
                guidance: "Try again or choose another recording."
            )
        }
    }

    public static func presentation(for error: any Error) -> PicsewFailurePresentation {
        presentation(for: failureCode(for: error))
    }
}
