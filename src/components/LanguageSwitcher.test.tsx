import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LanguageSwitcher } from "./LanguageSwitcher";

const mockI18n = {
  language: "en",
  resolvedLanguage: "en" as string | undefined,
  changeLanguage: vi.fn(),
};

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: mockI18n,
  }),
}));

describe("LanguageSwitcher", () => {
  it("tags visible and sr-only labels with lang=zh when active language is English", () => {
    mockI18n.language = "en-US";
    mockI18n.resolvedLanguage = "en";

    const labeledMarkup = renderToStaticMarkup(<LanguageSwitcher showLabel />);
    expect(labeledMarkup).toContain('title="切换到中文"');
    expect(labeledMarkup).toContain('<span lang="zh">中文</span>');

    const iconOnlyMarkup = renderToStaticMarkup(<LanguageSwitcher />);
    expect(iconOnlyMarkup).toContain('title="切换到中文"');
    expect(iconOnlyMarkup).toContain(
      '<span class="sr-only" lang="zh">切换到中文</span>',
    );
  });

  it("tags visible and sr-only labels with lang=en when active language is Chinese", () => {
    mockI18n.language = "zh-CN";
    mockI18n.resolvedLanguage = "zh";

    const labeledMarkup = renderToStaticMarkup(<LanguageSwitcher showLabel />);
    expect(labeledMarkup).toContain('title="Switch to English"');
    expect(labeledMarkup).toContain('<span lang="en">English</span>');

    const iconOnlyMarkup = renderToStaticMarkup(<LanguageSwitcher />);
    expect(iconOnlyMarkup).toContain('title="Switch to English"');
    expect(iconOnlyMarkup).toContain(
      '<span class="sr-only" lang="en">Switch to English</span>',
    );
  });

  it("falls back to lang=zh target when active language is unsupported", () => {
    mockI18n.language = "fr-FR";
    mockI18n.resolvedLanguage = "en";

    const labeledMarkup = renderToStaticMarkup(<LanguageSwitcher showLabel />);
    expect(labeledMarkup).toContain('title="切换到中文"');
    expect(labeledMarkup).toContain('<span lang="zh">中文</span>');
  });

  it("falls back to i18n.language when resolvedLanguage is undefined", () => {
    mockI18n.language = "zh-CN";
    mockI18n.resolvedLanguage = undefined;

    const iconOnlyMarkup = renderToStaticMarkup(<LanguageSwitcher />);
    expect(iconOnlyMarkup).toContain('title="Switch to English"');
    expect(iconOnlyMarkup).toContain(
      '<span class="sr-only" lang="en">Switch to English</span>',
    );
  });
});
