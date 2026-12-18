"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertCircle, LoaderCircle, PackageCheck, Printer } from "lucide-react";
import { AuthGate } from "@/components/auth-gate";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { supabase } from "@/lib/supabase/client";
import type { ShippingRequest } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

export default function ShippingLabelPage() {
  return (
    <AuthGate allowedRoles={["admin", "employee"]}>
      <ShippingLabelContent />
    </AuthGate>
  );
}

function ShippingLabelContent() {
  const params = useParams<{ id: string }>();
  const { language, t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [order, setOrder] = useState<ShippingRequest | null>(null);

  useEffect(() => {
    let active = true;
    async function loadOrder() {
      if (!supabase) return;
      const { data } = await supabase
        .from("shipping_requests")
        .select("*")
        .eq("id", params.id)
        .maybeSingle();
      if (active) {
        setOrder((data as ShippingRequest | null) ?? null);
        setLoading(false);
      }
    }
    void loadOrder();
    return () => {
      active = false;
    };
  }, [params.id]);

  if (loading) {
    return (
      <main className="centered-state">
        <div className="state-card">
          <LoaderCircle size={22} className="spin" />
          <span>{t("loading")}</span>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="centered-state">
        <div className="state-card">
          <span className="state-card-icon danger"><AlertCircle size={24} /></span>
          <h2>{language === "pt" ? "Pedido não encontrado." : "Order not found."}</h2>
        </div>
      </main>
    );
  }

  return (
    <main className="label-page">
      <div className="label-toolbar no-print">
        <button className="primary-button" type="button" onClick={() => window.print()}>
          <Printer size={17} />
          <span>{language === "pt" ? "Imprimir etiqueta" : "Print label"}</span>
        </button>
      </div>

      <article className="shipping-label-sheet">
        <header className="label-sheet-head">
          <div className="label-brand">
            <PackageCheck size={24} />
            <div>
              <strong>EXPEDIÇÃO · JANAMOR</strong>
              <small>{language === "pt" ? "Etiqueta de separação" : "Shipping slip"}</small>
            </div>
          </div>
          <span className="label-phase-badge">{order.transport_phase}</span>
        </header>

        <section className="label-ref-block">
          <small>{t("reference").toUpperCase()}</small>
          <strong>{order.reference_number}</strong>
        </section>

        <section className="label-customer-block">
          <small>{t("customer").toUpperCase()}</small>
          <h1>{order.customer_name}</h1>
        </section>

        <section className="label-meta-grid">
          <div>
            <small>{t("deliveryType")}</small>
            <strong>{labelFor(language, order.delivery_type)}</strong>
          </div>
          <div>
            <small>{t("payment")}</small>
            <strong>{labelFor(language, order.payment_method)}</strong>
          </div>
          <div>
            <small>{t("deliveryAt")}</small>
            <strong>{formatDateTime(order.delivery_at, language)}</strong>
          </div>
          <div>
            <small>{t("requester")}</small>
            <strong>{order.requester_name}</strong>
          </div>
        </section>

        {order.notes && (
          <section className="label-notes-block">
            <small>{t("notes").toUpperCase()}</small>
            <p>{order.notes}</p>
          </section>
        )}

        <footer className="label-sheet-footer">
          <span>{t("requestedAt")}: {formatDateTime(order.requested_at, language)}</span>
          <span>ID: {order.id.slice(0, 8)}</span>
        </footer>
      </article>
    </main>
  );
}
