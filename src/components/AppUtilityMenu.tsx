import { useId, useRef } from "react";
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
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type AppUtilityMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenFeedbackPage: () => void;
  onOpenGuide?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
};

export function AppUtilityMenu({
  open,
  onOpenChange,
  onOpenFeedbackPage,
  onOpenGuide,
  theme = "light",
  onToggleTheme,
}: AppUtilityMenuProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const skipCloseAutoFocusRef = useRef(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      skipCloseAutoFocusRef.current = false;
    }
    onOpenChange(nextOpen);
  };

  return (
    <div className="app-utility-anchor">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild aria-controls="app-utility-sheet">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="app-utility-menu-button"
            aria-label={open ? t("app.menu.close") : t("app.menu.open")}
          >
            {open ? (
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            ) : (
              <Menu className="h-4.5 w-4.5" aria-hidden="true" />
            )}
          </Button>
        </PopoverTrigger>

        <PopoverContent
          id="app-utility-sheet"
          className="app-utility-sheet"
          align="end"
          sideOffset={10}
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          onCloseAutoFocus={(event) => {
            if (skipCloseAutoFocusRef.current) {
              skipCloseAutoFocusRef.current = false;
              event.preventDefault();
            }
          }}
        >
          <div className="app-utility-sheet-header">
            <p className="app-utility-sheet-kicker">{t("app.brandTitle")}</p>
            <h2 id={titleId} className="app-utility-sheet-title">
              {t("app.menu.title")}
            </h2>
            <p id={descriptionId} className="app-utility-sheet-description">
              {t("app.menu.description")}
            </p>
          </div>

          <div className="app-utility-sheet-actions">
            {onOpenGuide && (
              <Button
                type="button"
                variant="outline"
                className="app-utility-action"
                onClick={() => {
                  skipCloseAutoFocusRef.current = true;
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
              onClick={() => {
                skipCloseAutoFocusRef.current = true;
                onOpenFeedbackPage();
              }}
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
        </PopoverContent>
      </Popover>
    </div>
  );
}
