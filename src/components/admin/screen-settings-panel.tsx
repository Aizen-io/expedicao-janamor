"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  MonitorUp,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  retentionDayOptions,
  warningMinuteOptions,
  type RetentionDays,
  type StoreScreenAdminSettings,
  type WarningMinutes,
} from "@/lib/screen-settings";
import { supabase } from "@/lib/supabase/client";
import { useLanguage } from "@/providers/language-provider";

export function ScreenSettingsPanel() {
  const { language, t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [savingDisplay, setSavingDisplay] = useState(false);
  const [savingPasscode, setSavingPasscode] = useState(false);
  const [cleaningProofs, setCleaningProofs] = useState(false);
  const [settings, setSettings] = useState<StoreScreenAdminSettings>({
    warningMinutes: 30,
    showNotes: false,
    screenTitle: "",
    requireProofForShipping: false,
    proofRetentionDays: 180,
    hasCustomPasscode: false,
    hasEnvPasscode: false,
    tableReady: true,
  });

  const [warningMinutes, setWarningMinutes] = useState<WarningMinutes>(30);
  const [showNotes, setShowNotes] = useState(false);
  const [screenTitle, setScreenTitle] = useState("");
  const [requireProofForShipping, setRequireProofForShipping] = useState(false);
  const [proofRetentionDays, setProofRetentionDays] = useState<RetentionDays>(180);

  const [newPasscode, setNewPasscode] = useState("");
  const [confirmPasscode, setConfirmPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);

  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const adminFetch = useCallback(async (url: string, init?: RequestInit) => {
    const doRequest = async (token?: string) =>
      fetch(url, {
        ...init,
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...init?.headers,
        },
      });

    const { data } = await supabase!.auth.getSession();
    const response = await doRequest(data.session?.access_token);
    if (response.status !== 401) return response;

    const { data: refreshed } = await supabase!.auth.refreshSession();
    return doRequest(refreshed.session?.access_token);
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const response = await adminFetch("/api/admin/screen-settings");
      const result = (await response.json()) as StoreScreenAdminSettings & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to load settings.");
      setSettings(result);
      setWarningMinutes(result.warningMinutes);
      setShowNotes(result.showNotes);
      setScreenTitle(result.screenTitle);
      setRequireProofForShipping(result.requireProofForShipping);
      setProofRetentionDays(result.proofRetentionDays);
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Unable to load settings.",
      });
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSettings(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSettings]);

  async function saveDisplaySettings(event: React.FormEvent) {
    event.preventDefault();
    setSavingDisplay(true);
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/screen-settings", {
        method: "PATCH",
        body: JSON.stringify({
          warningMinutes,
          showNotes,
          screenTitle,
          requireProofForShipping,
          proofRetentionDays,
        }),
      });
      const result = (await response.json()) as StoreScreenAdminSettings & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to save settings.");
      setSettings(result);
      setNotice({
        kind: "success",
        text:
          language === "pt"
            ? "Configurações do painel salvas com sucesso."
            : "Store screen settings saved successfully.",
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Unable to save settings.",
      });
    } finally {
      setSavingDisplay(false);
    }
  }

  async function savePasscode(event: React.FormEvent) {
    event.preventDefault();
    const clean = newPasscode.trim();
    if (clean.length < 4 || clean.length > 32) {
      setNotice({
        kind: "error",
        text:
          language === "pt"
            ? "A senha do painel precisa ter entre 4 e 32 caracteres."
            : "Passcode must be between 4 and 32 characters.",
      });
      return;
    }
    if (clean !== confirmPasscode.trim()) {
      setNotice({
        kind: "error",
        text:
          language === "pt"
            ? "As senhas não coincidem."
            : "Passcodes do not match.",
      });
      return;
    }

    setSavingPasscode(true);
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/screen-settings", {
        method: "PATCH",
        body: JSON.stringify({ passcode: clean }),
      });
      const result = (await response.json()) as StoreScreenAdminSettings & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to update passcode.");
      setSettings(result);
      setNewPasscode("");
      setConfirmPasscode("");
      setNotice({
        kind: "success",
        text:
          language === "pt"
            ? "Senha do painel atualizada com segurança."
            : "Store screen passcode updated securely.",
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Unable to update passcode.",
      });
    } finally {
      setSavingPasscode(false);
    }
  }

  async function clearCustomPasscode() {
    setSavingPasscode(true);
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/screen-settings", {
        method: "PATCH",
        body: JSON.stringify({ clearPasscode: true }),
      });
      const result = (await response.json()) as StoreScreenAdminSettings & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Unable to reset passcode.");
      setSettings(result);
      setNotice({
        kind: "success",
        text:
          language === "pt"
            ? "Senha personalizada removida. Usando a senha padrão do servidor."
            : "Custom passcode cleared. Using the server environment passcode.",
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Unable to reset passcode.",
      });
    } finally {
      setSavingPasscode(false);
    }
  }

  async function runProofCleanup() {
    setCleaningProofs(true);
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/proof-cleanup", { method: "POST" });
      const result = (await response.json()) as { cleanedCount?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Cleanup failed.");
      const count = result.cleanedCount ?? 0;
      setNotice({
        kind: "success",
        text:
          language === "pt"
            ? count === 0
              ? "Nenhuma foto expirada encontrada para limpar."
              : `${count} ${count === 1 ? "foto antiga removida" : "fotos antigas removidas"} do armazenamento.`
            : count === 0
              ? "No expired proof photos found to clean up."
              : `${count} expired proof ${count === 1 ? "photo removed" : "photos removed"} from storage.`,
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Cleanup failed.",
      });
    } finally {
      setCleaningProofs(false);
    }
  }

  if (loading) {
    return (
      <div className="admin-module-grid" aria-busy="true" aria-label={t("loading")}>
        {[0, 1].map((i) => (
          <div className="panel admin-create-card skeleton-card" key={i}>
            <div className="skeleton-line" style={{ width: "55%", height: 18 }} />
            <div className="skeleton-line" style={{ width: "80%", height: 13, marginTop: 8 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 44, marginTop: 22 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 44, marginTop: 14 }} />
            <div className="skeleton-line" style={{ width: "100%", height: 44, marginTop: 20 }} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="admin-module-grid screen-settings-grid">
      {!settings.tableReady && (
        <div className="admin-notice error admin-module-notice" role="alert">
          <AlertCircle size={18} />
          <span>
            {language === "pt"
              ? "Execute a migration supabase/migrations/007_store_screen_settings.sql no Supabase SQL Editor para salvar alterações."
              : "Run supabase/migrations/007_store_screen_settings.sql in the Supabase SQL Editor to persist changes."}
          </span>
        </div>
      )}

      {notice && (
        <div
          className={`admin-notice admin-module-notice ${notice.kind}`}
          role={notice.kind === "error" ? "alert" : "status"}
        >
          {notice.kind === "success" ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
          <span>{notice.text}</span>
        </div>
      )}

      <form className="panel admin-create-card" onSubmit={savePasscode}>
        <div className="panel-title">
          <span className="title-icon"><Lock size={20} /></span>
          <div>
            <h2>{language === "pt" ? "Senha de saída do painel" : "Store screen exit passcode"}</h2>
            <p>
              {language === "pt"
                ? "Protege o touchscreen da loja contra acesso não autorizado à administração."
                : "Protects the store touchscreen from unauthorized access to admin pages."}
            </p>
          </div>
        </div>

        <div className="passcode-status-card">
          <span className={`role-badge ${settings.hasCustomPasscode || settings.hasEnvPasscode ? "admin" : "employee"}`}>
            <ShieldCheck size={14} />
            {settings.hasCustomPasscode
              ? language === "pt" ? "Senha personalizada ativa" : "Custom passcode active"
              : settings.hasEnvPasscode
                ? language === "pt" ? "Usando senha padrão (.env.local)" : "Using default (.env.local)"
                : language === "pt" ? "Nenhuma senha configurada" : "No passcode configured"}
          </span>
          <small>
            {language === "pt"
              ? "Armazenada com hash criptográfico no servidor. Nunca exposta ao navegador."
              : "Stored with cryptographic hashing on the server. Never exposed to the browser."}
          </small>
        </div>

        <label className="field">
          <span>{language === "pt" ? "Nova senha ou PIN" : "New passcode or PIN"}</span>
          <span className="password-wrap">
            <input
              type={showPasscode ? "text" : "password"}
              value={newPasscode}
              onChange={(event) => setNewPasscode(event.target.value)}
              placeholder={language === "pt" ? "4 a 32 caracteres (ex.: 4820)" : "4 to 32 characters (e.g. 4820)"}
              minLength={4}
              maxLength={32}
              autoComplete="new-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPasscode((value) => !value)}
              aria-label={showPasscode ? t("hidePassword") : t("showPassword")}
            >
              {showPasscode ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </label>

        <label className="field">
          <span>{language === "pt" ? "Confirmar nova senha" : "Confirm new passcode"}</span>
          <input
            type={showPasscode ? "text" : "password"}
            value={confirmPasscode}
            onChange={(event) => setConfirmPasscode(event.target.value)}
            placeholder="••••"
            minLength={4}
            maxLength={32}
            autoComplete="new-password"
            required
          />
        </label>

        <div className="settings-button-stack">
          <button
            className="primary-button"
            type="submit"
            disabled={savingPasscode || !settings.tableReady}
          >
            <Save size={16} />
            {savingPasscode
              ? t("saving")
              : language === "pt"
                ? "Salvar senha do painel"
                : "Save screen passcode"}
          </button>

          {settings.hasCustomPasscode && settings.hasEnvPasscode && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => void clearCustomPasscode()}
              disabled={savingPasscode}
            >
              <RotateCcw size={15} />
              {language === "pt" ? "Voltar para senha padrão (.env)" : "Revert to server default (.env)"}
            </button>
          )}
        </div>
      </form>

      <form className="panel employee-list-panel" onSubmit={saveDisplaySettings}>
        <div className="module-heading settings-heading-row">
          <div>
            <span className="title-icon"><MonitorUp size={20} /></span>
            <div>
              <h2>{language === "pt" ? "Exibição e alertas da tela" : "Display & alert preferences"}</h2>
              <p>
                {language === "pt"
                  ? "Ajuste como a fila aparece na TV ou monitor da loja."
                  : "Control how the live queue renders on the store TV or wall screen."}
              </p>
            </div>
          </div>
          <Link className="secondary-button compact-action" href="/painel" target="_blank" rel="noreferrer">
            <ExternalLink size={15} />
            <span>{language === "pt" ? "Abrir painel" : "Open screen"}</span>
          </Link>
        </div>

        <fieldset className="field-group settings-first-group">
          <legend>
            {language === "pt"
              ? "Tempo de aviso antes do prazo (amarelo)"
              : "Due-soon warning threshold (amber)"}
          </legend>
          <div className="segmented warning-threshold-grid">
            {warningMinuteOptions.map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={warningMinutes === minutes ? "selected" : ""}
                onClick={() => setWarningMinutes(minutes)}
              >
                {minutes} min
              </button>
            ))}
          </div>
          <small className="settings-help">
            {language === "pt"
              ? `Pedidos com menos de ${warningMinutes} minutos para entrega entram em destaque e disparam o alerta sonoro.`
              : `Orders within ${warningMinutes} minutes of deadline highlight in amber and trigger the sound alert.`}
          </small>
        </fieldset>

        <label className="field settings-field-gap">
          <span className="field-label-row">
            <span>{language === "pt" ? "Título personalizado do painel" : "Custom store screen title"}</span>
            <em>{t("optional")}</em>
          </span>
          <input
            value={screenTitle}
            onChange={(event) => setScreenTitle(event.target.value)}
            maxLength={60}
            placeholder={t("liveTitle")}
          />
        </label>

        <label className="settings-toggle-row">
          <div>
            <strong>
              {language === "pt" ? "Mostrar observações nos cards da TV" : "Show order notes on TV cards"}
            </strong>
            <small>
              {language === "pt"
                ? "Exibe observações importantes (ex.: instruções de embalagem) diretamente nos cards do /painel."
                : "Displays important order notes directly on /painel queue cards."}
            </small>
          </div>
          <input
            type="checkbox"
            checked={showNotes}
            onChange={(event) => setShowNotes(event.target.checked)}
          />
        </label>

        <label className="settings-toggle-row">
          <div>
            <strong>
              {language === "pt"
                ? "Exigir aviso de comprovante para Ônibus e Transportadora"
                : "Require proof warning for Bus & Carrier orders"}
            </strong>
            <small>
              {language === "pt"
                ? "Pede confirmação extra antes de concluir pedidos de ônibus ou transportadora sem foto de comprovante."
                : "Prompts for extra confirmation before completing bus or carrier orders without a proof photo."}
            </small>
          </div>
          <input
            type="checkbox"
            checked={requireProofForShipping}
            onChange={(event) => setRequireProofForShipping(event.target.checked)}
          />
        </label>

        <div className="settings-retention-box">
          <label className="field">
            <span>{language === "pt" ? "Retenção de fotos de comprovante" : "Proof photo storage retention"}</span>
            <select
              value={proofRetentionDays}
              onChange={(event) => setProofRetentionDays(Number(event.target.value) as RetentionDays)}
            >
              {retentionDayOptions.map((days) => (
                <option key={days} value={days}>
                  {days === 0
                    ? language === "pt" ? "Manter sempre (nunca apagar)" : "Keep forever (never delete)"
                    : language === "pt" ? `Manter por ${days} dias` : `Keep for ${days} days`}
                </option>
              ))}
            </select>
            <small>
              {language === "pt"
                ? "Remove arquivos antigos do Supabase Storage mantendo o histórico dos pedidos intacto."
                : "Deletes expired WebP files from Supabase Storage while keeping order history intact."}
            </small>
          </label>
          {proofRetentionDays > 0 && (
            <button
              className="secondary-button compact-action"
              type="button"
              onClick={() => void runProofCleanup()}
              disabled={cleaningProofs || !settings.tableReady}
            >
              <Trash2 size={15} />
              <span>
                {cleaningProofs
                  ? language === "pt" ? "Limpando..." : "Cleaning..."
                  : language === "pt" ? "Limpar fotos expiradas" : "Clean expired photos"}
              </span>
            </button>
          )}
        </div>

        <div className="settings-save-row">
          <button
            className="primary-button"
            type="submit"
            disabled={savingDisplay || !settings.tableReady}
          >
            <Save size={16} />
            {savingDisplay ? t("saving") : t("save")}
          </button>
        </div>
      </form>
    </div>
  );
}
