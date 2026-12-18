"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Lock, X } from "lucide-react";
import { useLanguage } from "@/providers/language-provider";

interface ScreenUnlockModalProps {
  open: boolean;
  onClose: () => void;
  onUnlocked: () => void;
}

export function ScreenUnlockModal({
  open,
  onClose,
  onUnlocked,
}: ScreenUnlockModalProps) {
  const { language, t } = useLanguage();
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !submitting) handleClose();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, submitting]);

  function handleClose() {
    setPasscode("");
    setError("");
    setShowPasscode(false);
    onClose();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passcode.trim() || submitting) return;

    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/screen/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });

      if (response.ok) {
        setPasscode("");
        setShowPasscode(false);
        onUnlocked();
        return;
      }

      const result = (await response.json().catch(() => null)) as {
        error?: string;
        retryAfterSeconds?: number;
        attemptsRemaining?: number;
      } | null;
      if (result?.error === "RATE_LIMITED") {
        const seconds = result.retryAfterSeconds ?? 60;
        setError(
          language === "pt"
            ? `Muitas tentativas incorretas. Aguarde ${seconds}s para tentar novamente.`
            : `Too many failed attempts. Please wait ${seconds}s before trying again.`,
        );
        setPasscode("");
      } else if (result?.error === "STORE_SCREEN_PASSCODE_MISSING") {
        setError(
          language === "pt"
            ? "Defina STORE_SCREEN_PASSCODE no arquivo .env.local e reinicie o servidor."
            : "Set STORE_SCREEN_PASSCODE in .env.local and restart the server.",
        );
      } else {
        setError(language === "pt" ? "Senha do painel incorreta." : "Incorrect store screen passcode.");
        setPasscode("");
        inputRef.current?.focus();
      }
    } catch {
      setError(
        language === "pt"
          ? "Não foi possível validar a senha. Tente novamente."
          : "Could not verify the passcode. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) handleClose();
      }}
    >
      <form
        className="modal confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="screen-unlock-title"
        onSubmit={handleSubmit}
      >
        <div className="modal-header">
          <div className="confirm-modal-title">
            <span className="confirm-modal-icon primary">
              <Lock size={19} />
            </span>
            <div>
              <h2 id="screen-unlock-title">
                {language === "pt" ? "Sair do painel da loja" : "Exit store screen"}
              </h2>
              <p className="modal-subtitle">
                {language === "pt"
                  ? "Digite a senha do painel para acessar o sistema."
                  : "Enter the store screen passcode to leave this screen."}
              </p>
            </div>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label={t("cancel")}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <label className="field">
            <span>{language === "pt" ? "Senha do painel" : "Screen passcode"}</span>
            <span className="password-wrap">
              <input
                ref={inputRef}
                type={showPasscode ? "text" : "password"}
                value={passcode}
                onChange={(event) => {
                  setPasscode(event.target.value);
                  if (error) setError("");
                }}
                placeholder="••••"
                autoComplete="off"
                required
              />
              <button
                type="button"
                onClick={() => setShowPasscode((value) => !value)}
                aria-label={showPasscode ? t("hidePassword") : t("showPassword")}
              >
                {showPasscode ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
        </div>

        <div className="modal-footer confirm-modal-footer">
          <button className="secondary-button" type="button" onClick={handleClose} disabled={submitting}>
            {t("cancel")}
          </button>
          <button
            className="primary-button"
            type="submit"
            disabled={submitting || passcode.trim().length === 0}
          >
            {submitting
              ? language === "pt"
                ? "Verificando..."
                : "Checking..."
              : language === "pt"
                ? "Desbloquear"
                : "Unlock"}
          </button>
        </div>
      </form>
    </div>
  );
}
