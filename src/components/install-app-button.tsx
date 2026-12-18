"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { useLanguage } from "@/providers/language-provider";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const { language } = useLanguage();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches
      || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua);

    const initTimer = window.setTimeout(() => {
      setIsStandalone(standalone);
      setIsIos(iosDevice);
    }, 0);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  if (isStandalone) return null;
  if (!deferredPrompt && !isIos) return null;

  async function handleClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    if (isIos) {
      setShowIosGuide(true);
    }
  }

  return (
    <>
      <button
        type="button"
        className={compact ? "icon-button" : "secondary-button install-app-btn"}
        onClick={() => void handleClick()}
        title={language === "pt" ? "Instalar app Expedição" : "Install Expedição app"}
        aria-label={language === "pt" ? "Instalar app Expedição" : "Install Expedição app"}
      >
        <Download size={16} />
        {!compact && (
          <span>{language === "pt" ? "Instalar app Expedição" : "Install Expedição app"}</span>
        )}
      </button>

      {showIosGuide && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowIosGuide(false);
          }}
        >
          <div className="modal confirm-modal" role="dialog" aria-modal="true">
            <div className="modal-header">
              <div className="confirm-modal-title">
                <span className="confirm-modal-icon primary"><Share size={18} /></span>
                <h2>{language === "pt" ? "Instalar no iPhone / iPad" : "Install on iPhone / iPad"}</h2>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <ol className="ios-install-steps">
                <li>
                  {language === "pt"
                    ? "Toque no ícone de Compartilhar (quadrado com seta para cima) na barra do Safari."
                    : "Tap the Share icon (square with arrow pointing up) in Safari's toolbar."}
                </li>
                <li>
                  {language === "pt"
                    ? 'Role para baixo e toque em "Adicionar à Tela de Início".'
                    : 'Scroll down and tap "Add to Home Screen".'}
                </li>
                <li>
                  {language === "pt"
                    ? 'Confirme o nome "Expedição" e toque em Adicionar.'
                    : 'Confirm the name "Expedição" and tap Add.'}
                </li>
              </ol>
            </div>
            <div className="modal-footer confirm-modal-footer">
              <button className="primary-button" type="button" onClick={() => setShowIosGuide(false)}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
