import { afterEach, describe, expect, it, vi } from "vitest";

describe("i18n document language sync", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("syncs document.documentElement.lang on initialization from detected locale", async () => {
    const documentElement = { lang: "en" };
    const localStorageMock = {
      getItem: (key: string) => (key === "i18nextLng" ? "zh-CN" : null),
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    vi.stubGlobal("document", { documentElement, cookie: "" });
    vi.stubGlobal("localStorage", localStorageMock);
    vi.stubGlobal("window", {
      localStorage: localStorageMock,
      location: { search: "", pathname: "/" },
      navigator: { languages: ["zh-CN"], language: "zh-CN" },
    });

    await import("./i18n");
    await Promise.resolve();

    expect(documentElement.lang).toBe("zh");
  });

  it("normalizes supported, regional, and unsupported locales to en or zh", async () => {
    const { resolveDocumentLanguage } = await import("./i18n");

    expect(resolveDocumentLanguage("en")).toBe("en");
    expect(resolveDocumentLanguage("en-US")).toBe("en");
    expect(resolveDocumentLanguage("zh")).toBe("zh");
    expect(resolveDocumentLanguage("zh-CN")).toBe("zh");
    expect(resolveDocumentLanguage("zh-Hans-SG")).toBe("zh");
    expect(resolveDocumentLanguage("zh_TW")).toBe("zh");
    expect(resolveDocumentLanguage("fr-FR")).toBe("en");
    expect(resolveDocumentLanguage("")).toBe("en");
    expect(resolveDocumentLanguage(undefined)).toBe("en");
  });

  it("skips DOM updates safely when document is undefined", async () => {
    const { syncDocumentLanguage } = await import("./i18n");

    expect(typeof document).toBe("undefined");
    expect(() => syncDocumentLanguage("zh")).not.toThrow();
    expect(syncDocumentLanguage("zh")).toBe("zh");
    expect(syncDocumentLanguage("fr-FR")).toBe("en");
  });

  it("updates document.documentElement.lang on languageChanged and fallback locales", async () => {
    const { default: i18n } = await import("./i18n");
    const documentElement = { lang: "en" };
    const localStorageMock = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    };
    vi.stubGlobal("document", { documentElement, cookie: "" });
    vi.stubGlobal("window", { localStorage: localStorageMock });

    await i18n.changeLanguage("zh");
    expect(documentElement.lang).toBe("zh");

    await i18n.changeLanguage("en");
    expect(documentElement.lang).toBe("en");

    await i18n.changeLanguage("zh-CN");
    expect(documentElement.lang).toBe("zh");

    await i18n.changeLanguage("fr-FR");
    expect(documentElement.lang).toBe("en");

    await i18n.changeLanguage("en-US");
    expect(documentElement.lang).toBe("en");
  });
});
