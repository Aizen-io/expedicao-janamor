"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ExternalLink,
  History,
  Image as ImageIcon,
  Printer,
  Trash2,
  UserRoundCheck,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { recordOrderEvent } from "@/lib/order-events";
import { supabase } from "@/lib/supabase/client";
import {
  deliveryTypes,
  paymentMethods,
  requestStatuses,
  transportPhases,
  type OrderEvent,
  type ShippingRequest,
} from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

function toLocalDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

interface RequestDetailsModalProps {
  request: ShippingRequest;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onRequestArchive?: () => void;
}

export function RequestDetailsModal({
  request,
  onClose,
  onSaved,
  onRequestArchive,
}: RequestDetailsModalProps) {
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const [draft, setDraft] = useState({
    ...request,
    delivery_at: toLocalDateTime(request.delivery_at),
    notes: request.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [removingProof, setRemovingProof] = useState(false);
  const [confirmRemoveProof, setConfirmRemoveProof] = useState(false);
  const [proofRemoved, setProofRemoved] = useState(false);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadEvents() {
      if (!supabase) return;
      const { data } = await supabase
        .from("order_events")
        .select("*")
        .eq("request_id", request.id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (active) {
        setEvents((data as OrderEvent[] | null) ?? []);
        setLoadingEvents(false);
      }
    }
    void loadEvents();
    return () => {
      active = false;
    };
  }, [request.id]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving && !removingProof && !confirmRemoveProof) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [confirmRemoveProof, onClose, removingProof, saving]);

  function update<K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !/^\d{15}$/.test(draft.reference_number) || !draft.customer_name.trim()) {
      setError(t("requiredFields"));
      return;
    }
    setSaving(true);
    setError("");
    const { error: updateError } = await supabase
      .from("shipping_requests")
      .update({
        reference_number: draft.reference_number,
        customer_name: draft.customer_name.trim(),
        payment_method: draft.payment_method,
        delivery_type: draft.delivery_type,
        transport_phase: draft.transport_phase,
        status: draft.status,
        delivery_at: new Date(draft.delivery_at).toISOString(),
        notes: draft.notes.trim() || null,
      })
      .eq("id", request.id);

    if (updateError) {
      setError(t("requestError"));
      setSaving(false);
    } else {
      await recordOrderEvent({
        requestId: request.id,
        action: draft.status !== request.status ? `status_${draft.status}` : "edited",
        profile,
        details: { fromStatus: request.status, toStatus: draft.status },
      });
      await onSaved();
    }
  }

  async function handleRemoveProof() {
    if (!supabase) return;
    setRemovingProof(true);
    setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Session expired.");

      const response = await fetch(`/api/proof/${request.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Unable to remove proof.");
      setProofRemoved(true);
      setConfirmRemoveProof(false);
      await onSaved();
    } catch {
      setError(
        language === "pt"
          ? "Não foi possível remover o comprovante."
          : "Could not remove the proof photo.",
      );
      setConfirmRemoveProof(false);
    } finally {
      setRemovingProof(false);
    }
  }

  const hasProof = Boolean(request.delivery_proof_path) && !proofRemoved;

  return (
    <>
      <div
        className="modal-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving && !removingProof) onClose();
        }}
      >
        <form
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-request-title"
          onSubmit={save}
        >
          <div className="modal-header">
            <div>
              <span className="eyebrow accent">{t("edit").toUpperCase()}</span>
              <h2 id="edit-request-title">{t("details")}</h2>
            </div>
            <div className="modal-header-actions">
              <Link
                className="secondary-button compact-action"
                href={`/etiqueta/${request.id}`}
                target="_blank"
                rel="noreferrer"
              >
                <Printer size={15} />
                <span>{language === "pt" ? "Etiqueta" : "Label"}</span>
              </Link>
              <button
                className="icon-button"
                type="button"
                onClick={onClose}
                disabled={saving || removingProof}
                aria-label={t("cancel")}
              >
                <X size={19} />
              </button>
            </div>
          </div>

          <div className="modal-body">
            <div className="form-grid two-columns">
              <label className="field">
                <span>{t("reference")}</span>
                <input
                  maxLength={15}
                  value={draft.reference_number}
                  onChange={(event) => update("reference_number", event.target.value.replace(/\D/g, ""))}
                />
              </label>
              <label className="field">
                <span>{t("customer")}</span>
                <input
                  value={draft.customer_name}
                  onChange={(event) => update("customer_name", event.target.value)}
                />
              </label>
              <label className="field">
                <span>{t("status")}</span>
                <select
                  value={draft.status}
                  onChange={(event) => update("status", event.target.value as ShippingRequest["status"])}
                >
                  {requestStatuses.map((item) => (
                    <option value={item} key={item}>{labelFor(language, item)}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("deliveryAt")}</span>
                <input
                  type="datetime-local"
                  value={draft.delivery_at}
                  onChange={(event) => update("delivery_at", event.target.value)}
                />
              </label>
              <label className="field">
                <span>{t("deliveryType")}</span>
                <select
                  value={draft.delivery_type}
                  onChange={(event) => update("delivery_type", event.target.value as ShippingRequest["delivery_type"])}
                >
                  {deliveryTypes.map((item) => (
                    <option value={item} key={item}>{labelFor(language, item)}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("transportPhase")}</span>
                <select
                  value={draft.transport_phase}
                  onChange={(event) => update("transport_phase", event.target.value as ShippingRequest["transport_phase"])}
                >
                  {transportPhases.map((item) => (
                    <option value={item} key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("payment")}</span>
                <select
                  value={draft.payment_method}
                  onChange={(event) => update("payment_method", event.target.value as ShippingRequest["payment_method"])}
                >
                  {paymentMethods.map((item) => (
                    <option value={item} key={item}>{labelFor(language, item)}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="audit-grid">
              <span>
                <small>{t("requester")}</small>
                <strong>{request.requester_name}</strong>
              </span>
              <span>
                <small>{t("requestedAt")}</small>
                <strong>{formatDateTime(request.requested_at, language)}</strong>
              </span>
              {request.confirmed_at && (
                <span>
                  <small>{t("confirmed")}</small>
                  <strong>{formatDateTime(request.confirmed_at, language)}</strong>
                </span>
              )}
              {request.delivered_at && (
                <span>
                  <small>{t("delivered")}</small>
                  <strong>{formatDateTime(request.delivered_at, language)}</strong>
                </span>
              )}
            </div>

            <div className="modal-proof-card">
              <div className="modal-proof-info">
                <span className={`modal-proof-icon ${hasProof ? "has-proof" : ""}`}>
                  {hasProof ? <UserRoundCheck size={18} /> : <ImageIcon size={18} />}
                </span>
                <div>
                  <strong>
                    {hasProof
                      ? language === "pt" ? "Comprovante de entrega anexado" : "Proof of delivery attached"
                      : language === "pt" ? "Sem comprovante anexado" : "No proof photo attached"}
                  </strong>
                  {hasProof ? (
                    <small>
                      {language === "pt" ? "Enviado por: " : "Sent by: "}
                      <b>{request.delivery_proof_uploader_name || (language === "pt" ? "Conta não identificada" : "Unknown")}</b>
                      {request.delivery_proof_uploader_email ? ` (${request.delivery_proof_uploader_email})` : ""}
                      {request.delivery_proof_uploaded_at ? ` · ${formatDateTime(request.delivery_proof_uploaded_at, language)}` : ""}
                    </small>
                  ) : (
                    <small>
                      {language === "pt"
                        ? "O entregador pode anexar a foto pelo portal /entregador."
                        : "The delivery driver can upload the proof photo via /entregador."}
                    </small>
                  )}
                </div>
              </div>

              {hasProof && (
                <div className="modal-proof-actions">
                  <Link
                    className="proof-link-button"
                    href={`/comprovante/${request.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} />
                    <span>{language === "pt" ? "Abrir foto" : "Open photo"}</span>
                  </Link>
                  <button
                    className="danger-button compact-action"
                    type="button"
                    onClick={() => setConfirmRemoveProof(true)}
                    disabled={removingProof}
                  >
                    <Trash2 size={14} />
                    <span>{language === "pt" ? "Remover" : "Remove"}</span>
                  </button>
                </div>
              )}
            </div>

            <label className="field">
              <span>{t("notes")}</span>
              <textarea
                rows={3}
                value={draft.notes}
                onChange={(event) => update("notes", event.target.value)}
              />
            </label>

            <section className="audit-timeline">
              <div className="audit-timeline-head">
                <History size={15} />
                <strong>{language === "pt" ? "Histórico de alterações" : "Audit timeline"}</strong>
              </div>
              {loadingEvents ? (
                <div className="skeleton-line" style={{ width: "65%", height: 14 }} />
              ) : events.length === 0 ? (
                <small className="audit-timeline-empty">
                  {language === "pt"
                    ? "Nenhuma ação adicional registrada neste pedido ainda."
                    : "No additional audit events recorded for this order yet."}
                </small>
              ) : (
                <ul className="audit-timeline-list">
                  {events.map((ev) => (
                    <li key={ev.id}>
                      <span className="audit-dot" />
                      <div>
                        <strong>{eventActionLabel(ev.action, language)}</strong>
                        <small>
                          {ev.actor_name}
                          {ev.actor_email ? ` (${ev.actor_email})` : ""} · {formatDateTime(ev.created_at, language)}
                        </small>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {error && <div className="form-error" role="alert">{error}</div>}
          </div>

          <div className="modal-footer">
            {onRequestArchive ? (
              <button
                className="danger-button"
                type="button"
                onClick={onRequestArchive}
                disabled={saving || removingProof}
              >
                <Trash2 size={16} />
                {language === "pt" ? "Arquivar" : "Archive"}
              </button>
            ) : (
              <span />
            )}
            <div>
              <button
                className="secondary-button"
                type="button"
                onClick={onClose}
                disabled={saving || removingProof}
              >
                {t("cancel")}
              </button>
              <button className="primary-button" type="submit" disabled={saving || removingProof}>
                {saving ? t("saving") : t("save")}
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={confirmRemoveProof}
        title={language === "pt" ? "Remover comprovante" : "Remove proof of delivery"}
        description={
          language === "pt"
            ? `Remover permanentemente a foto de comprovante do pedido ${request.reference_number}?`
            : `Permanently delete the proof photo for order ${request.reference_number}?`
        }
        confirmLabel={language === "pt" ? "Remover foto" : "Remove photo"}
        cancelLabel={t("cancel")}
        tone="danger"
        busy={removingProof}
        onConfirm={handleRemoveProof}
        onCancel={() => setConfirmRemoveProof(false)}
      />
    </>
  );
}

function eventActionLabel(action: string, language: "pt" | "en"): string {
  const map: Record<string, { pt: string; en: string }> = {
    created: { pt: "Pedido criado", en: "Order created" },
    edited: { pt: "Dados editados", en: "Details edited" },
    employee_edited: { pt: "Corrigido pelo solicitante", en: "Corrected by requester" },
    status_confirmado: { pt: "Pedido confirmado", en: "Order confirmed" },
    status_em_separacao: { pt: "Iniciada separação", en: "Picking started" },
    status_pronto: { pt: "Marcado como pronto", en: "Marked ready" },
    status_entregue: { pt: "Marcado como entregue", en: "Marked delivered" },
    status_cancelado: { pt: "Arquivado / Cancelado", en: "Archived / Cancelled" },
    restored: { pt: "Restaurado para a fila", en: "Restored to queue" },
    proof_uploaded: { pt: "Foto de comprovante enviada", en: "Delivery proof uploaded" },
    proof_removed: { pt: "Foto de comprovante removida", en: "Delivery proof removed" },
    proof_retention_cleaned: { pt: "Foto limpa pela retenção", en: "Photo cleaned by retention policy" },
  };
  return map[action]?.[language] ?? action;
}
