export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "picsew:theme-preference:v1";

export function getStoredTheme(): ThemeMode | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function getSystemTheme(): ThemeMode {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }

  return "light";
}

export function getResolvedTheme(): ThemeMode {
  return getStoredTheme() ?? getSystemTheme();
}

export function applyThemePreference(theme: ThemeMode | null): void {
  if (typeof document === "undefined") {
    return;
  }

  const root = document.documentElement;
  if (theme) {
    root.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write failures in restricted browsing contexts.
    }
  } else {
    delete root.dataset.theme;
  }
}
