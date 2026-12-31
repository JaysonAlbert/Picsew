import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";

import en from "./locales/en.json";
import zh from "./locales/zh.json";

export function resolveDocumentLanguage(language?: string | null): "en" | "zh" {
  const normalized = (language ?? "").trim().toLowerCase();
  if (
    normalized === "zh" ||
    normalized.startsWith("zh-") ||
    normalized.startsWith("zh_")
  ) {
    return "zh";
  }
  return "en";
}

export function syncDocumentLanguage(language?: string | null): "en" | "zh" {
  const resolved = resolveDocumentLanguage(language);
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = resolved;
  }
  return resolved;
}

i18n.on("languageChanged", (lng) => {
  syncDocumentLanguage(i18n.resolvedLanguage ?? lng);
});

void i18n
  // detect user language
  // learn more: https://github.com/i18next/i18next-browser-languagedetector
  .use(LanguageDetector)
  // pass the i18n instance to react-i18next.
  .use(initReactI18next)
  // init i18next
  // for all options read: https://www.i18next.com/overview/configuration-options
  .init({
    debug: true,
    fallbackLng: "en",
    interpolation: {
      escapeValue: false, // not needed for react as it escapes by default
    },
    resources: {
      en: {
        translation: en,
      },
      zh: {
        translation: zh,
      },
    },
  })
  .then(() => {
    syncDocumentLanguage(i18n.resolvedLanguage ?? i18n.language);
  });

export default i18n;
