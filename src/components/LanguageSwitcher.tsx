import type { ReactNode } from "react";
import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";

interface LanguageSwitcherProps {
  className?: string;
  showLabel?: boolean;
  icon?: ReactNode;
  onSelect?: () => void;
}

export function LanguageSwitcher({
  className = "",
  showLabel = false,
  icon,
  onSelect,
}: LanguageSwitcherProps) {
  const { i18n } = useTranslation();
  const currentLanguage = i18n?.resolvedLanguage ?? i18n?.language ?? "";
  const isChinese = currentLanguage.toLowerCase().startsWith("zh");
  const targetLang = isChinese ? "en" : "zh";

  const toggleLanguage = () => {
    void i18n?.changeLanguage?.(targetLang);
    onSelect?.();
  };

  const title = targetLang === "en" ? "Switch to English" : "切换到中文";
  const label = targetLang === "en" ? "English" : "中文";

  return (
    <Button
      type="button"
      variant={showLabel ? "outline" : "ghost"}
      size={showLabel ? "default" : "icon"}
      className={className}
      onClick={toggleLanguage}
      title={title}
    >
      {icon ?? <Languages className="h-5 w-5" />}
      {showLabel ? (
        <span lang={targetLang}>{label}</span>
      ) : (
        <span className="sr-only" lang={targetLang}>
          {title}
        </span>
      )}
    </Button>
  );
}
