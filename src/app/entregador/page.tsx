"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Clock3,
  ExternalLink,
  FolderOpen,
  Hash,
  History,
  Image as ImageIcon,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import type { DeliveryArchiveItem } from "@/app/api/delivery/my-recent/route";
import { AppShell } from "@/components/app-shell";
import { AuthGate } from "@/components/auth-gate";
import { StatusPill } from "@/components/status-pill";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { supabase } from "@/lib/supabase/client";
import { formatSaoPauloTime, toSaoPauloDateKey } from "@/lib/timezone";
import type {
  DeliveryProofItem,
  DeliveryType,
  PaymentMethod,
  RequestStatus,
} from "@/lib/types";
import { convertImageToWebp } from "@/lib/webp";
import { useAuth } from "@/providers/auth-provider";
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

interface CachedArchive {
  dayKey: string;
  items: DeliveryArchiveItem[];
}

function archiveStorageKey(userId: string) {
  return `expedicao:delivery-archive:${userId}`;
}

function readCachedArchive(userId: string | undefined): DeliveryArchiveItem[] | null {
  if (!userId || typeof window === "undefined") return null;
  const todayKey = toSaoPauloDateKey(Date.now());
  try {
    const raw = window.localStorage.getItem(archiveStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedArchive;
    if (parsed.dayKey === todayKey && Array.isArray(parsed.items)) {
      return parsed.items;
    }
    window.localStorage.removeItem(archiveStorageKey(userId));
  } catch {
    // Ignore corrupted local cache.
  }
  return null;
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
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const [reference, setReference] = useState("");
  const [searching, setSearching] = useState(false);
  const [order, setOrder] = useState<LookupOrder | null>(null);
  const [proofs, setProofs] = useState<DeliveryProofItem[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [uploadNotice, setUploadNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [doneNotice, setDoneNotice] = useState<string | null>(null);

  const [archiveItems, setArchiveItems] = useState<DeliveryArchiveItem[]>(() => readCachedArchive(user?.id) ?? []);
  const [archiveLoading, setArchiveLoading] = useState(() => readCachedArchive(user?.id) === null);

  const getToken = useCallback(async () => {
    const { data } = await supabase!.auth.getSession();
    return data.session?.access_token ?? null;
  }, []);

  const loadArchive = useCallback(async () => {
    if (!user) return;
    try {
      const token = await getToken();
      if (!token) return;

      const response = await fetch("/api/delivery/my-recent", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return;
      const result = (await response.json().catch(() => null)) as {
        dayKey?: string;
        items?: DeliveryArchiveItem[];
      } | null;
      if (!result?.items || !result.dayKey) return;

      setArchiveItems(result.items);
      try {
        window.localStorage.setItem(
          archiveStorageKey(user.id),
          JSON.stringify({ dayKey: result.dayKey, items: result.items } satisfies CachedArchive),
        );
      } catch {
        // Ignore storage quota issues.
      }
    } catch (error) {
      logger.warn("DeliveryPortal", "Background archive refresh failed", {
        reason: error instanceof Error ? error.message : "unknown",
      });
    } finally {
      setArchiveLoading(false);
    }
  }, [getToken, user]);

  // Background-sync today's archive from server on mount
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => void loadArchive(), 0);
    return () => window.clearTimeout(timer);
  }, [loadArchive, user]);

  async function lookupReference(rawRef: string) {
    const cleanRef = rawRef.replace(/\D/g, "");
    setReference(cleanRef);
    setLookupError("");
    setUploadNotice(null);
    setDoneNotice(null);
    setFailedFiles([]);
    setOrder(null);
    setProofs([]);

    if (!/^\d{15}$/.test(cleanRef)) {
      setLookupError(t("invalidReference"));
      return;
    }

    setSearching(true);
    try {
      const token = await getToken();
      if (!token) throw new Error("Session expired.");

      const response = await fetch(`/api/delivery/lookup?ref=${cleanRef}`, {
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

  async function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    await lookupReference(reference);
  }

  async function handlePasteReference() {
    try {
      const text = await navigator.clipboard.readText();
      const digits = text.replace(/\D/g, "").slice(0, 15);
      if (digits) {
        setReference(digits);
        if (lookupError) setLookupError("");
        if (doneNotice) setDoneNotice(null);
      }
    } catch {
      // Clipboard API may be blocked in non-HTTPS or denied permissions; fail silently.
    }
  }

  async function uploadPreparedFiles(preparedFiles: File[]) {
    if (preparedFiles.length === 0 || !order) return;

    setUploading(true);
    setUploadNotice(null);
    setFailedFiles([]);

    let latestOrder = order;
    let latestProofs = proofs;
    let uploadedCount = 0;

    try {
      const token = await getToken();
      if (!token) throw new Error("Session expired.");

      for (let i = 0; i < preparedFiles.length; i += 1) {
        const uploadFile = preparedFiles[i];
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
          // Keep remaining files in memory so the driver can tap Retry without retaking photos
          setFailedFiles(preparedFiles.slice(i));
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
        uploadedCount += 1;
      }

      setOrder(latestOrder);
      setProofs(latestProofs);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate(12);
      }
      setUploadNotice({
        kind: "success",
        text:
          language === "pt"
            ? `${uploadedCount === 1 ? "Foto enviada" : `${uploadedCount} fotos enviadas`} em WebP (${latestProofs.length}/${MAX_PROOFS}). Clique em OK para concluir.`
            : `${uploadedCount === 1 ? "Photo uploaded" : `${uploadedCount} photos uploaded`} as WebP (${latestProofs.length}/${MAX_PROOFS}). Tap OK when done.`,
      });
      void loadArchive();
    } catch (error) {
      if (uploadedCount > 0) {
        setOrder(latestOrder);
        setProofs(latestProofs);
        void loadArchive();
      }
      logger.error("DeliveryPortal", "Proof upload failed", error, { orderId: order.id });
      setUploadNotice({
        kind: "error",
        text:
          language === "pt"
            ? "Falha na conexão ao enviar foto. Você pode tentar novamente sem tirar a foto outra vez."
            : "Connection error while uploading. Tap Retry without retaking the photo.",
      });
    } finally {
      setUploading(false);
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

    const filesToConvert = selectedFiles.slice(0, remainingSlots);
    setUploading(true);
    setUploadNotice(null);

    const prepared: File[] = [];
    for (const selectedFile of filesToConvert) {
      try {
        const converted = await convertImageToWebp(selectedFile, {
          maxDimension: 1600,
          quality: 0.82,
        });
        prepared.push(converted.file);
      } catch (conversionError) {
        logger.warn("DeliveryPortal", "WebP conversion fell back to original file", {
          reason: conversionError instanceof Error ? conversionError.message : "unknown",
        });
        prepared.push(selectedFile);
      }
    }

    await uploadPreparedFiles(prepared);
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
      void loadArchive();
    } catch (error) {
      setUploadNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Unable to remove photo.",
      });
    } finally {
      setRemovingId(null);
    }
  }

  function handleDone() {
    if (!order) return;
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate([10, 30, 14]);
    }
    const savedRef = order.reference_number;
    const count = proofs.length;
    setOrder(null);
    setProofs([]);
    setFailedFiles([]);
    setReference("");
    setUploadNotice(null);
    setDoneNotice(
      language === "pt"
        ? `OK! ${count} ${count === 1 ? "foto salva" : "fotos salvas"} para o pedido ${savedRef}. Pronto para o próximo.`
        : `OK! ${count} ${count === 1 ? "photo saved" : "photos saved"} for order ${savedRef}. Ready for the next one.`,
    );
    void loadArchive();
  }

  const remainingSlots = Math.max(0, MAX_PROOFS - proofs.length);

  return (
    <div className={`page-wrap delivery-page${order ? " has-sticky-action" : ""}`}>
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
            <span className="input-with-icon input-with-actions">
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
              {reference.length > 0 ? (
                <button
                  className="input-inline-btn"
                  type="button"
                  onClick={() => {
                    setReference("");
                    setLookupError("");
                  }}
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
                <div className="delivery-capture-grid">
                  <label className={`delivery-capture-btn primary-capture${uploading ? " is-busy" : ""}`}>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={uploading}
                      onChange={(event) => void handleFileChange(event)}
                    />
                    {uploading ? <LoaderCircle size={22} className="spin" /> : <Camera size={22} />}
                    <div>
                      <strong>
                        {uploading
                          ? language === "pt" ? "Enviando..." : "Uploading..."
                          : language === "pt" ? "Tirar foto" : "Take photo"}
                      </strong>
                      <small>
                        {language === "pt"
                          ? `Câmera (${remainingSlots} restante${remainingSlots > 1 ? "s" : ""})`
                          : `Camera (${remainingSlots} left)`}
                      </small>
                    </div>
                  </label>

                  <label className={`delivery-capture-btn${uploading ? " is-busy" : ""}`}>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploading}
                      onChange={(event) => void handleFileChange(event)}
                    />
                    <FolderOpen size={22} />
                    <div>
                      <strong>{language === "pt" ? "Galeria" : "Gallery"}</strong>
                      <small>
                        {language === "pt" ? "Escolher 1–4 fotos" : "Pick 1–4 photos"}
                      </small>
                    </div>
                  </label>
                </div>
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

              {failedFiles.length > 0 && (
                <button
                  className="secondary-button retry-upload-btn"
                  type="button"
                  disabled={uploading}
                  onClick={() => void uploadPreparedFiles(failedFiles)}
                >
                  <RefreshCw size={16} />
                  <span>
                    {language === "pt"
                      ? `Tentar reenviar (${failedFiles.length} ${failedFiles.length === 1 ? "foto" : "fotos"})`
                      : `Retry upload (${failedFiles.length} ${failedFiles.length === 1 ? "photo" : "photos"})`}
                  </span>
                </button>
              )}

              <div className="delivery-sticky-footer">
                {proofs.length > 0 ? (
                  <button
                    className="primary-button delivery-search-btn"
                    type="button"
                    disabled={uploading || removingId !== null}
                    onClick={handleDone}
                  >
                    <CheckCircle2 size={18} />
                    <span>{language === "pt" ? "OK · Concluir envio" : "OK · Done"}</span>
                  </button>
                ) : (
                  <button
                    className="secondary-button delivery-search-btn"
                    type="button"
                    onClick={() => {
                      setOrder(null);
                      setProofs([]);
                      setFailedFiles([]);
                      setReference("");
                      setUploadNotice(null);
                    }}
                  >
                    {language === "pt" ? "Buscar outro pedido" : "Search another order"}
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        <section className="panel delivery-archive-card">
          <div className="delivery-archive-head">
            <div className="panel-title">
              <span className="title-icon"><History size={20} /></span>
              <div>
                <h2>{language === "pt" ? "Minhas entregas de hoje" : "My deliveries today"}</h2>
                <p>
                  {language === "pt"
                    ? "Todos os seus envios de hoje aparecem aqui e zeram juntos às 00:00 (Brasília)."
                    : "All proofs you sent today stay here and clear together at 00:00 (São Paulo)."}
                </p>
              </div>
            </div>
            <span className="count-badge">{archiveItems.length}</span>
          </div>

          {archiveLoading ? (
            <div className="delivery-archive-list">
              {[0, 1].map((i) => (
                <div className="delivery-archive-row skeleton-card" key={i} aria-hidden="true">
                  <div className="skeleton-line" style={{ width: "45%", height: 14 }} />
                  <div className="skeleton-line" style={{ width: "65%", height: 16, marginTop: 8 }} />
                </div>
              ))}
            </div>
          ) : archiveItems.length === 0 ? (
            <div className="delivery-archive-empty">
              <Truck size={24} />
              <p>
                {language === "pt"
                  ? "Nenhum comprovante enviado hoje ainda."
                  : "No delivery proofs uploaded today yet."}
              </p>
            </div>
          ) : (
            <div className="delivery-archive-list">
              {archiveItems.map((item) => {
                const canReopen = item.status !== "entregue" && item.status !== "cancelado";
                return (
                  <article className="delivery-archive-row" key={item.requestId}>
                    <div className="delivery-archive-main">
                      <div className="delivery-archive-top">
                        <strong className="reference-number">{item.referenceNumber}</strong>
                        <StatusPill status={item.status} />
                      </div>
                      <h3 className="delivery-archive-customer">{item.customerName}</h3>
                      <div className="delivery-archive-meta">
                        <span>
                          <ImageIcon size={13} />
                          {item.photoCount}/{MAX_PROOFS} {language === "pt" ? "fotos" : "photos"}
                        </span>
                        <span>
                          <Clock3 size={13} />
                          {formatSaoPauloTime(item.lastUploadedAt, language)}
                        </span>
                      </div>
                    </div>
                    <div className="delivery-archive-actions">
                      <Link
                        className="secondary-button compact-action"
                        href={`/comprovante/${item.requestId}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={14} />
                        <span>{language === "pt" ? "Ver" : "View"}</span>
                      </Link>
                      {canReopen && (
                        <button
                          className="primary-button compact-action"
                          type="button"
                          disabled={searching}
                          onClick={() => void lookupReference(item.referenceNumber)}
                        >
                          <Camera size={14} />
                          <span>{language === "pt" ? "Ajustar" : "Edit"}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
