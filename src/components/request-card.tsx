"use client";

import { Banknote, Box, CalendarClock, Edit3, UserRound } from "lucide-react";
import { DueIndicator } from "@/components/due-indicator";
import { StatusPill } from "@/components/status-pill";
import { formatDateTime, labelFor } from "@/lib/i18n";
import type { ShippingRequest } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

export function RequestCard({
  request,
  now,
  onEdit,
}: {
  request: ShippingRequest;
  now: number;
  onEdit?: (request: ShippingRequest) => void;
}) {
  const { language, t } = useLanguage();
  const canSelfCorrect = Boolean(onEdit && request.status === "solicitado");

  return (
    <article className="request-card">
      <div className="request-card-top">
        <div>
          <span className="reference-label">{t("reference")}</span>
          <strong className="reference-number">{request.reference_number}</strong>
        </div>
        <StatusPill status={request.status} />
      </div>
      <h3>{request.customer_name}</h3>
      <div className="request-tags">
        <span><Box size={14} />{labelFor(language, request.delivery_type)}</span>
        <span>{request.transport_phase}</span>
        <span><Banknote size={14} />{labelFor(language, request.payment_method)}</span>
      </div>
      <div className="request-card-bottom">
        <span><UserRound size={15} />{request.requester_name}</span>
        <span><CalendarClock size={15} />{formatDateTime(request.requested_at, language)}</span>
      </div>
      <div className="request-card-footer-row">
        <DueIndicator deliveryAt={request.delivery_at} status={request.status} now={now} />
        {canSelfCorrect && onEdit && (
          <button
            className="edit-button"
            type="button"
            onClick={() => onEdit(request)}
            title={language === "pt" ? "Corrigir antes da confirmação" : "Edit before confirmation"}
          >
            <Edit3 size={14} />
            <span>{t("edit")}</span>
          </button>
        )}
      </div>
    </article>
  );
}
