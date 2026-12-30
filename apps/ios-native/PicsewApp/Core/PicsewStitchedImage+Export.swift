import CoreGraphics
import Foundation
import ImageIO
import PicsewAlgorithm
import UniformTypeIdentifiers

public enum PicsewImageExportError: LocalizedError, Sendable {
    case imageEncodingFailed
    case pdfEncodingFailed
    case sliceCroppingFailed
    case unsupportedPhotoFormat

    public var errorDescription: String? {
        switch self {
        case .imageEncodingFailed:
            return "The stitched image could not be exported."
        case .pdfEncodingFailed:
            return "The PDF document could not be created."
        case .sliceCroppingFailed:
            return "The stitched image could not be split into slices."
        case .unsupportedPhotoFormat:
            return "PDF files cannot be saved directly to Photos. Use Share instead."
        }
    }
}

public enum PicsewExportFormat: String, CaseIterable, Identifiable, Hashable, Sendable {
    case png
    case jpg
    case pdf

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .png: return "PNG"
        case .jpg: return "JPG"
        case .pdf: return "PDF"
        }
    }

    public var helperText: String {
        switch self {
        case .png: return "Lossless crispness for text & UI"
        case .jpg: return "Smaller file for messaging apps"
        case .pdf: return "Document ready for filing & sharing"
        }
    }

    public var fileExtension: String {
        rawValue
    }

    public var utType: UTType {
        switch self {
        case .png: return .png
        case .jpg: return .jpeg
        case .pdf: return .pdf
        }
    }
}

public enum PicsewSliceAspectRatio: String, CaseIterable, Identifiable, Hashable, Sendable {
    case nineBySixteen = "9:16"
    case fourByFive = "4:5"
    case oneByOne = "1:1"

    public var id: String { rawValue }

    public var label: String { rawValue }

    public func sliceHeight(forWidth width: Int) -> Int {
        let safeWidth = max(1, width)
        switch self {
        case .nineBySixteen:
            return max(1, Int((Double(safeWidth) * 16.0 / 9.0).rounded()))
        case .fourByFive:
            return max(1, Int((Double(safeWidth) * 5.0 / 4.0).rounded()))
        case .oneByOne:
            return safeWidth
        }
    }
}

public enum PicsewImageLayout: Hashable, Sendable {
    case single
    case slices(PicsewSliceAspectRatio)

    public var isSlices: Bool {
        if case .slices = self { return true }
        return false
    }
}

public enum PicsewPDFLayout: String, CaseIterable, Identifiable, Hashable, Sendable {
    case singlePage
    case paginatedA4

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .singlePage: return "Single page"
        case .paginatedA4: return "Paginated A4"
        }
    }
}

public struct PicsewExportOptions: Hashable, Sendable {
    public static let minJPGQuality = 60
    public static let maxJPGQuality = 95
    public static let defaultJPGQuality = 85

    public var format: PicsewExportFormat
    /// Integer quality percentage in 60...95 (used for JPG exports).
    public var jpgQuality: Int
    public var imageLayout: PicsewImageLayout
    public var pdfLayout: PicsewPDFLayout

    public init(
        format: PicsewExportFormat = .png,
        jpgQuality: Int = defaultJPGQuality,
        imageLayout: PicsewImageLayout = .single,
        pdfLayout: PicsewPDFLayout = .paginatedA4
    ) {
        self.format = format
        self.jpgQuality = Self.clampedQuality(jpgQuality)
        self.imageLayout = imageLayout
        self.pdfLayout = pdfLayout
    }

    public static let `default` = PicsewExportOptions()

    public static func clampedQuality(_ value: Int) -> Int {
        min(maxJPGQuality, max(minJPGQuality, value))
    }

    public var normalizedJPGQuality: Double {
        Double(Self.clampedQuality(jpgQuality)) / 100.0
    }
}

public struct PicsewSliceRange: Equatable, Hashable, Sendable {
    public let index: Int
    public let y: Int
    public let height: Int

    public init(index: Int, y: Int, height: Int) {
        self.index = index
        self.y = y
        self.height = height
    }
}

public struct PicsewPDFPageLayout: Equatable, Sendable {
    public let index: Int
    public let sourceY: Int
    public let sourceHeight: Int
    public let pageRect: CGRect
    public let drawRect: CGRect

    public init(
        index: Int,
        sourceY: Int,
        sourceHeight: Int,
        pageRect: CGRect,
        drawRect: CGRect
    ) {
        self.index = index
        self.sourceY = sourceY
        self.sourceHeight = sourceHeight
        self.pageRect = pageRect
        self.drawRect = drawRect
    }
}

public struct PicsewExportArtifact: Equatable, Sendable {
    public let data: Data
    public let fileName: String
    public let fileExtension: String
    public let utTypeIdentifier: String

    public init(
        data: Data,
        fileName: String,
        fileExtension: String,
        utTypeIdentifier: String
    ) {
        self.data = data
        self.fileName = fileName
        self.fileExtension = fileExtension
        self.utTypeIdentifier = utTypeIdentifier
    }
}

public extension PicsewStitchedImage {
    static let a4PageWidthPt: CGFloat = 595.28
    static let a4PageHeightPt: CGFloat = 841.89
    static let a4MarginPt: CGFloat = 24.0
    private static let maxSinglePagePDFHeightPt: CGFloat = 14_400.0

    func sliceRanges(for aspectRatio: PicsewSliceAspectRatio) -> [PicsewSliceRange] {
        let safeWidth = max(1, width)
        let safeHeight = max(1, height)
        let sliceHeight = aspectRatio.sliceHeight(forWidth: safeWidth)

        if safeHeight <= sliceHeight {
            return [PicsewSliceRange(index: 0, y: 0, height: safeHeight)]
        }

        var ranges: [PicsewSliceRange] = []
        var y = 0
        var index = 0
        while y < safeHeight {
            let chunkHeight = min(sliceHeight, safeHeight - y)
            ranges.append(PicsewSliceRange(index: index, y: y, height: chunkHeight))
            y += chunkHeight
            index += 1
        }
        return ranges
    }

    func pdfPageLayouts(for layout: PicsewPDFLayout) -> [PicsewPDFPageLayout] {
        let safeWidth = max(1, width)
        let safeHeight = max(1, height)

        switch layout {
        case .singlePage:
            var pageWidth = Self.a4PageWidthPt
            var pageHeight = pageWidth * CGFloat(safeHeight) / CGFloat(safeWidth)
            if pageHeight > Self.maxSinglePagePDFHeightPt {
                let shrink = Self.maxSinglePagePDFHeightPt / pageHeight
                pageWidth *= shrink
                pageHeight = Self.maxSinglePagePDFHeightPt
            }
            let rect = CGRect(x: 0, y: 0, width: pageWidth, height: pageHeight)
            return [
                PicsewPDFPageLayout(
                    index: 0,
                    sourceY: 0,
                    sourceHeight: safeHeight,
                    pageRect: rect,
                    drawRect: rect
                ),
            ]

        case .paginatedA4:
            let printableWidth = Self.a4PageWidthPt - Self.a4MarginPt * 2
            let printableHeight = Self.a4PageHeightPt - Self.a4MarginPt * 2
            let scale = printableWidth / CGFloat(safeWidth)
            let maxSourceHeight = max(1, Int(floor(printableHeight / scale)))
            let pageRect = CGRect(x: 0, y: 0, width: Self.a4PageWidthPt, height: Self.a4PageHeightPt)

            var layouts: [PicsewPDFPageLayout] = []
            var sourceY = 0
            var index = 0
            while sourceY < safeHeight {
                let sourceHeight = min(maxSourceHeight, safeHeight - sourceY)
                let drawHeight = CGFloat(sourceHeight) * scale
                // CoreGraphics PDF origin is bottom-left; align each slice to the top margin.
                let drawRect = CGRect(
                    x: Self.a4MarginPt,
                    y: Self.a4PageHeightPt - Self.a4MarginPt - drawHeight,
                    width: printableWidth,
                    height: drawHeight
                )
                layouts.append(
                    PicsewPDFPageLayout(
                        index: index,
                        sourceY: sourceY,
                        sourceHeight: sourceHeight,
                        pageRect: pageRect,
                        drawRect: drawRect
                    )
                )
                sourceY += sourceHeight
                index += 1
            }
            return layouts
        }
    }

    func estimatedJPGByteCount(quality: Int) -> Int {
        let pixels = Double(max(1, width) * max(1, height))
        let clamped = PicsewExportOptions.clampedQuality(quality)
        let normalized = Double(clamped - PicsewExportOptions.minJPGQuality)
            / Double(PicsewExportOptions.maxJPGQuality - PicsewExportOptions.minJPGQuality)
        let bytesPerPixel = 0.18 + pow(normalized, 1.6) * 0.60
        return max(4 * 1024, Int((pixels * bytesPerPixel).rounded()))
    }

    static func formattedByteCount(_ byteCount: Int) -> String {
        let kb = Double(max(0, byteCount)) / 1024.0
        if kb < 1024.0 {
            return "\(max(1, Int(kb.rounded()))) KB"
        }
        let mb = kb / 1024.0
        return String(format: "%.1f MB", mb)
    }

    func pngData() throws -> Data {
        guard let image = makeCGImage() else {
            throw PicsewImageExportError.imageEncodingFailed
        }
        return try Self.encodeCGImage(image, format: .png, quality: nil)
    }

    func jpegData(quality: Int = PicsewExportOptions.defaultJPGQuality) throws -> Data {
        guard let image = makeCGImage() else {
            throw PicsewImageExportError.imageEncodingFailed
        }
        let clamped = PicsewExportOptions.clampedQuality(quality)
        return try Self.encodeCGImage(image, format: .jpg, quality: Double(clamped) / 100.0)
    }

    func pdfData(layout: PicsewPDFLayout = .paginatedA4) throws -> Data {
        guard let sourceImage = makeCGImage() else {
            throw PicsewImageExportError.pdfEncodingFailed
        }

        let layouts = pdfPageLayouts(for: layout)
        guard let firstRect = layouts.first?.pageRect else {
            throw PicsewImageExportError.pdfEncodingFailed
        }

        let outputData = NSMutableData()
        guard let consumer = CGDataConsumer(data: outputData as CFMutableData) else {
            throw PicsewImageExportError.pdfEncodingFailed
        }

        var initialMediaBox = firstRect
        guard let pdfContext = CGContext(consumer: consumer, mediaBox: &initialMediaBox, nil) else {
            throw PicsewImageExportError.pdfEncodingFailed
        }

        for page in layouts {
            let cropRect = CGRect(x: 0, y: page.sourceY, width: width, height: page.sourceHeight)
            guard let cropped = sourceImage.cropping(to: cropRect) else {
                throw PicsewImageExportError.sliceCroppingFailed
            }

            var mediaBox = page.pageRect
            let pageInfo: [CFString: Any] = [
                kCGPDFContextMediaBox: NSData(bytes: &mediaBox, length: MemoryLayout<CGRect>.size),
            ]
            pdfContext.beginPDFPage(pageInfo as CFDictionary)
            pdfContext.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
            pdfContext.fill(page.pageRect)
            pdfContext.draw(cropped, in: page.drawRect)
            pdfContext.endPDFPage()
        }

        pdfContext.closePDF()
        let finalized = outputData as Data
        guard !finalized.isEmpty else {
            throw PicsewImageExportError.pdfEncodingFailed
        }
        return finalized
    }

    func exportArtifacts(
        options: PicsewExportOptions,
        filePrefix: String = "picsew-\(UUID().uuidString)"
    ) throws -> [PicsewExportArtifact] {
        switch options.format {
        case .pdf:
            let data = try pdfData(layout: options.pdfLayout)
            return [
                PicsewExportArtifact(
                    data: data,
                    fileName: "\(filePrefix).pdf",
                    fileExtension: "pdf",
                    utTypeIdentifier: UTType.pdf.identifier
                ),
            ]

        case .png, .jpg:
            guard let sourceImage = makeCGImage() else {
                throw PicsewImageExportError.imageEncodingFailed
            }

            let quality: Double? = options.format == .jpg ? options.normalizedJPGQuality : nil
            let ext = options.format.fileExtension
            let utTypeId = options.format.utType.identifier

            switch options.imageLayout {
            case .single:
                let data = try Self.encodeCGImage(sourceImage, format: options.format, quality: quality)
                return [
                    PicsewExportArtifact(
                        data: data,
                        fileName: "\(filePrefix).\(ext)",
                        fileExtension: ext,
                        utTypeIdentifier: utTypeId
                    ),
                ]

            case .slices(let ratio):
                let ranges = sliceRanges(for: ratio)
                if ranges.count == 1 {
                    let data = try Self.encodeCGImage(sourceImage, format: options.format, quality: quality)
                    return [
                        PicsewExportArtifact(
                            data: data,
                            fileName: "\(filePrefix).\(ext)",
                            fileExtension: ext,
                            utTypeIdentifier: utTypeId
                        ),
                    ]
                }

                var artifacts: [PicsewExportArtifact] = []
                artifacts.reserveCapacity(ranges.count)
                for range in ranges {
                    let cropRect = CGRect(x: 0, y: range.y, width: width, height: range.height)
                    guard let cropped = sourceImage.cropping(to: cropRect) else {
                        throw PicsewImageExportError.sliceCroppingFailed
                    }
                    let data = try Self.encodeCGImage(cropped, format: options.format, quality: quality)
                    let paddedIndex = String(format: "%02d", range.index + 1)
                    artifacts.append(
                        PicsewExportArtifact(
                            data: data,
                            fileName: "\(filePrefix)-\(paddedIndex).\(ext)",
                            fileExtension: ext,
                            utTypeIdentifier: utTypeId
                        )
                    )
                }
                return artifacts
            }
        }
    }

    private static func encodeCGImage(
        _ image: CGImage,
        format: PicsewExportFormat,
        quality: Double?
    ) throws -> Data {
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(
            data,
            format.utType.identifier as CFString,
            1,
            nil
        ) else {
            throw PicsewImageExportError.imageEncodingFailed
        }

        var properties: [CFString: Any]?
        if format == .jpg, let quality {
            properties = [kCGImageDestinationLossyCompressionQuality: quality]
        }

        CGImageDestinationAddImage(destination, image, properties as CFDictionary?)

        guard CGImageDestinationFinalize(destination) else {
            throw PicsewImageExportError.imageEncodingFailed
        }

        return data as Data
    }
}
