import type { ReactNode } from "react";
import type * as PopoverPrimitive from "@radix-ui/react-popover";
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

vi.mock("@radix-ui/react-popover", async () => {
  const actual = await vi.importActual<typeof PopoverPrimitive>(
    "@radix-ui/react-popover",
  );
  return {
    ...actual,
    Portal: ({ children }: { children: ReactNode }) => children,
  };
});

describe("AppUtilityMenu", () => {
  it("renders collapsed trigger state with open label when closed", () => {
    const markup = renderToStaticMarkup(
      <AppUtilityMenu
        open={false}
        onOpenChange={() => undefined}
        onOpenFeedbackPage={() => undefined}
      />,
    );

    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-controls="app-utility-sheet"');
    expect(markup).toContain('aria-label="app.menu.open"');
    expect(markup).not.toContain('id="app-utility-sheet"');
  });

  it("renders the Radix Popover dialog sheet with accessible relationships when open", () => {
    const markup = renderToStaticMarkup(
      <AppUtilityMenu
        open
        onOpenChange={() => undefined}
        onOpenFeedbackPage={() => undefined}
        onOpenGuide={() => undefined}
      />,
    );

    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain('aria-controls="app-utility-sheet"');
    expect(markup).toContain('aria-label="app.menu.close"');
    expect(markup).toContain('id="app-utility-sheet"');
    expect(markup).toContain('role="dialog"');
    expect(markup).not.toContain('role="menu"');
    expect(markup).toContain("app.menu.title");
    expect(markup).toContain("app.menu.description");
    expect(markup).toContain("app.menu.guide");
    expect(markup).toContain("feedback.trigger");

    const labelledBy = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    const describedBy = markup.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(markup).toContain(`<h2 id="${labelledBy}"`);
    expect(markup).toContain(`<p id="${describedBy}"`);
  });
});
