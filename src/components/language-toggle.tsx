"use client";

import { Languages } from "lucide-react";
import { useLanguage } from "@/providers/language-provider";

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage } = useLanguage();

  return (
    <button
      className={compact ? "language-toggle compact" : "language-toggle"}
      type="button"
      onClick={() => setLanguage(language === "pt" ? "en" : "pt")}
      aria-label={language === "pt" ? "Switch to English" : "Mudar para português"}
    >
      <Languages size={17} />
      <span>{language === "pt" ? "PT" : "EN"}</span>
    </button>
  );
}
