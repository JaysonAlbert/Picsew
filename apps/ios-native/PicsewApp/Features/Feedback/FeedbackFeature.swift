import Foundation
import Observation
import PicsewDesignSystem
import SwiftUI
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

public struct FeedbackGitHubIssueDraft: Equatable, Sendable {
    public let url: URL
    public let title: String
    public let body: String
    public let fullText: String
    public let wasTruncated: Bool
}

public enum FeedbackGitHubIssueBuilder {
    public static let minimumMessageLength = 10
    public static let maxURLLength = 5_800
    public static let baseIssueURL = URL(string: "https://github.com/JaysonAlbert/Picsew/issues/new")!
    private static let truncationNotice = "\n\n[Truncated to fit URL length limit. Tap Copy feedback in Picsew to paste the full text.]"

    public static func build(
        from rawMessage: String,
        maxURLLength: Int = maxURLLength
    ) -> FeedbackGitHubIssueDraft {
        let trimmed = rawMessage.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = makeTitle(from: trimmed)
        let fullBody = trimmed.isEmpty ? "" : "Platform: iOS\n\n\(trimmed)"
        let fullText = fullBody.isEmpty ? trimmed : fullBody

        if let directURL = composeURL(title: title, body: fullBody),
           directURL.absoluteString.count <= maxURLLength {
            return FeedbackGitHubIssueDraft(
                url: directURL,
                title: title,
                body: fullBody,
                fullText: fullText,
                wasTruncated: false
            )
        }

        let characters = Array(fullBody)
        var low = 0
        var high = characters.count
        var bestBody = truncationNotice.trimmingCharacters(in: .whitespacesAndNewlines)
        var bestURL = composeURL(title: title, body: bestBody) ?? baseIssueURL

        while low <= high {
            let mid = (low + high) / 2
            let candidateBody = String(characters.prefix(mid)) + truncationNotice
            if let candidateURL = composeURL(title: title, body: candidateBody),
               candidateURL.absoluteString.count <= maxURLLength {
                bestBody = candidateBody
                bestURL = candidateURL
                low = mid + 1
            } else {
                high = mid - 1
            }
        }

        return FeedbackGitHubIssueDraft(
            url: bestURL,
            title: title,
            body: bestBody,
            fullText: fullText,
            wasTruncated: true
        )
    }

    private static func makeTitle(from trimmedMessage: String) -> String {
        let firstLine = trimmedMessage
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .first(where: { !$0.isEmpty }) ?? ""
        guard !firstLine.isEmpty else {
            return "Picsew iOS feedback"
        }
        let summary: String
        if firstLine.count > 72 {
            summary = String(firstLine.prefix(69)) + "..."
        } else {
            summary = firstLine
        }
        return "[iOS Feedback] \(summary)"
    }

    private static func composeURL(title: String, body: String) -> URL? {
        guard var components = URLComponents(url: baseIssueURL, resolvingAgainstBaseURL: false) else {
            return nil
        }
        var items = [URLQueryItem(name: "title", value: title)]
        if !body.isEmpty {
            items.append(URLQueryItem(name: "body", value: body))
        }
        components.queryItems = items
        return components.url
    }
}

public struct FeedbackFeatureView: View {
    @Bindable private var model: PicsewAppShellModel
    @AppStorage("picsew.feedback.lastDraft") private var lastFeedbackDraft = ""
    @FocusState private var editorIsFocused: Bool
    @State private var message = ""
    @State private var showsConfirmation = false
    @State private var showsCopiedConfirmation = false

    public init(model: PicsewAppShellModel) {
        self.model = model
    }

    private var trimmedMessage: String {
        message.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var trimmedCount: Int {
        trimmedMessage.count
    }

    private var meetsMinimumLength: Bool {
        trimmedCount >= FeedbackGitHubIssueBuilder.minimumMessageLength
    }

    private var githubDraft: FeedbackGitHubIssueDraft {
        FeedbackGitHubIssueBuilder.build(from: message)
    }

    public var body: some View {
        ScrollView {
            PicsewStageCard {
                VStack(alignment: .leading, spacing: PicsewSpacing.medium.value) {
                    Label("Help improve Picsew", systemImage: "bubble.left.and.text.bubble.right")
                        .font(PicsewTypography.heading)
                        .foregroundStyle(PicsewPalette.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Save a note on this device, copy it, or open a prefilled issue on GitHub.")
                        .font(PicsewTypography.supporting)
                        .foregroundStyle(PicsewPalette.mutedInk)
                        .fixedSize(horizontal: false, vertical: true)
                    VStack(alignment: .leading, spacing: PicsewSpacing.xSmall.value) {
                        TextEditor(text: $message)
                            .focused($editorIsFocused)
                            .font(PicsewTypography.body)
                            .foregroundStyle(PicsewPalette.ink)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 120, maxHeight: 180)
                            .padding(PicsewSpacing.xSmall.value)
                            .background(PicsewPalette.background,
                                        in: RoundedRectangle(cornerRadius: PicsewCornerRadius.small.rawValue))
                            .overlay {
                                RoundedRectangle(cornerRadius: PicsewCornerRadius.small.rawValue)
                                    .stroke(PicsewPalette.border, lineWidth: 1)
                            }
                            .accessibilityLabel("Feedback draft")
                            .accessibilityHint("Enter at least ten characters to save a draft.")
                            .accessibilityIdentifier("feedback.message")
                        HStack(alignment: .firstTextBaseline, spacing: PicsewSpacing.xSmall.value) {
                            Text(
                                meetsMinimumLength
                                    ? "Ready to send or save."
                                    : "Enter at least \(FeedbackGitHubIssueBuilder.minimumMessageLength) characters."
                            )
                            .font(PicsewTypography.caption)
                            .foregroundStyle(meetsMinimumLength ? PicsewPalette.success : PicsewPalette.mutedInk)
                            .fixedSize(horizontal: false, vertical: true)
                            Spacer(minLength: 8)
                            Text("\(trimmedCount) / \(FeedbackGitHubIssueBuilder.minimumMessageLength)")
                                .font(PicsewTypography.caption.monospacedDigit())
                                .foregroundStyle(PicsewPalette.mutedInk)
                        }
                        .accessibilityIdentifier("feedback.guidance")
                    }

                    if githubDraft.wasTruncated {
                        Text("Your note is long for a GitHub link. Tap Copy feedback to paste the full text into the issue.")
                            .font(PicsewTypography.caption)
                            .foregroundStyle(PicsewPalette.mutedInk)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("feedback.truncatedNotice")
                    }

                    Link("Send feedback", destination: githubDraft.url)
                        .buttonStyle(PicsewButtonStyle(.primary))
                        .accessibilityLabel("Send feedback on GitHub")
                        .accessibilityIdentifier("feedback.send")

                    Button("Copy feedback") {
                        copyToPasteboard(githubDraft.fullText)
                        showsCopiedConfirmation = true
                    }
                    .buttonStyle(PicsewButtonStyle(.secondary))
                    .disabled(trimmedCount == 0)
                    .accessibilityIdentifier("feedback.copy")

                    if showsCopiedConfirmation {
                        Text("Feedback copied to clipboard.")
                            .font(PicsewTypography.supporting)
                            .foregroundStyle(PicsewPalette.success)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("feedback.copiedConfirmation")
                    }

                    Button("Save draft") {
                        lastFeedbackDraft = trimmedMessage
                        showsConfirmation = true
                    }
                    .buttonStyle(PicsewButtonStyle(.secondary))
                    .disabled(!meetsMinimumLength)
                    .accessibilityIdentifier("feedback.saveDraft")

                    if showsConfirmation {
                        Text("Draft saved on this device.")
                            .font(PicsewTypography.supporting)
                            .foregroundStyle(PicsewPalette.success)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("feedback.confirmation")
                    }
                }
            }
            .accessibilityIdentifier("feedback.placeholder")
            .padding(.bottom, PicsewSpacing.medium.value)
        }
        .toolbar {
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("Done") { editorIsFocused = false }
                    .accessibilityIdentifier("feedback.dismissKeyboard")
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .onAppear { message = lastFeedbackDraft }
        .onChange(of: message) {
            showsConfirmation = false
            showsCopiedConfirmation = false
        }
    }

    private func copyToPasteboard(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #elseif os(macOS)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }
}
