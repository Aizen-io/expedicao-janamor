"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Hash,
  Image as ImageIcon,
  LoaderCircle,
  Search,
  Trash2,
  Truck,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";
import { StatusPill } from "@/components/status-pill";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { supabase } from "@/lib/supabase/client";
import type {
  DeliveryProofItem,
  DeliveryType,
  PaymentMethod,
  RequestStatus,
} from "@/lib/types";
import { convertImageToWebp } from "@/lib/webp";
import { useLanguage } from "@/providers/language-provider";

const MAX_PROOFS = 4;

interface LookupOrder {
  id: string;
  reference_number: string;
  customer_name: string;
  delivery_type: DeliveryType;
  payment_method: PaymentMethod;
  status: RequestStatus;
  delivery_at: string;
  notes: string | null;
  delivered_at: string | null;
  delivery_proof_path: string | null;
  delivery_proof_count?: number;
  delivery_proof_uploaded_at: string | null;
}

export default function DeliveryPortalPage() {
  return (
    <AuthGate allowedRoles={["delivery", "admin"]}>
      <AppShell>
        <DeliveryPortalContent />
      </AppShell>
    </AuthGate>
  );
}

function DeliveryPortalContent() {
  const { language, t } = useLanguage();
  const [reference, setReference] = useState("");
  const [searching, setSearching] = useState(false);
  const [order, setOrder] = useState<LookupOrder | null>(null);
  const [proofs, setProofs] = useState<DeliveryProofItem[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [doneNotice, setDoneNotice] = useState<string | null>(null);

  async function getToken() {
    const { data } = await supabase!.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    setLookupError("");
    setUploadNotice(null);
    setDoneNotice(null);
    setOrder(null);
    setProofs([]);

    if (!/^\d{15}$/.test(reference)) {
      setLookupError(t("invalidReference"));
      return;
    }

    setSearching(true);
    try {
      const token = await getToken();
      if (!token) throw new Error("Session expired.");

      const response = await fetch(`/api/delivery/lookup?ref=${reference}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = (await response.json().catch(() => null)) as {
        request?: LookupOrder;
        proofs?: DeliveryProofItem[];
        error?: string;
      } | null;

      if (response.status === 429) {
        setLookupError(
          language === "pt"
            ? "Muitas consultas em sequência. Aguarde 1 minuto antes de tentar novamente."
            : "Too many lookups in a row. Please wait 1 minute before trying again.",
        );
        return;
      }

      if (response.status === 404) {
        setLookupError(
          language === "pt"
            ? "Nenhum pedido encontrado com esta referência. Verifique os 15 números."
            : "No order found with this reference number. Please check all 15 digits.",
        );
        return;
      }

      if (response.status === 409) {
        if (result?.error === "ALREADY_DELIVERED") {
          setLookupError(
            language === "pt"
              ? "Este pedido já foi finalizado e entregue pela administração. Não é mais possível alterá-lo."
              : "This order was already marked as delivered by administration and is locked.",
          );
        } else if (result?.error === "ORDER_CANCELLED") {
          setLookupError(
            language === "pt"
              ? "Este pedido foi cancelado/arquivado pela administração."
              : "This order was cancelled/archived by administration.",
          );
        } else if (result?.error === "NOT_CONFIRMED") {
          setLookupError(
            language === "pt"
              ? "Este pedido ainda aguarda confirmação da administração antes da entrega."
              : "This order is still awaiting admin confirmation before delivery.",
          );
        } else {
          setLookupError(
            language === "pt"
              ? "Este pedido não está disponível para entrega."
              : "This order is not available for delivery.",
          );
        }
        return;
      }

      if (!response.ok || !result?.request) {
        throw new Error(result?.error ?? "Lookup failed.");
      }

      setOrder(result.request);
      setProofs(result.proofs ?? []);
    } catch (error) {
      logger.error("DeliveryPortal", "Reference lookup failed", error);
      setLookupError(
        language === "pt"
          ? "Não foi possível consultar o pedido. Tente novamente."
          : "Could not look up the order. Please try again.",
      );
    } finally {
      setSearching(false);
    }
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (selectedFiles.length === 0 || !order) return;

    const remainingSlots = MAX_PROOFS - proofs.length;
    if (remainingSlots <= 0) {
      setUploadNotice({
        kind: "error",
        text:
          language === "pt"
            ? `Limite máximo de ${MAX_PROOFS} fotos atingido. Remova uma foto antes de enviar outra.`
            : `Maximum of ${MAX_PROOFS} photos reached. Remove a photo before uploading another.`,
      });
      return;
    }

    const filesToUpload = selectedFiles.slice(0, remainingSlots);
    setUploading(true);
    setUploadNotice(null);

    try {
      const token = await getToken();
      if (!token) throw new Error("Session expired.");

      let latestOrder = order;
      let latestProofs = proofs;

      for (const selectedFile of filesToUpload) {
        let uploadFile: File = selectedFile;
        try {
          const converted = await convertImageToWebp(selectedFile, {
            maxDimension: 1600,
            quality: 0.82,
          });
          uploadFile = converted.file;
        } catch (conversionError) {
          logger.warn("DeliveryPortal", "WebP conversion fell back to original file", {
            reason: conversionError instanceof Error ? conversionError.message : "unknown",
          });
        }

        const formData = new FormData();
        formData.append("requestId", order.id);
        formData.append("file", uploadFile);

        const response = await fetch("/api/delivery/proof", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });

        const result = (await response.json().catch(() => null)) as {
          request?: LookupOrder;
          proofs?: DeliveryProofItem[];
          error?: string;
        } | null;

        if (!response.ok || !result?.request) {
          throw new Error(
            result?.error === "MAX_PROOFS_REACHED"
              ? language === "pt"
                ? `Máximo de ${MAX_PROOFS} fotos por pedido.`
                : `Maximum of ${MAX_PROOFS} photos per order.`
              : result?.error ?? "Upload failed.",
          );
        }

        latestOrder = result.request;
        latestProofs = result.proofs ?? latestProofs;
      }

      setOrder(latestOrder);
      setProofs(latestProofs);
      setUploadNotice({
        kind: "success",
        text:
          language === "pt"
            ? `${filesToUpload.length === 1 ? "Foto enviada" : `${filesToUpload.length} fotos enviadas`} em WebP (${latestProofs.length}/${MAX_PROOFS}). A administração fará a conclusão final.`
            : `${filesToUpload.length === 1 ? "Photo uploaded" : `${filesToUpload.length} photos uploaded`} as WebP (${latestProofs.length}/${MAX_PROOFS}). Administration will mark final delivery.`,
      });
    } catch (error) {
      logger.error("DeliveryPortal", "Proof upload failed", error, { orderId: order.id });
      setUploadNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : language === "pt"
              ? "Não foi possível enviar o comprovante."
              : "Could not upload delivery proof.",
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleRemoveProof(proofId: string) {
    if (!order) return;
    setRemovingId(proofId);
    setUploadNotice(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Session expired.");

      const response = await fetch(`/api/delivery/proof?proofId=${proofId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = (await response.json().catch(() => null)) as {
        request?: LookupOrder;
        proofs?: DeliveryProofItem[];
        error?: string;
      } | null;

      if (!response.ok || !result?.request) {
        throw new Error(result?.error ?? "Unable to remove photo.");
      }

      setOrder(result.request);
      setProofs(result.proofs ?? []);
      setUploadNotice({
        kind: "success",
        text: language === "pt" ? "Foto removida. Você pode enviar outra." : "Photo removed. You can upload another.",
      });
    } catch (error) {
      setUploadNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Unable to remove photo.",
      });
    } finally {
      setRemovingId(null);
    }
  }

  const remainingSlots = Math.max(0, MAX_PROOFS - proofs.length);

  return (
    <div className="page-wrap delivery-page">
      <header className="page-header">
        <div>
          <span className="eyebrow accent">
            {language === "pt" ? "ENTREGADOR" : "DELIVERY DRIVER"}
          </span>
          <h1>
            {language === "pt" ? "Comprovante de entrega" : "Proof of delivery"}
          </h1>
          <p>
            {language === "pt"
              ? "Digite os 15 números da referência para anexar de 1 até 4 fotos de comprovante. Você pode reabrir e ajustar as fotos enquanto a administração não finalizar o pedido."
              : "Enter the 15-digit reference to attach 1 to 4 proof photos. You can re-open and adjust photos until administration marks the order delivered."}
          </p>
        </div>
      </header>

      <div className="delivery-portal-stack">
        <form className="panel delivery-search-card" onSubmit={handleSearch}>
          <div className="panel-title">
            <span className="title-icon"><Truck size={20} /></span>
            <div>
              <h2>{language === "pt" ? "Buscar pedido por referência" : "Find order by reference"}</h2>
              <p>
                {language === "pt"
                  ? "Somente referências exatas de 15 dígitos confirmadas e em aberto."
                  : "Only exact 15-digit confirmed active references can be opened."}
              </p>
            </div>
          </div>

          <label className="field">
            <span>{t("reference")} <b>*</b></span>
            <span className="input-with-icon">
              <Hash size={18} />
              <input
                inputMode="numeric"
                maxLength={15}
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value.replace(/\D/g, ""));
                  if (lookupError) setLookupError("");
                  if (doneNotice) setDoneNotice(null);
                }}
                placeholder="000000000000000"
                autoFocus
                required
              />
            </span>
            <small className={reference.length === 15 ? "field-hint-complete" : undefined}>
              {reference.length}/15 · {t("referenceHint")}
            </small>
          </label>

          {doneNotice && (
            <div className="form-message success" role="status">
              <CheckCircle2 size={17} />
              <span>{doneNotice}</span>
            </div>
          )}

          {lookupError && (
            <div className="form-message error" role="alert">
              <AlertCircle size={17} />
              <span>{lookupError}</span>
            </div>
          )}

          <button
            className="primary-button delivery-search-btn"
            type="submit"
            disabled={searching || reference.length !== 15}
          >
            {searching ? <LoaderCircle size={18} className="spin" /> : <Search size={18} />}
            <span>
              {searching
                ? language === "pt" ? "Buscando..." : "Searching..."
                : language === "pt" ? "Abrir pedido" : "Open order"}
            </span>
          </button>
        </form>

        {order && (
          <section className="panel delivery-order-card">
            <div className="delivery-order-head">
              <div>
                <span className="reference-label">{t("reference")}</span>
                <strong className="reference-number">{order.reference_number}</strong>
              </div>
              <StatusPill status={order.status} />
            </div>

            <h2 className="delivery-customer">{order.customer_name}</h2>

            <div className="request-tags">
              <span className={`type-tag type-${order.delivery_type}`}>
                {labelFor(language, order.delivery_type)}
              </span>
              <span>{labelFor(language, order.payment_method)}</span>
            </div>

            {order.notes && (
              <div className="delivery-order-notes">
                <strong>{t("notes")}:</strong> {order.notes}
              </div>
            )}

            <div className="delivery-proof-box">
              <div className="delivery-proof-counter-row">
                <strong>
                  {language === "pt"
                    ? `Fotos anexadas (${proofs.length}/${MAX_PROOFS})`
                    : `Attached photos (${proofs.length}/${MAX_PROOFS})`}
                </strong>
                {proofs.length > 0 && (
                  <Link
                    className="proof-link-button"
                    href={`/comprovante/${order.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} />
                    <span>{language === "pt" ? "Ver fotos em nova aba" : "Open photos in new tab"}</span>
                  </Link>
                )}
              </div>

              {proofs.length > 0 && (
                <div className="delivery-proof-list">
                  {proofs.map((item, idx) => (
                    <div className="delivery-proof-row" key={item.id}>
                      <span className="delivery-proof-row-icon"><ImageIcon size={16} /></span>
                      <div className="delivery-proof-row-copy">
                        <strong>
                          {language === "pt" ? `Foto #${idx + 1}` : `Photo #${idx + 1}`}
                        </strong>
                        <small>
                          {item.uploader_name} · {formatDateTime(item.created_at, language)}
                        </small>
                      </div>
                      <button
                        className="delete-icon-button"
                        type="button"
                        disabled={removingId !== null || uploading}
                        onClick={() => void handleRemoveProof(item.id)}
                        title={language === "pt" ? "Remover foto errada" : "Remove wrong photo"}
                        aria-label={language === "pt" ? `Remover foto ${idx + 1}` : `Remove photo ${idx + 1}`}
                      >
                        {removingId === item.id ? <LoaderCircle size={15} className="spin" /> : <Trash2 size={15} />}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {remainingSlots > 0 ? (
                <label className={`delivery-upload-trigger${uploading ? " is-busy" : ""}`}>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploading}
                    onChange={(event) => void handleFileChange(event)}
                  />
                  {uploading ? <LoaderCircle size={20} className="spin" /> : <Camera size={20} />}
                  <div>
                    <strong>
                      {uploading
                        ? language === "pt"
                          ? "Convertendo para WebP e enviando..."
                          : "Converting to WebP & uploading..."
                        : proofs.length === 0
                          ? language === "pt"
                            ? "Tirar foto ou enviar comprovantes (até 4)"
                            : "Take photo or upload proofs (up to 4)"
                          : language === "pt"
                            ? `Adicionar mais foto (${remainingSlots} restante${remainingSlots > 1 ? "s" : ""})`
                            : `Add another photo (${remainingSlots} remaining)`}
                    </strong>
                    <small>
                      <Upload size={13} />
                      {language === "pt"
                        ? "Convertido automaticamente para WebP · a administração confirma a entrega final"
                        : "Auto-compressed to WebP · administration confirms final delivery"}
                    </small>
                  </div>
                </label>
              ) : (
                <div className="form-message success">
                  <CheckCircle2 size={17} />
                  <span>
                    {language === "pt"
                      ? `Limite de ${MAX_PROOFS} fotos atingido. Remova alguma acima se precisar trocar.`
                      : `Maximum of ${MAX_PROOFS} photos reached. Remove one above if you need to replace it.`}
                  </span>
                </div>
              )}

              {uploadNotice && (
                <div
                  className={`form-message ${uploadNotice.kind}`}
                  role={uploadNotice.kind === "error" ? "alert" : "status"}
                >
                  {uploadNotice.kind === "error" ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
                  <span>{uploadNotice.text}</span>
                </div>
              )}

              {proofs.length > 0 ? (
                <button
                  className="primary-button delivery-search-btn"
                  type="button"
                  disabled={uploading || removingId !== null}
                  onClick={() => {
                    const savedRef = order.reference_number;
                    const count = proofs.length;
                    setOrder(null);
                    setProofs([]);
                    setReference("");
                    setUploadNotice(null);
                    setDoneNotice(
                      language === "pt"
                        ? `OK! ${count} ${count === 1 ? "foto salva" : "fotos salvas"} para o pedido ${savedRef}. Pronto para o próximo.`
                        : `OK! ${count} ${count === 1 ? "photo saved" : "photos saved"} for order ${savedRef}. Ready for the next one.`,
                    );
                  }}
                >
                  <CheckCircle2 size={18} />
                  <span>{language === "pt" ? "OK · Concluir envio" : "OK · Done"}</span>
                </button>
              ) : (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => {
                    setOrder(null);
                    setProofs([]);
                    setReference("");
                    setUploadNotice(null);
                  }}
                >
                  {language === "pt" ? "Buscar outro pedido" : "Search another order"}
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
