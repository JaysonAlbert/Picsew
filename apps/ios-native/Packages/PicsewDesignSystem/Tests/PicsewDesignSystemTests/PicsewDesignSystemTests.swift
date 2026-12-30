import Testing

@testable import PicsewDesignSystem

@Test("design system exposes stable spacing and surface tokens")
func spacingAndSurfaceTokens() {
    #expect(PicsewSpacing.medium.rawValue == 16)
    #expect(PicsewCornerRadius.card.rawValue == 24)
    #expect(PicsewSurfaceStyle.primaryStage.backgroundOpacity > 0.9)
    #expect(PicsewSurfaceStyle.primaryStage.cornerRadius == PicsewCornerRadius.stage.rawValue)
    #expect(PicsewSurfaceStyle.floatingTray.cornerRadius == PicsewCornerRadius.tray.rawValue)
    #expect(PicsewSurfaceStyle.floatingTray.borderOpacity > PicsewSurfaceStyle.primaryStage.borderOpacity)
}

@Test("design system exposes semantic error palette tokens")
func semanticErrorTokensExist() {
    let errorColor = PicsewPalette.error
    let errorSubtleColor = PicsewPalette.errorSubtle
    #expect(errorColor != errorSubtleColor)
}
