"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  LoaderCircle,
  PackageCheck,
  Printer,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import { AuthGate } from "@/components/auth-gate";
import { StatusPill } from "@/components/status-pill";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { homeRouteForRole } from "@/lib/roles";
import { supabase } from "@/lib/supabase/client";
import type {
  DeliveryProofItem,
  DeliveryType,
  PaymentMethod,
  RequestStatus,
  TransportPhase,
} from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

interface ProofOrder {
  id: string;
  reference_number: string;
  customer_name: string;
  delivery_type: DeliveryType;
  transport_phase: TransportPhase;
  payment_method: PaymentMethod;
  status: RequestStatus;
  requester_name: string;
  requested_at: string;
  delivery_at: string;
  delivered_at: string | null;
  notes: string | null;
}

export default function ProofViewerPage() {
  return (
    <AuthGate allowedRoles={["admin", "employee", "delivery"]}>
      <ProofViewerContent />
    </AuthGate>
  );
}

function ProofViewerContent() {
  const params = useParams<{ id: string }>();
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [order, setOrder] = useState<ProofOrder | null>(null);
  const [proofs, setProofs] = useState<DeliveryProofItem[]>([]);
  const [error, setError] = useState("");
  const [removeTarget, setRemoveTarget] = useState<DeliveryProofItem | null>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadProof() {
      try {
        const { data } = await supabase!.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error("Session expired.");

        const response = await fetch(`/api/proof/${params.id}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const result = (await response.json().catch(() => null)) as {
          request?: ProofOrder;
          proofs?: DeliveryProofItem[];
          error?: string;
        } | null;

        if (!response.ok || !result?.request || !result.proofs || result.proofs.length === 0) {
          throw new Error(
            result?.error === "PROOF_NOT_FOUND"
              ? language === "pt"
                ? "Nenhum comprovante anexado a este pedido."
                : "No proof of delivery photo attached to this order."
              : language === "pt"
                ? "Não foi possível carregar os comprovantes."
                : "Could not load proof of delivery.",
          );
        }

        if (active) {
          setOrder(result.request);
          setProofs(result.proofs);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Error loading proof.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProof();
    return () => {
      active = false;
    };
  }, [language, params.id]);

  async function confirmRemoveSingle() {
    if (!order || !removeTarget || !supabase) return;
    setRemoving(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Session expired.");

      const response = await fetch(`/api/proof/${order.id}?proofId=${removeTarget.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to remove photo.");

      const next = proofs.filter((item) => item.id !== removeTarget.id);
      setProofs(next);
      setRemoveTarget(null);
      if (next.length === 0) {
        setError(
          language === "pt"
            ? "Todos os comprovantes deste pedido foram removidos."
            : "All proof photos for this order have been removed.",
        );
      }
    } catch {
      setRemoveTarget(null);
    } finally {
      setRemoving(false);
    }
  }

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

  if (error || !order || proofs.length === 0) {
    return (
      <main className="centered-state">
        <div className="state-card">
          <span className="state-card-icon danger"><AlertCircle size={24} /></span>
          <h2>{error || (language === "pt" ? "Comprovante indisponível" : "Proof unavailable")}</h2>
        </div>
      </main>
    );
  }

  return (
    <main className="proof-viewer-page">
      <header className="proof-viewer-header no-print">
        <Link className="proof-viewer-brand" href={homeRouteForRole(profile?.role)}>
          <span className="brand-mark"><PackageCheck size={20} /></span>
          <div>
            <strong>
              {language === "pt"
                ? `Comprovantes de entrega (${proofs.length})`
                : `Delivery proofs (${proofs.length})`}
            </strong>
            <small>{order.reference_number} · {order.customer_name}</small>
          </div>
        </Link>
        <div className="proof-viewer-actions">
          <button
            className="primary-button compact-action"
            type="button"
            onClick={() => window.print()}
          >
            <Printer size={15} />
            <span>{language === "pt" ? "Imprimir" : "Print"}</span>
          </button>
        </div>
      </header>

      <section className="proof-viewer-body">
        <div className="panel proof-meta-bar">
          <div>
            <small>{t("reference")}</small>
            <strong className="table-reference">{order.reference_number}</strong>
          </div>
          <div>
            <small>{t("customer")}</small>
            <strong>{order.customer_name}</strong>
          </div>
          <div>
            <small>{t("requester")}</small>
            <strong>{order.requester_name}</strong>
          </div>
          <div>
            <small>{t("deliveryType")}</small>
            <span className={`type-tag type-${order.delivery_type}`}>
              {labelFor(language, order.delivery_type)}
            </span>
          </div>
          <div>
            <small>{t("status")}</small>
            <StatusPill status={order.status} />
          </div>
        </div>

        <div className="proof-gallery">
          {proofs.map((item, idx) => (
            <article className="panel proof-gallery-item" key={item.id}>
              <header className="proof-gallery-item-head">
                <div className="proof-uploader-copy">
                  <small>
                    <UserRoundCheck size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                    {language === "pt" ? `FOTO #${idx + 1} · ENVIADA POR` : `PHOTO #${idx + 1} · UPLOADED BY`}
                  </small>
                  <strong>{item.uploader_name}</strong>
                  <span>
                    {item.uploader_email || "—"} · {formatDateTime(item.created_at, language)}
                  </span>
                </div>
                <div className="proof-viewer-actions no-print">
                  {item.signedUrl && (
                    <>
                      <a
                        className="secondary-button compact-action"
                        href={item.signedUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={14} />
                        <span>{language === "pt" ? "Original" : "Raw"}</span>
                      </a>
                      <a
                        className="secondary-button compact-action"
                        href={item.signedUrl}
                        download={`comprovante-${order.reference_number}-${idx + 1}.webp`}
                      >
                        <Download size={14} />
                        <span>{language === "pt" ? "Baixar" : "Download"}</span>
                      </a>
                    </>
                  )}
                  {profile?.role === "admin" && (
                    <button
                      className="danger-button compact-action"
                      type="button"
                      onClick={() => setRemoveTarget(item)}
                    >
                      <Trash2 size={14} />
                      <span>{language === "pt" ? "Remover" : "Remove"}</span>
                    </button>
                  )}
                </div>
              </header>

              {item.signedUrl && (
                <figure className="proof-image-stage">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.signedUrl}
                    alt={`Comprovante ${order.reference_number} #${idx + 1}`}
                    loading={idx === 0 ? "eager" : "lazy"}
                    decoding="async"
                  />
                </figure>
              )}
            </article>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={language === "pt" ? "Remover foto de comprovante" : "Remove proof photo"}
        description={
          language === "pt"
            ? `Remover permanentemente esta foto do pedido ${order.reference_number}?`
            : `Permanently delete this proof photo from order ${order.reference_number}?`
        }
        confirmLabel={language === "pt" ? "Remover foto" : "Remove photo"}
        cancelLabel={t("cancel")}
        tone="danger"
        busy={removing}
        onConfirm={confirmRemoveSingle}
        onCancel={() => setRemoveTarget(null)}
      />
    </main>
  );
}
