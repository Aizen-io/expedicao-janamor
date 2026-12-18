"use client";

import { AlertTriangle, CircleAlert, Info, Megaphone } from "lucide-react";
import type { BroadcastAlert } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

export function AlertFeed({ alerts, mode = "employee" }: { alerts: BroadcastAlert[]; mode?: "employee" | "screen" }) {
  const { language } = useLanguage();
  if (alerts.length === 0) return null;

  return (
    <section className={`alert-feed alert-feed-${mode}`} aria-live="assertive">
      {alerts.slice(0, mode === "screen" ? 2 : 3).map((alert) => {
        const Icon = alert.severity === "critical" ? CircleAlert : alert.severity === "warning" ? AlertTriangle : Info;
        return (
          <article className={`broadcast-alert alert-${alert.severity}`} key={alert.id}>
            <span className="broadcast-alert-icon"><Icon size={mode === "screen" ? 23 : 19} /></span>
            <div>
              <strong>{alert.severity === "critical"
                ? (language === "pt" ? "ALERTA CRÍTICO" : "CRITICAL ALERT")
                : alert.severity === "warning"
                  ? (language === "pt" ? "ATENÇÃO" : "WARNING")
                  : (language === "pt" ? "AVISO" : "NOTICE")}</strong>
              <p>{alert.message}</p>
            </div>
            <span className="alert-author"><Megaphone size={13} />{alert.creator_name}</span>
          </article>
        );
      })}
    </section>
  );
}
