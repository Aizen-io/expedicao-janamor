"use client";

import { AlarmClock, CheckCircle2, Clock3, TriangleAlert } from "lucide-react";
import { getUrgency, timeRemaining } from "@/lib/urgency";
import type { RequestStatus } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

export function DueIndicator({
  deliveryAt,
  status,
  now,
  showTime = true,
  warningMinutes = 30,
}: {
  deliveryAt: string;
  status: RequestStatus;
  now: number;
  showTime?: boolean;
  warningMinutes?: number;
}) {
  const { language, t } = useLanguage();
  const urgency = getUrgency(deliveryAt, status, now, warningMinutes);
  const remaining = timeRemaining(deliveryAt, now);
  const time = new Intl.DateTimeFormat(language === "pt" ? "pt-BR" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(deliveryAt));

  const info = urgency === "overdue"
    ? { icon: TriangleAlert, text: t("overdue") }
    : urgency === "soon"
      ? { icon: AlarmClock, text: t("dueSoon") }
      : urgency === "ready" || urgency === "completed"
        ? { icon: CheckCircle2, text: urgency === "ready" ? labelReady(language) : t("delivered") }
        : { icon: Clock3, text: t("onTime") };
  const Icon = info.icon;

  const countdown = `${remaining.hours > 0 ? `${remaining.hours}h ` : ""}${remaining.minutes}min`;

  return (
    <span className={`due-indicator urgency-${urgency}`}>
      <span className="due-indicator-icon"><Icon size={16} /></span>
      <span className="due-indicator-copy">
        <strong>{info.text}</strong>
        {showTime && <small>{time}</small>}
      </span>
      {(urgency === "soon" || urgency === "overdue") && (
        <b className="due-indicator-countdown">{countdown}</b>
      )}
    </span>
  );
}

function labelReady(language: "pt" | "en") {
  return language === "pt" ? "Pronto" : "Ready";
}
