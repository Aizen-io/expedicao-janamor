"use client";

import { useState } from "react";
import { AlertTriangle, CircleAlert, Info, Megaphone, Power, Send, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAlerts } from "@/hooks/use-alerts";
import { useNow } from "@/hooks/use-now";
import { formatDateTime } from "@/lib/i18n";
import { supabase } from "@/lib/supabase/client";
import type { AlertAudience, AlertSeverity } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

export function AlertsPanel() {
  const { user, profile } = useAuth();
  const { language, t } = useLanguage();
  const now = useNow(60_000);
  const { alerts, loading, refresh } = useAlerts("admin");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState<AlertAudience>("all");
  const [severity, setSeverity] = useState<AlertSeverity>("warning");
  const [duration, setDuration] = useState("4");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  async function publish(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user || !profile || message.trim().length < 3) return;
    setBusy("publish");
    setNotice(null);
    const expiresAt = duration === "none" ? null : new Date(Date.now() + Number(duration) * 60 * 60 * 1000).toISOString();
    const { error } = await supabase.from("broadcast_alerts").insert({
      message: message.trim(),
      audience,
      severity,
      expires_at: expiresAt,
      created_by: user.id,
      creator_name: profile.full_name,
    });
    if (error) setNotice({ kind: "error", text: language === "pt" ? "Não foi possível publicar o alerta." : "The alert could not be published." });
    else {
      setMessage("");
      setNotice({ kind: "success", text: language === "pt" ? "Alerta publicado em tempo real." : "Alert published in real time." });
      await refresh();
    }
    setBusy(null);
  }

  async function toggleAlert(id: string, active: boolean) {
    if (!supabase) return;
    setBusy(id);
    setNotice(null);
    const { error } = await supabase.from("broadcast_alerts").update({ active }).eq("id", id);
    if (error) setNotice({ kind: "error", text: language === "pt" ? "Não foi possível atualizar o alerta." : "The alert could not be updated." });
    else await refresh();
    setBusy(null);
  }

  async function confirmDeleteAlert() {
    if (!supabase || !deleteTargetId) return;
    const id = deleteTargetId;
    setBusy(id);
    setNotice(null);
    const { error } = await supabase.from("broadcast_alerts").delete().eq("id", id);
    if (error) setNotice({ kind: "error", text: language === "pt" ? "Não foi possível excluir o alerta." : "The alert could not be deleted." });
    else {
      await refresh();
      setNotice({ kind: "success", text: language === "pt" ? "Alerta excluído." : "Alert deleted." });
      setDeleteTargetId(null);
    }
    setBusy(null);
  }

  return (
    <div className="admin-module-grid alerts-management">
      {notice && <div className={`admin-notice admin-module-notice ${notice.kind}`}>{notice.text}</div>}
      <form className="panel admin-create-card alert-composer" onSubmit={publish}>
        <div className="panel-title"><span className="title-icon"><Megaphone size={20} /></span><div><h2>{language === "pt" ? "Enviar alerta" : "Send alert"}</h2><p>{language === "pt" ? "Publique um aviso imediatamente para a equipe ou para a tela da loja." : "Publish a notice immediately to the team or store screen."}</p></div></div>
        <label className="field"><span>{language === "pt" ? "Mensagem" : "Message"}</span><textarea rows={5} maxLength={300} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={language === "pt" ? "Ex.: Atenção: transportadora atrasada. Segurar os pedidos..." : "Example: Carrier delayed. Hold the orders..."} required /></label>
        <small className="character-count">{message.length}/300</small>

        <fieldset className="field-group"><legend>{language === "pt" ? "Enviar para" : "Send to"}</legend><div className="choice-grid alert-audience-grid">
          {(["employees", "screen", "all"] as AlertAudience[]).map((item) => <button className={audience === item ? "choice selected" : "choice"} type="button" onClick={() => setAudience(item)} key={item}><span className="radio-dot" />{audienceLabel(item, language)}</button>)}
        </div></fieldset>

        <fieldset className="field-group"><legend>{language === "pt" ? "Nível" : "Level"}</legend><div className="severity-grid">
          <button className={severity === "info" ? "severity-choice info selected" : "severity-choice info"} type="button" onClick={() => setSeverity("info")}><Info size={17} />Info</button>
          <button className={severity === "warning" ? "severity-choice warning selected" : "severity-choice warning"} type="button" onClick={() => setSeverity("warning")}><AlertTriangle size={17} />{language === "pt" ? "Atenção" : "Warning"}</button>
          <button className={severity === "critical" ? "severity-choice critical selected" : "severity-choice critical"} type="button" onClick={() => setSeverity("critical")}><CircleAlert size={17} />{language === "pt" ? "Crítico" : "Critical"}</button>
        </div></fieldset>

        <label className="field alert-duration"><span>{language === "pt" ? "Duração" : "Duration"}</span><select value={duration} onChange={(event) => setDuration(event.target.value)}><option value="1">{language === "pt" ? "1 hora" : "1 hour"}</option><option value="4">{language === "pt" ? "4 horas" : "4 hours"}</option><option value="8">{language === "pt" ? "8 horas" : "8 hours"}</option><option value="24">{language === "pt" ? "24 horas" : "24 hours"}</option><option value="none">{language === "pt" ? "Até desativar" : "Until disabled"}</option></select></label>
        <button className="primary-button" type="submit" disabled={busy !== null || message.trim().length < 3}><Send size={17} />{busy === "publish" ? (language === "pt" ? "Publicando..." : "Publishing...") : (language === "pt" ? "Publicar alerta" : "Publish alert")}</button>
      </form>

      <section className="panel alerts-history-panel">
        <div className="module-heading"><div><span className="title-icon"><Megaphone size={20} /></span><div><h2>{language === "pt" ? "Alertas publicados" : "Published alerts"}</h2><p>{language === "pt" ? "Controle o que ainda aparece para a equipe." : "Control what is still shown to the team."}</p></div></div></div>
        {loading ? (
          <div className="skeleton-list" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div className="skeleton-list-row" key={i}>
                <div className="skeleton-circle" />
                <div style={{ flex: 1 }}>
                  <div className="skeleton-line" style={{ width: "75%", height: 14 }} />
                  <div className="skeleton-line" style={{ width: "50%", height: 12, marginTop: 6 }} />
                </div>
              </div>
            ))}
          </div>
        ) : <div className="alerts-history">
          {alerts.map((alert) => {
            const Icon = alert.severity === "critical" ? CircleAlert : alert.severity === "warning" ? AlertTriangle : Info;
            const expired = Boolean(now && alert.expires_at && new Date(alert.expires_at).getTime() <= now);
            const visible = alert.active && !expired;
            return <article className={`alert-history-row alert-${alert.severity} ${visible ? "" : "inactive"}`} key={alert.id}>
              <span className="history-alert-icon"><Icon size={19} /></span>
              <span className="history-alert-copy"><strong>{alert.message}</strong><small>{audienceLabel(alert.audience, language)} · {formatDateTime(alert.created_at, language)} · {alert.creator_name}</small></span>
              <span className={visible ? "active-label" : "inactive-label"}>{expired ? (language === "pt" ? "Expirado" : "Expired") : alert.active ? (language === "pt" ? "Ativo" : "Active") : (language === "pt" ? "Desativado" : "Disabled")}</span>
              <div className="alert-row-actions">
                <button className="employee-action" type="button" disabled={busy === alert.id} onClick={() => void toggleAlert(alert.id, !alert.active)} aria-label={alert.active ? (language === "pt" ? "Desativar alerta" : "Disable alert") : (language === "pt" ? "Ativar alerta" : "Enable alert")} title={alert.active ? (language === "pt" ? "Desativar" : "Disable") : (language === "pt" ? "Ativar" : "Enable")}><Power size={16} /></button>
                <button className="employee-action danger" type="button" disabled={busy === alert.id} onClick={() => setDeleteTargetId(alert.id)} aria-label={language === "pt" ? "Excluir alerta" : "Delete alert"} title={language === "pt" ? "Excluir" : "Delete"}><Trash2 size={16} /></button>
              </div>
            </article>;
          })}
          {alerts.length === 0 && <div className="empty-state"><Megaphone size={30} /><p>{language === "pt" ? "Nenhum alerta publicado." : "No alerts published."}</p></div>}
        </div>}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        title={language === "pt" ? "Excluir alerta" : "Delete alert"}
        description={
          language === "pt"
            ? "Excluir este alerta permanentemente? Ele será removido imediatamente das telas."
            : "Delete this alert permanently? It will be removed from all screens immediately."
        }
        confirmLabel={t("delete")}
        cancelLabel={t("cancel")}
        tone="danger"
        busy={Boolean(deleteTargetId && busy === deleteTargetId)}
        onConfirm={confirmDeleteAlert}
        onCancel={() => setDeleteTargetId(null)}
      />
    </div>
  );
}

function audienceLabel(audience: AlertAudience, language: "pt" | "en") {
  if (audience === "employees") return language === "pt" ? "Funcionários" : "Employees";
  if (audience === "screen") return language === "pt" ? "Tela da loja" : "Store screen";
  return language === "pt" ? "Todos" : "Everyone";
}
