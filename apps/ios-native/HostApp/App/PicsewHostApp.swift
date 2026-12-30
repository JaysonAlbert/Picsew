import Foundation
import Photos
import PicsewApp
import PicsewAlgorithm
import SwiftUI

@main
struct PicsewHostApp: App {
    var body: some Scene {
        WindowGroup {
            PicsewRootView(model: PicsewHostEnvironment.makeModel())
        }
    }
}

private enum PicsewHostEnvironment {
    @MainActor
    static func makeModel() -> PicsewAppShellModel {
        if let automation = PicsewAutomationConfiguration.current() {
            return PicsewAppShellModel.automationModel(for: automation)
        }

        return PicsewAppShellModel(systemClient: makeSystemClient())
    }

    static func makeSystemClient() -> PicsewSystemClient {
        PicsewSystemClient(
            importVideoFile: { sourceURL in
                try HostFileStore.importVideoFile(from: sourceURL)
            },
            importImageFiles: { sourceURLs in
                try HostFileStore.importImageFiles(from: sourceURLs)
            },
            saveStitchedImageToPhotos: { stitchedImage, options in
                try await HostExporter.saveToPhotoLibrary(stitchedImage, options: options)
            },
            prepareShareFiles: { stitchedImage, options in
                try HostExporter.prepareShareFiles(for: stitchedImage, options: options)
            }
        )
    }
}

private enum HostFileStore {
    static func importVideoFile(from sourceURL: URL) throws -> URL {
        let destinationDirectory = try ensureDirectory(named: "ImportedVideos")
        let destinationURL = destinationDirectory
            .appendingPathComponent(UUID().uuidString)
            .appendingPathExtension(sourceURL.pathExtension)

        let didAccess = sourceURL.startAccessingSecurityScopedResource()
        defer {
            if didAccess {
                sourceURL.stopAccessingSecurityScopedResource()
            }
        }

        if FileManager.default.fileExists(atPath: destinationURL.path()) {
            try? FileManager.default.removeItem(at: destinationURL)
        }

        try FileManager.default.copyItem(at: sourceURL, to: destinationURL)
        return destinationURL
    }

    static func importImageFiles(from sourceURLs: [URL]) throws -> [URL] {
        let destinationDirectory = try ensureDirectory(named: "ImportedImages")
        return try sourceURLs.map { sourceURL in
            let ext = sourceURL.pathExtension.isEmpty ? "png" : sourceURL.pathExtension
            let destinationURL = destinationDirectory
                .appendingPathComponent(UUID().uuidString)
                .appendingPathExtension(ext)

            let didAccess = sourceURL.startAccessingSecurityScopedResource()
            defer {
                if didAccess {
                    sourceURL.stopAccessingSecurityScopedResource()
                }
            }

            if FileManager.default.fileExists(atPath: destinationURL.path()) {
                try? FileManager.default.removeItem(at: destinationURL)
            }

            try FileManager.default.copyItem(at: sourceURL, to: destinationURL)
            return destinationURL
        }
    }

    static func ensureDirectory(named component: String) throws -> URL {
        let baseDirectory = try FileManager.default.url(
            for: .cachesDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        let directory = baseDirectory.appendingPathComponent(component, isDirectory: true)

        if !FileManager.default.fileExists(atPath: directory.path()) {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        }

        return directory
    }
}

private enum HostExporter {
    static func prepareShareFiles(
        for stitchedImage: PicsewStitchedImage,
        options: PicsewExportOptions
    ) throws -> [URL] {
        let exportDirectory = try HostFileStore.ensureDirectory(named: "SharedExports")
        let artifacts = try stitchedImage.exportArtifacts(options: options)

        var urls: [URL] = []
        urls.reserveCapacity(artifacts.count)
        for artifact in artifacts {
            let exportURL = exportDirectory.appendingPathComponent(artifact.fileName)
            if FileManager.default.fileExists(atPath: exportURL.path()) {
                try? FileManager.default.removeItem(at: exportURL)
            }
            try artifact.data.write(to: exportURL, options: .atomic)
            urls.append(exportURL)
        }
        return urls
    }

    static func saveToPhotoLibrary(
        _ stitchedImage: PicsewStitchedImage,
        options: PicsewExportOptions
    ) async throws {
        guard options.format != .pdf else {
            throw PicsewImageExportError.unsupportedPhotoFormat
        }

        let artifacts = try stitchedImage.exportArtifacts(options: options)
        let authorizationStatus = await PHPhotoLibrary.requestAuthorization(for: .addOnly)

        guard authorizationStatus == .authorized || authorizationStatus == .limited else {
            throw HostExporterError.photoLibraryAccessDenied
        }

        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            PHPhotoLibrary.shared().performChanges({
                for artifact in artifacts {
                    let request = PHAssetCreationRequest.forAsset()
                    let resourceOptions = PHAssetResourceCreationOptions()
                    resourceOptions.uniformTypeIdentifier = artifact.utTypeIdentifier
                    resourceOptions.originalFilename = artifact.fileName
                    request.addResource(with: .photo, data: artifact.data, options: resourceOptions)
                }
            }, completionHandler: { success, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if success {
                    continuation.resume()
                } else {
                    continuation.resume(throwing: HostExporterError.photoLibrarySaveFailed)
                }
            })
        }
    }
}

private enum HostExporterError: LocalizedError {
    case photoLibraryAccessDenied
    case photoLibrarySaveFailed

    var errorDescription: String? {
        switch self {
        case .photoLibraryAccessDenied:
            return "Photo Library access is required to save the long screenshot."
        case .photoLibrarySaveFailed:
            return "The long screenshot could not be saved to Photos."
        }
    }
}
