import ImageIO
import Observation
import PicsewDesignSystem
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
import CoreTransferable
import PhotosUI
#endif

public struct UploadFeatureView: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Bindable private var model: PicsewAppShellModel
    @State private var showsFileImporter = false
    @State private var fileImporterAppends = false

#if os(iOS)
    @State private var photosPickerItems: [PhotosPickerItem] = []
    @State private var photosPickerAppends = false
#endif

    public init(model: PicsewAppShellModel) {
        self.model = model
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: PicsewSpacing.medium.value) {
                PicsewStageCard(alignment: .center, spacing: PicsewSpacing.inset.value) {
                    if !model.selectedImageURLs.isEmpty {
                        screenshotSelectionStage
                    } else {
                        if !dynamicTypeSize.isAccessibilitySize {
                            PicsewHeroGlyph(
                                systemImage: model.selectedVideoURL == nil ? "video.badge.plus" : "checkmark",
                                size: PicsewMetrics.heroGlyphSize
                            )
                            .frame(maxWidth: .infinity)
                        }

                        VStack(spacing: PicsewSpacing.micro.value) {
                            Text(model.selectedVideoURL == nil ? "Choose media" : "Ready to stitch")
                                .font(PicsewTypography.title)
                                .foregroundStyle(PicsewPalette.ink)

                            Text(
                                model.selectedVideoURL?.lastPathComponent
                                    ?? "Select a scrolling video or multiple screenshots from Files or Photos."
                            )
                            .font(PicsewTypography.supporting)
                            .foregroundStyle(PicsewPalette.mutedInk)
                            .lineLimit(2)
                            .truncationMode(.middle)
                        }
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                    }

                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: PicsewSpacing.small.value) { sourceChoices }
                        VStack(spacing: PicsewSpacing.small.value) { sourceChoices }
                    }
                }
                .accessibilityIdentifier("upload.stage.import")

                Label("Processed on your device. Never uploaded.", systemImage: "lock")
                    .font(PicsewTypography.caption)
                    .foregroundStyle(PicsewPalette.mutedInk)
                    .frame(maxWidth: .infinity)

                if let errorMessage = model.errorMessage {
                    HStack(alignment: .top, spacing: PicsewSpacing.small.value) {
                        Image(systemName: "exclamationmark.circle.fill")
                            .font(PicsewTypography.supporting)
                            .foregroundStyle(PicsewPalette.error)
                            .accessibilityHidden(true)

                        VStack(alignment: .leading, spacing: PicsewSpacing.micro.value) {
                            Text(errorMessage)
                                .font(PicsewTypography.supporting.weight(.semibold))
                                .foregroundStyle(PicsewPalette.error)
                                .fixedSize(horizontal: false, vertical: true)

                            if let failureGuidance = model.failureGuidance {
                                Text(failureGuidance)
                                    .font(PicsewTypography.caption)
                                    .foregroundStyle(PicsewPalette.ink)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(PicsewSpacing.medium.value)
                    .background(
                        RoundedRectangle(
                            cornerRadius: PicsewCornerRadius.small.rawValue,
                            style: .continuous
                        )
                        .fill(PicsewPalette.errorSubtle)
                    )
                    .overlay(
                        RoundedRectangle(
                            cornerRadius: PicsewCornerRadius.small.rawValue,
                            style: .continuous
                        )
                        .stroke(PicsewPalette.error.opacity(0.28), lineWidth: 1)
                    )
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("upload.errorMessage")
                } else if let statusMessage = model.statusMessage {
                    Label(statusMessage, systemImage: "info.circle")
                        .font(PicsewTypography.supporting)
                        .foregroundStyle(PicsewPalette.mutedInk)
                        .accessibilityIdentifier("upload.statusMessage")
                }
            }
            .padding(.bottom, PicsewSpacing.medium.value)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .safeAreaInset(edge: .bottom) {
            uploadBottomBar
        }
        .fileImporter(
            isPresented: $showsFileImporter,
            allowedContentTypes: fileImporterAppends
                ? [.png, .jpeg, .webP, .image]
                : [.movie, .mpeg4Movie, .quickTimeMovie, .png, .jpeg, .webP, .image],
            allowsMultipleSelection: true
        ) { result in
            let shouldAppend = fileImporterAppends
            fileImporterAppends = false
            switch result {
            case .success(let urls):
                handleImportedFileURLs(urls, append: shouldAppend)
            case .failure(let error):
                model.failureCode = nil
                model.failureGuidance = nil
                model.errorMessage = error.localizedDescription
            }
        }
#if os(iOS)
        .task(id: photosPickerItems) {
            guard !photosPickerItems.isEmpty else { return }
            let pickedItems = photosPickerItems
            let shouldAppend = photosPickerAppends
            photosPickerAppends = false
            await handlePhotosPickerItems(pickedItems, append: shouldAppend)
        }
#endif
    }

    @ViewBuilder
    private var screenshotSelectionStage: some View {
        VStack(alignment: .leading, spacing: PicsewSpacing.small.value) {
            HStack(alignment: .firstTextBaseline) {
                Text("\(model.selectedImageURLs.count) screenshot\(model.selectedImageURLs.count == 1 ? "" : "s") selected")
                    .font(PicsewTypography.title)
                    .foregroundStyle(PicsewPalette.ink)
                Spacer(minLength: 8)
                if let size = model.uniformImageSize {
                    Text("\(size.width) × \(size.height)")
                        .font(PicsewTypography.caption)
                        .foregroundStyle(PicsewPalette.mutedInk)
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: PicsewSpacing.small.value) {
                    ForEach(Array(model.selectedImageURLs.enumerated()), id: \.element) { index, url in
                        ScreenshotThumbnailTile(
                            url: url,
                            index: index,
                            totalCount: model.selectedImageURLs.count,
                            isMismatched: model.mismatchedImageURLs.contains(url),
                            onRemove: {
                                model.removeImage(at: index)
                            },
                            onMoveEarlier: {
                                model.moveImage(from: index, to: index - 1)
                            },
                            onMoveLater: {
                                model.moveImage(from: index, to: index + 1)
                            }
                        )
                    }

                    if model.selectedImageURLs.count < PicsewAppShellModel.maxStaticImageCount {
                        Button {
                            fileImporterAppends = true
                            showsFileImporter = true
                        } label: {
                            VStack(spacing: 6) {
                                Image(systemName: "plus")
                                    .font(.title3.weight(.semibold))
                                Text("Add more")
                                    .font(PicsewTypography.caption)
                            }
                            .foregroundStyle(PicsewPalette.mutedInk)
                            .frame(width: 96, height: 170)
                            .overlay(
                                RoundedRectangle(cornerRadius: 14)
                                    .strokeBorder(style: StrokeStyle(lineWidth: 1.5, dash: [6]))
                                    .foregroundStyle(PicsewPalette.border)
                            )
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("upload.screenshots.addMore")
                    }
                }
                .padding(.vertical, 2)
            }
            .accessibilityIdentifier("upload.screenshots.strip")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var sourceChoices: some View {
        Button {
            fileImporterAppends = false
            showsFileImporter = true
        } label: {
            SourceButtonLabel(title: "Files", systemImage: "folder")
        }
        .buttonStyle(PicsewButtonStyle(.secondary))
        .accessibilityIdentifier("upload.source.files")

#if os(iOS)
        PhotosPicker(
            selection: $photosPickerItems,
            maxSelectionCount: PicsewAppShellModel.maxStaticImageCount,
            selectionBehavior: .ordered,
            matching: .any(of: [.videos, .images])
        ) {
            SourceButtonLabel(title: "Photos", systemImage: "photo.on.rectangle")
        }
        .buttonStyle(PicsewButtonStyle(.secondary))
        .accessibilityIdentifier("upload.source.photos")
#endif
    }

    private var uploadBottomBar: some View {
        PicsewBottomActionTray {
            Button {
                Task {
                    await model.startProcessing()
                }
            } label: {
                Label(dynamicTypeSize.isAccessibilitySize ? "Create" : "Create screenshot", systemImage: "rectangle.stack")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(PicsewButtonStyle(.primary))
            .disabled(!model.canStartProcessing)
            .accessibilityLabel("Create screenshot")
            .accessibilityIdentifier("upload.startProcessing")

            if model.hasSelection {
                Button {
                    model.clearSelection()
#if os(iOS)
                    photosPickerItems = []
#endif
                } label: {
                    Text(
                        dynamicTypeSize.isAccessibilitySize
                            ? "Clear"
                            : model.selectedImageURLs.isEmpty ? "Choose Another Video" : "Clear Selection"
                    )
                    .frame(maxWidth: .infinity, minHeight: PicsewMetrics.touchTarget)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PicsewButtonStyle(.quiet))
                .accessibilityLabel("Clear selection")
                .accessibilityIdentifier("upload.clearSelection")
            }
        }
        .accessibilityIdentifier("upload.bottomBar")
    }

    private func handleImportedFileURLs(_ urls: [URL], append: Bool) {
        guard !urls.isEmpty else { return }

        var videoURLs = [URL]()
        var imageURLs = [URL]()
        var unsupportedCount = 0

        for url in urls {
            let utType = UTType(filenameExtension: url.pathExtension)
            if let utType, utType.conforms(to: .movie) {
                videoURLs.append(url)
            } else if let utType, utType.conforms(to: .image) {
                imageURLs.append(url)
            } else {
                unsupportedCount += 1
            }
        }

        if !videoURLs.isEmpty && !imageURLs.isEmpty {
            model.failureCode = nil
            model.failureGuidance = nil
            model.errorMessage = "Choose either one scrolling video or multiple screenshots, not both together."
            return
        }

        if !videoURLs.isEmpty && !append {
            if let firstVideo = videoURLs.first {
                Task {
                    await model.importPickedVideo(from: firstVideo)
                }
            }
            return
        }

        if !imageURLs.isEmpty {
            Task {
                await model.importPickedImages(from: imageURLs, append: append)
                if unsupportedCount > 0 && model.errorMessage == nil {
                    model.failureCode = nil
                    model.failureGuidance = nil
                    model.errorMessage = "Unsupported files were skipped. Use MP4/MOV video or PNG, JPEG, and WebP screenshots."
                }
            }
            return
        }

        model.failureCode = nil
        model.failureGuidance = nil
        model.errorMessage = "Unsupported files were skipped. Use MP4/MOV video or PNG, JPEG, and WebP screenshots."
    }

#if os(iOS)
    private func handlePhotosPickerItems(_ items: [PhotosPickerItem], append: Bool) async {
        let videoItems = items.filter { item in
            item.supportedContentTypes.contains(where: { $0.conforms(to: .movie) })
        }
        let imageItems = items.filter { item in
            !item.supportedContentTypes.contains(where: { $0.conforms(to: .movie) })
                && item.supportedContentTypes.contains(where: { $0.conforms(to: .image) })
        }

        if !videoItems.isEmpty && !imageItems.isEmpty {
            model.failureCode = nil
            model.failureGuidance = nil
            model.errorMessage = "Choose either one scrolling video or multiple screenshots, not both together."
            return
        }

        if let videoItem = videoItems.first, !append {
            do {
                let importedMovie = try await videoItem.loadTransferable(type: ImportedMovieFile.self)
                guard !Task.isCancelled else { return }
                guard let importedMovie else {
                    model.failureCode = nil
                    model.failureGuidance = nil
                    model.errorMessage = "This video could not be imported. Try another video or Files."
                    return
                }
                await model.importPickedVideo(from: importedMovie.url)
            } catch {
                guard !Task.isCancelled else { return }
                model.failureCode = nil
                model.failureGuidance = nil
                model.errorMessage = error.localizedDescription
            }
            return
        }

        if !imageItems.isEmpty {
            do {
                var importedURLs = [URL]()
                for item in imageItems {
                    guard !Task.isCancelled else { return }
                    if let importedImage = try await item.loadTransferable(type: ImportedImageFile.self) {
                        importedURLs.append(importedImage.url)
                    }
                }
                guard !Task.isCancelled else { return }
                guard !importedURLs.isEmpty else {
                    model.failureCode = nil
                    model.failureGuidance = nil
                    model.errorMessage = "These screenshots could not be imported. Try again or use Files."
                    return
                }
                await model.importPickedImages(from: importedURLs, append: append)
            } catch {
                guard !Task.isCancelled else { return }
                model.failureCode = nil
                model.failureGuidance = nil
                model.errorMessage = error.localizedDescription
            }
        }
    }
#endif
}

private struct ScreenshotThumbnailTile: View {
    let url: URL
    let index: Int
    let totalCount: Int
    let isMismatched: Bool
    let onRemove: () -> Void
    let onMoveEarlier: () -> Void
    let onMoveLater: () -> Void

    var body: some View {
        VStack(spacing: 6) {
            ZStack(alignment: .topLeading) {
                thumbnailImage
                    .frame(width: 96, height: 170)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                    .overlay(
                        RoundedRectangle(cornerRadius: 14)
                            .strokeBorder(
                                isMismatched ? Color.red : PicsewPalette.border,
                                lineWidth: isMismatched ? 2 : 1
                            )
                    )

                Text("\(index + 1)")
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(.white)
                    .frame(width: 22, height: 22)
                    .background(Color.black.opacity(0.78), in: Circle())
                    .padding(6)

                HStack {
                    Spacer()
                    Button(action: onRemove) {
                        Image(systemName: "xmark")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(PicsewPalette.ink)
                            .frame(width: 22, height: 22)
                            .background(.regularMaterial, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Remove screenshot \(index + 1)")
                    .padding(6)
                }
            }

            HStack(spacing: 10) {
                Button(action: onMoveEarlier) {
                    Image(systemName: "chevron.left")
                        .font(.caption.weight(.semibold))
                }
                .disabled(index == 0)
                .buttonStyle(.plain)
                .accessibilityLabel("Move screenshot \(index + 1) earlier")

                Button(action: onMoveLater) {
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                }
                .disabled(index >= totalCount - 1)
                .buttonStyle(.plain)
                .accessibilityLabel("Move screenshot \(index + 1) later")
            }
            .foregroundStyle(PicsewPalette.mutedInk)
        }
    }

    @ViewBuilder
    private var thumbnailImage: some View {
        if let cgImage = Self.loadThumbnail(from: url) {
            Image(decorative: cgImage, scale: 1)
                .resizable()
                .scaledToFill()
        } else {
            Rectangle()
                .fill(PicsewPalette.accentSubtle)
                .overlay(
                    Image(systemName: "photo")
                        .foregroundStyle(PicsewPalette.mutedInk)
                )
        }
    }

    private static func loadThumbnail(from url: URL) -> CGImage? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 360,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }
}

private struct SourceButtonLabel: View {
    let title: String
    let systemImage: String

    var body: some View {
        Label(title, systemImage: systemImage)
    }
}

#if os(iOS)
private struct ImportedMovieFile: Transferable, Equatable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { received in
            let destination = FileManager.default.temporaryDirectory
                .appendingPathComponent(UUID().uuidString)
                .appendingPathExtension(received.file.pathExtension)

            if FileManager.default.fileExists(atPath: destination.path()) {
                try? FileManager.default.removeItem(at: destination)
            }

            try FileManager.default.copyItem(at: received.file, to: destination)
            return ImportedMovieFile(url: destination)
        }
    }
}

private struct ImportedImageFile: Transferable, Equatable {
    let url: URL

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .image) { received in
            let ext = received.file.pathExtension.isEmpty ? "png" : received.file.pathExtension
            let destination = FileManager.default.temporaryDirectory
                .appendingPathComponent(UUID().uuidString)
                .appendingPathExtension(ext)

            if FileManager.default.fileExists(atPath: destination.path()) {
                try? FileManager.default.removeItem(at: destination)
            }

            try FileManager.default.copyItem(at: received.file, to: destination)
            return ImportedImageFile(url: destination)
        }
    }
}
#endif
