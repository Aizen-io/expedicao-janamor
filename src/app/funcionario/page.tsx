"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowRight, CalendarClock, CheckCircle2, ClipboardPaste, ClipboardPlus, Hash, UserRound, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AlertFeed } from "@/components/alert-feed";
import { AuthGate } from "@/components/auth-gate";
import { RequestCard } from "@/components/request-card";
import { useNow } from "@/hooks/use-now";
import { useAlerts } from "@/hooks/use-alerts";
import { useRequests } from "@/hooks/use-requests";
import { labelFor } from "@/lib/i18n";
import { recordOrderEvent } from "@/lib/order-events";
import { supabase } from "@/lib/supabase/client";
import {
  saoPauloInputToIso,
  toSaoPauloDateKey,
  toSaoPauloDateTimeInput,
} from "@/lib/timezone";
import {
  deliveryTypes,
  paymentMethods,
  type DeliveryType,
  type PaymentMethod,
  type ShippingRequest,
} from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

function initialDeadline() {
  return toSaoPauloDateTimeInput(Date.now() + 60 * 60 * 1000);
}

export default function EmployeePage() {
  return (
    <AuthGate allowedRoles={["employee", "admin"]}>
      <AppShell><EmployeeContent /></AppShell>
    </AuthGate>
  );
}

function EmployeeContent() {
  const { user, profile } = useAuth();
  const { language, t } = useLanguage();
  const now = useNow();
  const { alerts } = useAlerts("employees");
  const { requests, loading, refresh } = useRequests({ requestedBy: user?.id });
  const [reference, setReference] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("pix");
  const [deliveryType, setDeliveryType] = useState<DeliveryType>("pedido_loja");
  const [deliveryAt, setDeliveryAt] = useState(initialDeadline);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingRequest, setEditingRequest] = useState<ShippingRequest | null>(null);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const todayRequests = useMemo(() => {
    if (!now) return requests.slice(0, 6);
    const todayKey = toSaoPauloDateKey(now);
    return requests.filter((request) => toSaoPauloDateKey(request.requested_at) === todayKey).slice(0, 6);
  }, [now, requests]);

  async function handlePasteReference() {
    try {
      const text = await navigator.clipboard.readText();
      const digits = text.replace(/\D/g, "").slice(0, 15);
      if (digits) setReference(digits);
    } catch {
      // Ignore if clipboard permission is denied.
    }
  }

  async function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    if (!/^\d{15}$/.test(reference)) {
      setMessage({ kind: "error", text: t("invalidReference") });
      return;
    }
    if (!customer.trim() || !deliveryAt || !user || !profile || !supabase) {
      setMessage({ kind: "error", text: t("requiredFields") });
      return;
    }

    setSubmitting(true);
    const { data: createdRow, error } = await supabase.from("shipping_requests").insert({
      reference_number: reference,
      customer_name: customer.trim(),
      payment_method: payment,
      delivery_type: deliveryType,
      transport_phase: "OTHER",
      delivery_at: saoPauloInputToIso(deliveryAt),
      requested_by: user.id,
      requester_name: profile.full_name,
      notes: notes.trim() || null,
    }).select("id").single();

    if (error) {
      setMessage({ kind: "error", text: error.code === "23505" ? `${t("reference")}: ${reference} ${t("duplicateReference")}` : t("requestError") });
    } else {
      if (createdRow?.id) {
        await recordOrderEvent({ requestId: createdRow.id, action: "created", profile });
      }
      setMessage({ kind: "success", text: t("requestCreated") });
      setReference("");
      setCustomer("");
      setNotes("");
      setDeliveryAt(initialDeadline());
      await refresh();
    }
    setSubmitting(false);
  }

  return (
    <div className="page-wrap">
      <header className="page-header">
        <div>
          <span className="eyebrow accent">{t("employee").toUpperCase()}</span>
          <h1>{t("newRequest")}</h1>
          <p>{t("newRequestSubtitle")}</p>
        </div>
        <div className="requester-chip"><span className="avatar small">{profile?.full_name.slice(0, 2).toUpperCase()}</span><span><small>{t("requester")}</small><strong>{profile?.full_name}</strong></span></div>
      </header>

      <AlertFeed alerts={alerts} />

      <div className="employee-grid">
        <form className="panel request-form" onSubmit={submitRequest}>
          <div className="panel-title"><span className="title-icon"><ClipboardPlus size={20} /></span><div><h2>{t("newRequest")}</h2><p>{t("newRequestSubtitle")}</p></div></div>

          <div className="form-grid two-columns">
            <label className="field">
              <span>{t("reference")} <b>*</b></span>
              <span className="input-with-icon input-with-actions">
                <Hash size={18} />
                <input inputMode="numeric" maxLength={15} value={reference} onChange={(event) => setReference(event.target.value.replace(/\D/g, ""))} placeholder="000000000000000" required />
                {reference.length > 0 ? (
                  <button
                    className="input-inline-btn"
                    type="button"
                    onClick={() => setReference("")}
                    aria-label={language === "pt" ? "Limpar referência" : "Clear reference"}
                  >
                    <X size={15} />
                  </button>
                ) : (
                  <button
                    className="input-inline-btn"
                    type="button"
                    onClick={() => void handlePasteReference()}
                    title={language === "pt" ? "Colar referência" : "Paste reference"}
                  >
                    <ClipboardPaste size={15} />
                    <span>{language === "pt" ? "Colar" : "Paste"}</span>
                  </button>
                )}
              </span>
              <small className={reference.length === 15 ? "field-hint-complete" : undefined}>{reference.length}/15 · {t("referenceHint")}</small>
            </label>
            <label className="field">
              <span>{t("customer")} <b>*</b></span>
              <span className="input-with-icon"><UserRound size={18} /><input value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Ex.: Maria Silva" required /></span>
            </label>
          </div>

          <div className="form-grid payment-deadline">
            <label className="field delivery-deadline-field">
              <span>{t("deliveryAt")} <b>*</b></span>
              <span className="input-with-icon"><CalendarClock size={18} /><input type="datetime-local" value={deliveryAt} onChange={(event) => setDeliveryAt(event.target.value)} required /></span>
              <small>{t("deliveryHint")}</small>
            </label>
            <fieldset className="field-group">
              <legend>{t("payment")}</legend>
              <div className="segmented">
                {paymentMethods.map((item) => <button type="button" className={payment === item ? "selected" : ""} onClick={() => setPayment(item)} key={item}>{labelFor(language, item)}</button>)}
              </div>
            </fieldset>
          </div>

          <fieldset className="field-group">
            <legend>{t("deliveryType")} <b>*</b></legend>
            <div className="choice-grid delivery-choices">
              {deliveryTypes.map((item) => <button type="button" className={deliveryType === item ? "choice selected" : "choice"} onClick={() => setDeliveryType(item)} key={item}><span className="radio-dot" />{labelFor(language, item)}</button>)}
            </div>
          </fieldset>

          <label className="field bottom-fields">
            <span className="field-label-row">
              <span>{t("notes")}</span>
              <em>{t("optional")}</em>
            </span>
            <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("notesPlaceholder")} />
          </label>

          {message && (
            <div className={`form-message ${message.kind}`} role={message.kind === "error" ? "alert" : "status"}>
              {message.kind === "error" ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
              <span>{message.text}</span>
            </div>
          )}
          <button className="primary-button submit-request" type="submit" disabled={submitting || reference.length !== 15}>
            {submitting ? t("registering") : t("register")}<ArrowRight size={18} />
          </button>
        </form>

        <section className="recent-column">
          <div className="section-heading"><div><h2>{t("myRequests")}</h2><p>{t("myRequestsSubtitle")}</p></div><span className="count-badge">{todayRequests.length}</span></div>
          {loading ? (
            <div className="request-list">
              {[0, 1, 2].map((i) => (
                <div className="request-card skeleton-card" key={i} aria-hidden="true">
                  <div className="skeleton-line" style={{ width: "45%", height: 14 }} />
                  <div className="skeleton-line" style={{ width: "70%", height: 20, marginTop: 12 }} />
                  <div className="skeleton-line" style={{ width: "55%", height: 14, marginTop: 12 }} />
                </div>
              ))}
            </div>
          ) : todayRequests.length === 0 ? (
            <div className="panel empty-state"><ClipboardPlus size={30} /><p>{t("emptyRequests")}</p></div>
          ) : (
            <div className="request-list">
              {todayRequests.map((request) => (
                <RequestCard
                  request={request}
                  now={now}
                  onEdit={(item) => setEditingRequest(item)}
                  key={request.id}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {editingRequest && (
        <EmployeeEditModal
          request={editingRequest}
          onClose={() => setEditingRequest(null)}
          onSaved={async () => {
            setEditingRequest(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

function toLocalDateTime(value: string) {
  return toSaoPauloDateTimeInput(value);
}

function EmployeeEditModal({
  request,
  onClose,
  onSaved,
}: {
  request: ShippingRequest;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const [customer, setCustomer] = useState(request.customer_name);
  const [deliveryAt, setDeliveryAt] = useState(() => toLocalDateTime(request.delivery_at));
  const [payment, setPayment] = useState<PaymentMethod>(request.payment_method);
  const [deliveryType, setDeliveryType] = useState<DeliveryType>(request.delivery_type);
  const [notes, setNotes] = useState(request.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose, saving]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !customer.trim() || !deliveryAt) {
      setError(t("requiredFields"));
      return;
    }
    setSaving(true);
    setError("");
    const { error: updateError } = await supabase
      .from("shipping_requests")
      .update({
        customer_name: customer.trim(),
        delivery_at: saoPauloInputToIso(deliveryAt),
        payment_method: payment,
        delivery_type: deliveryType,
        notes: notes.trim() || null,
      })
      .eq("id", request.id)
      .eq("status", "solicitado");

    if (updateError) {
      setError(
        language === "pt"
          ? "Este pedido já foi confirmado pela administração e não pode mais ser editado."
          : "This order was already confirmed by administration and can no longer be edited.",
      );
      setSaving(false);
    } else {
      await recordOrderEvent({ requestId: request.id, action: "employee_edited", profile });
      await onSaved();
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form className="modal" role="dialog" aria-modal="true" onSubmit={save}>
        <div className="modal-header">
          <div>
            <span className="eyebrow accent">{request.reference_number}</span>
            <h2>{language === "pt" ? "Corrigir solicitação pendente" : "Edit pending request"}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} disabled={saving} aria-label={t("cancel")}>
            <X size={19} />
          </button>
        </div>
        <div className="modal-body">
          <div className="form-grid two-columns">
            <label className="field">
              <span>{t("customer")}</span>
              <input value={customer} onChange={(e) => setCustomer(e.target.value)} required />
            </label>
            <label className="field">
              <span>{t("deliveryAt")}</span>
              <input type="datetime-local" value={deliveryAt} onChange={(e) => setDeliveryAt(e.target.value)} required />
            </label>
            <label className="field">
              <span>{t("deliveryType")}</span>
              <select value={deliveryType} onChange={(e) => setDeliveryType(e.target.value as DeliveryType)}>
                {deliveryTypes.map((item) => <option value={item} key={item}>{labelFor(language, item)}</option>)}
              </select>
            </label>
            <label className="field">
              <span>{t("payment")}</span>
              <select value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
                {paymentMethods.map((item) => <option value={item} key={item}>{labelFor(language, item)}</option>)}
              </select>
            </label>
          </div>
          <label className="field">
            <span>{t("notes")}</span>
            <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          {error && <div className="form-error" role="alert">{error}</div>}
        </div>
        <div className="modal-footer confirm-modal-footer">
          <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>{t("cancel")}</button>
          <button className="primary-button" type="submit" disabled={saving}>{saving ? t("saving") : t("save")}</button>
        </div>
      </form>
    </div>
  );
}
