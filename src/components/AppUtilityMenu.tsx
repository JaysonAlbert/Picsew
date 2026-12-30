import { useEffect } from "react";
import {
  Globe2,
  HelpCircle,
  Menu,
  MessageSquareMore,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "../lib/theme";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { Button } from "./ui/button";

type AppUtilityMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenFeedbackPage: () => void;
  onOpenGuide?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  disabled?: boolean;
};

export function AppUtilityMenu({
  open,
  onOpenChange,
  onOpenFeedbackPage,
  onOpenGuide,
  theme = "light",
  onToggleTheme,
  disabled = false,
}: AppUtilityMenuProps) {
  const { t } = useTranslation();
  const isOpen = open && !disabled;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChange(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onOpenChange]);

  return (
    <div className="app-utility-anchor">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="app-utility-menu-button"
        disabled={disabled}
        aria-expanded={isOpen}
        aria-controls="app-utility-sheet"
        aria-label={disabled ? t("app.menu.locked") : t("app.menu.open")}
        title={disabled ? t("app.menu.lockedTitle") : undefined}
        onClick={() => {
          if (!disabled) {
            onOpenChange(!open);
          }
        }}
      >
        {isOpen ? (
          <X className="h-4.5 w-4.5" aria-hidden="true" />
        ) : (
          <Menu className="h-4.5 w-4.5" aria-hidden="true" />
        )}
      </Button>

      {isOpen && (
        <>
          <div
            className="app-utility-sheet-overlay"
            aria-hidden="true"
            onClick={() => onOpenChange(false)}
          />
          <div
            id="app-utility-sheet"
            className="app-utility-sheet"
            role="menu"
            aria-label={t("app.menu.title")}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="app-utility-sheet-header">
              <p className="app-utility-sheet-kicker">{t("app.brandTitle")}</p>
              <h2 className="app-utility-sheet-title">{t("app.menu.title")}</h2>
              <p className="app-utility-sheet-description">
                {t("app.menu.description")}
              </p>
            </div>

            <div className="app-utility-sheet-actions">
              {onOpenGuide && (
                <Button
                  type="button"
                  variant="outline"
                  className="app-utility-action"
                  disabled={disabled}
                  onClick={() => {
                    onOpenChange(false);
                    onOpenGuide();
                  }}
                >
                  <HelpCircle className="h-4.5 w-4.5" aria-hidden="true" />
                  <span>{t("app.menu.guide")}</span>
                </Button>
              )}
              {onToggleTheme && (
                <Button
                  type="button"
                  variant="outline"
                  className="app-utility-action"
                  onClick={() => {
                    onToggleTheme();
                    onOpenChange(false);
                  }}
                >
                  {theme === "dark" ? (
                    <Sun className="h-4.5 w-4.5" aria-hidden="true" />
                  ) : (
                    <Moon className="h-4.5 w-4.5" aria-hidden="true" />
                  )}
                  <span>
                    {theme === "dark"
                      ? t("app.theme.light")
                      : t("app.theme.dark")}
                  </span>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="app-utility-action"
                disabled={disabled}
                onClick={onOpenFeedbackPage}
              >
                <MessageSquareMore className="h-4.5 w-4.5" aria-hidden="true" />
                <span>{t("feedback.trigger")}</span>
              </Button>
              <LanguageSwitcher
                className="app-utility-action"
                icon={<Globe2 className="h-4.5 w-4.5" aria-hidden="true" />}
                showLabel
                onSelect={() => onOpenChange(false)}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
