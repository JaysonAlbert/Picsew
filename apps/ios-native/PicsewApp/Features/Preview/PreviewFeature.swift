import Observation
import PicsewAlgorithm
import PicsewAppCore
import PicsewDesignSystem
import SwiftUI

public struct PreviewFeatureView: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Bindable private var model: PicsewAppShellModel
    @State private var showsExportOptions = false

    public init(model: PicsewAppShellModel) {
        self.model = model
    }

    public var body: some View {
        Group {
            if let result = model.result {
                StitchedImageViewport(image: result.stitchedImage)
            } else {
                ContentUnavailableView(
                    "No screenshot yet", systemImage: "photo",
                    description: Text("Choose New to select a recording."))
                    .accessibilityIdentifier("preview.emptyState")
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .safeAreaInset(edge: .bottom, spacing: 0) { previewBottomBar }
        .task(id: model.result?.stitchedImage.pixels.count) {
            await model.prepareShareIfNeeded()
        }
        .sheet(isPresented: $showsExportOptions) {
            if let stitchedImage = model.result?.stitchedImage {
                ExportOptionsSheetView(
                    model: model,
                    stitchedImage: stitchedImage,
                    onDismiss: { showsExportOptions = false }
                )
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
            }
        }
    }

    private var previewBottomBar: some View {
        VStack(spacing: 0) {
            if let message = model.exportMessage {
                Text(message)
                    .font(PicsewTypography.caption)
                    .foregroundStyle(PicsewPalette.ink)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, PicsewSpacing.medium.value)
                    .padding(.vertical, PicsewSpacing.xSmall.value)
                    .accessibilityIdentifier("preview.exportMessage")
            }
            HStack {
                Button {
                    Task { await model.saveResultToPhotos() }
                } label: {
                    exportLabel(model.isSavingResult ? "Saving…" : "Save", systemImage: "square.and.arrow.down")
                }
                .disabled(model.result == nil || model.isSavingResult)
                .accessibilityLabel(model.isSavingResult ? "Saving to Photos" : "Save to Photos")
                .accessibilityIdentifier("preview.saveToPhotos")

                Spacer()

                Button {
                    showsExportOptions = true
                } label: {
                    exportLabel("Options", systemImage: "slider.horizontal.3")
                }
                .disabled(model.result == nil)
                .accessibilityLabel("Export options")
                .accessibilityIdentifier("preview.exportOptions")

                Spacer()

                if !model.shareURLs.isEmpty {
                    ShareLink(items: model.shareURLs) {
                        exportLabel("Share", systemImage: "square.and.arrow.up")
                    }
                    .accessibilityLabel("Share screenshot")
                    .accessibilityIdentifier("preview.share")
                } else {
                    Button {} label: {
                        exportLabel(model.isPreparingShare ? "Preparing…" : "Share", systemImage: "square.and.arrow.up")
                    }
                    .disabled(true)
                    .accessibilityLabel(model.isPreparingShare ? "Preparing share" : "Share screenshot")
                    .accessibilityIdentifier("preview.sharePlaceholder")
                }
            }
            .buttonStyle(PicsewButtonStyle(.toolbar))
            .padding(.horizontal, PicsewSpacing.large.value)
            .padding(.vertical, PicsewSpacing.micro.value)
        }
        .background(PicsewPalette.surface)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("preview.bottomBar")
    }

    private func exportLabel(_ title: String, systemImage: String) -> some View {
        HStack(spacing: PicsewSpacing.xSmall.value) {
            Image(systemName: systemImage)
                .font(PicsewTypography.toolbarIcon)
            if !dynamicTypeSize.isAccessibilitySize { Text(title) }
        }
        .frame(minWidth: PicsewMetrics.touchTarget, minHeight: PicsewMetrics.touchTarget)
        .contentShape(Rectangle())
    }
}

private struct ExportOptionsSheetView: View {
    @Bindable var model: PicsewAppShellModel
    let stitchedImage: PicsewStitchedImage
    let onDismiss: () -> Void

    @State private var selectedSliceRatio: PicsewSliceAspectRatio = .nineBySixteen

    private var sliceCount: Int {
        stitchedImage.sliceRanges(for: selectedSliceRatio).count
    }

    private var pdfPageCount: Int {
        stitchedImage.pdfPageLayouts(for: model.exportOptions.pdfLayout).count
    }

    private var estimatedSizeText: String {
        let bytes = stitchedImage.estimatedJPGByteCount(quality: model.exportOptions.jpgQuality)
        let formatted = PicsewStitchedImage.formattedByteCount(bytes)
        return "\(model.exportOptions.jpgQuality)% · Est. \(formatted)"
    }

    private var primarySaveLabel: String {
        if model.isSavingResult {
            return "Saving…"
        }
        if model.exportOptions.imageLayout.isSlices {
            return sliceCount == 1 ? "Save 1 slice" : "Save \(sliceCount) slices"
        }
        return "Save \(model.exportOptions.format.displayName)"
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: PicsewSpacing.large.value) {
                    formatSection

                    if model.exportOptions.format == .jpg {
                        qualitySection
                    }

                    layoutSection

                    if let message = model.exportMessage {
                        Text(message)
                            .font(PicsewTypography.caption)
                            .foregroundStyle(PicsewPalette.ink)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(PicsewSpacing.small.value)
                            .background(PicsewPalette.accentSubtle)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .accessibilityIdentifier("exportSheet.message")
                    }
                }
                .padding(.horizontal, PicsewSpacing.inset.value)
                .padding(.vertical, PicsewSpacing.medium.value)
            }
            .background(PicsewPalette.surface)
            .navigationTitle("Export options")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button {
                        onDismiss()
                    } label: {
                        Image(systemName: "xmark")
                    }
                    .accessibilityLabel("Close export options")
                    .accessibilityIdentifier("exportSheet.close")
                }
            }
            .safeAreaInset(edge: .bottom) {
                footerActions
            }
        }
        .task(id: model.exportOptions) {
            if case .slices(let ratio) = model.exportOptions.imageLayout {
                selectedSliceRatio = ratio
            }
            await model.prepareCustomShare(options: model.exportOptions)
        }
    }

    private var formatSection: some View {
        VStack(alignment: .leading, spacing: PicsewSpacing.xSmall.value) {
            Text("Format")
                .font(PicsewTypography.caption)
                .foregroundStyle(PicsewPalette.mutedInk)

            Picker("Format", selection: $model.exportOptions.format) {
                ForEach(PicsewExportFormat.allCases) { format in
                    Text(format.displayName).tag(format)
                }
            }
            .pickerStyle(.segmented)
            .accessibilityIdentifier("exportSheet.formatPicker")

            Text(model.exportOptions.format.helperText)
                .font(PicsewTypography.caption)
                .foregroundStyle(PicsewPalette.mutedInk)
        }
    }

    private var qualitySection: some View {
        VStack(alignment: .leading, spacing: PicsewSpacing.xSmall.value) {
            HStack {
                Text("Quality")
                    .font(PicsewTypography.caption)
                    .foregroundStyle(PicsewPalette.mutedInk)
                Spacer()
                Text(estimatedSizeText)
                    .font(PicsewTypography.caption)
                    .monospacedDigit()
                    .foregroundStyle(PicsewPalette.ink)
                    .accessibilityIdentifier("exportSheet.qualityValue")
            }

            Slider(
                value: Binding(
                    get: { Double(model.exportOptions.jpgQuality) },
                    set: { model.exportOptions.jpgQuality = PicsewExportOptions.clampedQuality(Int($0.rounded())) }
                ),
                in: Double(PicsewExportOptions.minJPGQuality)...Double(PicsewExportOptions.maxJPGQuality),
                step: 1
            )
            .tint(PicsewPalette.primaryAction)
            .accessibilityLabel("JPG quality")
            .accessibilityIdentifier("exportSheet.qualitySlider")
        }
    }

    private var layoutSection: some View {
        VStack(alignment: .leading, spacing: PicsewSpacing.small.value) {
            Text("Layout")
                .font(PicsewTypography.caption)
                .foregroundStyle(PicsewPalette.mutedInk)

            if model.exportOptions.format == .pdf {
                HStack(spacing: PicsewSpacing.xSmall.value) {
                    layoutOptionButton(
                        title: PicsewPDFLayout.singlePage.displayName,
                        isSelected: model.exportOptions.pdfLayout == .singlePage,
                        identifier: "exportSheet.pdfSinglePage"
                    ) {
                        model.exportOptions.pdfLayout = .singlePage
                    }

                    layoutOptionButton(
                        title: PicsewPDFLayout.paginatedA4.displayName,
                        isSelected: model.exportOptions.pdfLayout == .paginatedA4,
                        identifier: "exportSheet.pdfPaginatedA4"
                    ) {
                        model.exportOptions.pdfLayout = .paginatedA4
                    }
                }

                if model.exportOptions.pdfLayout == .paginatedA4 {
                    HStack {
                        Spacer()
                        Text(pdfPageCount == 1 ? "A4 · 1 page" : "A4 · \(pdfPageCount) pages")
                            .font(PicsewTypography.caption)
                            .monospacedDigit()
                            .foregroundStyle(PicsewPalette.mutedInk)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(PicsewPalette.accentSubtle)
                            .clipShape(Capsule())
                            .accessibilityIdentifier("exportSheet.pdfPageCount")
                    }
                }
            } else {
                HStack(spacing: PicsewSpacing.xSmall.value) {
                    layoutOptionButton(
                        title: "Single image",
                        isSelected: !model.exportOptions.imageLayout.isSlices,
                        identifier: "exportSheet.layoutSingle"
                    ) {
                        model.exportOptions.imageLayout = .single
                    }

                    layoutOptionButton(
                        title: "Split into slices",
                        isSelected: model.exportOptions.imageLayout.isSlices,
                        identifier: "exportSheet.layoutSlices"
                    ) {
                        model.exportOptions.imageLayout = .slices(selectedSliceRatio)
                    }
                }

                if model.exportOptions.imageLayout.isSlices {
                    HStack(spacing: PicsewSpacing.xSmall.value) {
                        ForEach(PicsewSliceAspectRatio.allCases) { ratio in
                            let isSelected = selectedSliceRatio == ratio
                            Button {
                                selectedSliceRatio = ratio
                                model.exportOptions.imageLayout = .slices(ratio)
                            } label: {
                                Text(ratio.label)
                                    .font(PicsewTypography.caption)
                                    .monospacedDigit()
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 8)
                                    .background(isSelected ? PicsewPalette.accentSubtle : PicsewPalette.surface)
                                    .foregroundStyle(isSelected ? PicsewPalette.accent : PicsewPalette.mutedInk)
                                    .overlay(
                                        Capsule()
                                            .stroke(
                                                isSelected ? PicsewPalette.accent.opacity(0.35) : PicsewPalette.border,
                                                lineWidth: 1
                                            )
                                    )
                                    .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("exportSheet.ratio.\(ratio.rawValue)")
                        }

                        Spacer()

                        Text(sliceCount == 1 ? "1 slice" : "\(sliceCount) slices")
                            .font(PicsewTypography.caption)
                            .monospacedDigit()
                            .foregroundStyle(PicsewPalette.mutedInk)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(PicsewPalette.accentSubtle)
                            .clipShape(Capsule())
                            .accessibilityIdentifier("exportSheet.sliceCount")
                    }
                }
            }
        }
    }

    private func layoutOptionButton(
        title: String,
        isSelected: Bool,
        identifier: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Text(title)
                .font(PicsewTypography.body)
                .frame(maxWidth: .infinity, minHeight: 44)
                .padding(.horizontal, 12)
                .background(isSelected ? PicsewPalette.accentSubtle : PicsewPalette.surface)
                .foregroundStyle(isSelected ? PicsewPalette.accent : PicsewPalette.mutedInk)
                .overlay(
                    RoundedRectangle(cornerRadius: 14)
                        .stroke(
                            isSelected ? PicsewPalette.accent.opacity(0.35) : PicsewPalette.border,
                            lineWidth: 1
                        )
                )
                .clipShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier)
    }

    private var footerActions: some View {
        HStack(spacing: PicsewSpacing.small.value) {
            if model.exportOptions.format != .pdf {
                Button {
                    Task {
                        let saved = await model.saveExportToPhotos(options: model.exportOptions)
                        if saved {
                            onDismiss()
                        }
                    }
                } label: {
                    Label(primarySaveLabel, systemImage: "square.and.arrow.down")
                        .frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(PicsewButtonStyle(.primary))
                .disabled(model.isSavingResult)
                .accessibilityIdentifier("exportSheet.save")
            }

            if !model.customShareURLs.isEmpty {
                ShareLink(items: model.customShareURLs) {
                    Label(
                        model.exportOptions.format == .pdf ? "Share PDF" : "Share",
                        systemImage: "square.and.arrow.up"
                    )
                    .frame(maxWidth: model.exportOptions.format == .pdf ? .infinity : nil, minHeight: 48)
                    .padding(.horizontal, model.exportOptions.format == .pdf ? 0 : 18)
                }
                .buttonStyle(PicsewButtonStyle(model.exportOptions.format == .pdf ? .primary : .secondary))
                .accessibilityIdentifier("exportSheet.share")
            } else {
                Button {} label: {
                    Label(
                        model.isPreparingCustomShare ? "Preparing…" : "Share",
                        systemImage: "square.and.arrow.up"
                    )
                    .frame(maxWidth: model.exportOptions.format == .pdf ? .infinity : nil, minHeight: 48)
                    .padding(.horizontal, model.exportOptions.format == .pdf ? 0 : 18)
                }
                .buttonStyle(PicsewButtonStyle(model.exportOptions.format == .pdf ? .primary : .secondary))
                .disabled(true)
                .accessibilityIdentifier("exportSheet.sharePlaceholder")
            }
        }
        .padding(.horizontal, PicsewSpacing.inset.value)
        .padding(.vertical, PicsewSpacing.small.value)
        .background(PicsewPalette.surface)
        .overlay(alignment: .top) {
            Divider()
        }
    }
}

private struct StitchedImageViewport: View {
    // Cache decoding in this view's state: save/share status must not reset zoom.
    @State private var cgImage: CGImage?

    init(image: PicsewStitchedImage) {
        _cgImage = State(initialValue: image.makeCGImage())
    }

    var body: some View {
        if let cgImage {
            PicsewZoomableImage(image: cgImage)
                .accessibilityIdentifier("preview.stitchedImage")
        }
    }
}
