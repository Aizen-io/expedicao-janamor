"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { copy, type CopyKey } from "@/lib/i18n";
import type { Language } from "@/lib/types";

interface LanguageContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: CopyKey) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>("pt");

  useEffect(() => {
    const saved = window.localStorage.getItem("expedicao-language");
    // The server starts in Portuguese; the saved browser preference is restored after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved === "pt" || saved === "en") setLanguageState(saved);
  }, []);

  function setLanguage(value: Language) {
    setLanguageState(value);
    window.localStorage.setItem("expedicao-language", value);
  }

  const value = useMemo(
    () => ({ language, setLanguage, t: (key: CopyKey) => copy[language][key] }),
    [language],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used inside LanguageProvider");
  return context;
}
