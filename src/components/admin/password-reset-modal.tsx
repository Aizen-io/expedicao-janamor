"use client";

import { useEffect, useState } from "react";
import { Copy, Eye, EyeOff, KeyRound, RefreshCw, X } from "lucide-react";
import type { Profile } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

interface PasswordResetModalProps {
  employee: Profile | null;
  busy?: boolean;
  onClose: () => void;
  onSubmit: (employee: Profile, password: string) => Promise<void>;
}

export function PasswordResetModal({
  employee,
  busy = false,
  onClose,
  onSubmit,
}: PasswordResetModalProps) {
  const { language, t } = useLanguage();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!employee) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, employee, onClose]);

  if (!employee) return null;

  function generatePassword() {
    const values = crypto.getRandomValues(new Uint32Array(2));
    setPassword(`Jana-${values[0].toString(36)}-${values[1].toString(36)}!`);
    setError("");
    setCopied(false);
  }

  async function copyPassword() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setError(
        language === "pt"
          ? "Não foi possível copiar a senha."
          : "The password could not be copied.",
      );
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!employee) return;
    if (password.length < 8) {
      setError(
        language === "pt"
          ? "A senha precisa ter pelo menos 8 caracteres."
          : "Password must have at least 8 characters.",
      );
      return;
    }
    setError("");
    await onSubmit(employee, password);
    setPassword("");
    setCopied(false);
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <form
        className="modal confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="password-reset-title"
        onSubmit={handleSubmit}
      >
        <div className="modal-header">
          <div className="confirm-modal-title">
            <span className="confirm-modal-icon primary">
              <KeyRound size={19} />
            </span>
            <div>
              <h2 id="password-reset-title">
                {language === "pt" ? "Alterar senha" : "Reset password"}
              </h2>
              <p className="modal-subtitle">
                {employee.full_name} · {employee.email}
              </p>
            </div>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("cancel")}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <label className="field">
            <span>{language === "pt" ? "Nova senha temporária" : "New temporary password"}</span>
            <div className="password-generate">
              <span className="password-wrap">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setCopied(false);
                    setError("");
                  }}
                  placeholder={language === "pt" ? "Mínimo de 8 caracteres" : "Minimum 8 characters"}
                  minLength={8}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? t("hidePassword") : t("showPassword")}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
              <button type="button" onClick={generatePassword}>
                <RefreshCw size={15} />
                {language === "pt" ? "Gerar" : "Generate"}
              </button>
            </div>
            <small>
              {language === "pt"
                ? "Compartilhe esta senha temporária com o funcionário com segurança."
                : "Share this temporary password securely with the employee."}
            </small>
          </label>

          {password && (
            <button className="copy-password" type="button" onClick={() => void copyPassword()}>
              <Copy size={14} />
              {copied
                ? language === "pt"
                  ? "Senha copiada!"
                  : "Password copied!"
                : language === "pt"
                  ? "Copiar senha"
                  : "Copy password"}
            </button>
          )}

          {error && <div className="form-error">{error}</div>}
        </div>

        <div className="modal-footer confirm-modal-footer">
          <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>
            {t("cancel")}
          </button>
          <button
            className="primary-button"
            type="submit"
            disabled={busy || password.length < 8}
          >
            {busy ? t("saving") : t("save")}
          </button>
        </div>
      </form>
    </div>
  );
}
