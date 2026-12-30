import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AppUtilityMenu } from "./AppUtilityMenu";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: {
      language: "en",
      resolvedLanguage: "en",
      changeLanguage: () => undefined,
    },
  }),
}));

describe("AppUtilityMenu", () => {
  it("renders the compact utility button and sheet content when open", () => {
    const markup = renderToStaticMarkup(
      <AppUtilityMenu
        open
        onOpenChange={() => undefined}
        onOpenFeedbackPage={() => undefined}
      />,
    );

    expect(markup).toContain("app.menu.open");
    expect(markup).toContain("app.menu.title");
    expect(markup).toContain("feedback.trigger");
  });

  it("locks the menu trigger and hides the sheet when disabled", () => {
    const markup = renderToStaticMarkup(
      <AppUtilityMenu
        open
        disabled
        onOpenChange={() => undefined}
        onOpenFeedbackPage={() => undefined}
        onOpenGuide={() => undefined}
      />,
    );

    expect(markup).toContain('disabled=""');
    expect(markup).toContain("app.menu.locked");
    expect(markup).not.toContain('id="app-utility-sheet"');
    expect(markup).not.toContain('role="menu"');
    expect(markup).not.toContain("feedback.trigger");
  });
});
