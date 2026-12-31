import Foundation
import PicsewAlgorithm

public struct PicsewSystemClient: Sendable {
    public var importVideoFile: @Sendable (URL) async throws -> URL
    public var importImageFiles: @Sendable ([URL]) async throws -> [URL]
    public var saveStitchedImageToPhotos: @Sendable (PicsewStitchedImage, PicsewExportOptions) async throws -> Void
    public var prepareShareFiles: @Sendable (PicsewStitchedImage, PicsewExportOptions) async throws -> [URL]

    public init(
        importVideoFile: @escaping @Sendable (URL) async throws -> URL,
        importImageFiles: (@Sendable ([URL]) async throws -> [URL])? = nil,
        saveStitchedImageToPhotos: @escaping @Sendable (PicsewStitchedImage, PicsewExportOptions) async throws -> Void,
        prepareShareFiles: @escaping @Sendable (PicsewStitchedImage, PicsewExportOptions) async throws -> [URL]
    ) {
        self.importVideoFile = importVideoFile
        self.importImageFiles = importImageFiles ?? { urls in urls }
        self.saveStitchedImageToPhotos = saveStitchedImageToPhotos
        self.prepareShareFiles = prepareShareFiles
    }

    public init(
        importVideoFile: @escaping @Sendable (URL) async throws -> URL,
        importImageFiles: (@Sendable ([URL]) async throws -> [URL])? = nil,
        saveStitchedImageToPhotos: @escaping @Sendable (PicsewStitchedImage) async throws -> Void,
        prepareShareFile: @escaping @Sendable (PicsewStitchedImage) async throws -> URL
    ) {
        self.importVideoFile = importVideoFile
        self.importImageFiles = importImageFiles ?? { urls in urls }
        self.saveStitchedImageToPhotos = { image, _ in
            try await saveStitchedImageToPhotos(image)
        }
        self.prepareShareFiles = { image, _ in
            [try await prepareShareFile(image)]
        }
    }

    public static let unavailable = PicsewSystemClient(
        importVideoFile: { _ in
            throw PicsewSystemClientError.unavailable("Video import is unavailable in this build.")
        },
        importImageFiles: { _ in
            throw PicsewSystemClientError.unavailable("Image import is unavailable in this build.")
        },
        saveStitchedImageToPhotos: { _, _ in
            throw PicsewSystemClientError.unavailable("Saving to Photos is unavailable in this build.")
        },
        prepareShareFiles: { _, _ in
            throw PicsewSystemClientError.unavailable("Sharing is unavailable in this build.")
        }
    )
}

public enum PicsewSystemClientError: LocalizedError, Sendable {
    case unavailable(String)

    public var errorDescription: String? {
        switch self {
        case .unavailable(let message):
            return message
        }
    }
}
