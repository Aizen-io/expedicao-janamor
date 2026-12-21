"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlarmClock,
  AlertCircle,
  Archive,
  BadgeCheck,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Image as ImageIcon,
  PackageCheck,
  PackageOpen,
  Printer,
  RefreshCw,
  Search,
  StickyNote,
  Truck,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AdministrationPageFrame } from "@/components/admin/administration-page";
import { AuthGate } from "@/components/auth-gate";

const RequestDetailsModal = dynamic(
  () => import("@/components/admin/request-details-modal").then((mod) => mod.RequestDetailsModal),
  { ssr: false },
);
import { DueIndicator } from "@/components/due-indicator";
import { StatusPill } from "@/components/status-pill";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { useNow } from "@/hooks/use-now";
import { useRequests } from "@/hooks/use-requests";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { recordOrderEvent } from "@/lib/order-events";
import type { StoreScreenPublicSettings } from "@/lib/screen-settings";
import { supabase } from "@/lib/supabase/client";
import { toSaoPauloDateKey } from "@/lib/timezone";
import { getUrgency } from "@/lib/urgency";
import type { ShippingRequest } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

type StatusFilter = "all" | "active" | ShippingRequest["status"];
type DateScope = "today" | "all";

const priorityOrder = { overdue: 0, soon: 1, normal: 2, ready: 3, completed: 4 };
const MAIN_STATUS_TABS: StatusFilter[] = [
  "all",
  "active",
  "solicitado",
  "confirmado",
  "em_separacao",
  "pronto",
  "entregue",
];

export default function AdministrationPage() {
  return (
    <AuthGate adminOnly>
      <AppShell><AdministrationContent /></AppShell>
    </AuthGate>
  );
}

export function AdministrationContent({ initialFilter = "all" }: { initialFilter?: StatusFilter }) {
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const now = useNow();
  const { requests, loading, refresh, updateLocalStatus } = useRequests();
  const isArchiveView = initialFilter === "cancelado";

  const [dateScope, setDateScope] = useState<DateScope>(isArchiveView ? "all" : "today");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<StatusFilter>(initialFilter);
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<ShippingRequest | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ShippingRequest | null>(null);
  const [proofWarnTarget, setProofWarnTarget] = useState<ShippingRequest | null>(null);
  const [requireProofForShipping, setRequireProofForShipping] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/screen/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StoreScreenPublicSettings | null) => {
        if (active && data) setRequireProofForShipping(Boolean(data.requireProofForShipping));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Auto-dismiss floating toast after 3.5s
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Press "/" to jump straight to search on desktop
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const todayKey = useMemo(() => (now ? toSaoPauloDateKey(now) : ""), [now]);

  const { dayRequests, previousDaysCompletedCount } = useMemo(() => {
    if (isArchiveView || !todayKey) {
      return { dayRequests: requests, previousDaysCompletedCount: 0 };
    }
    const kept: ShippingRequest[] = [];
    let olderCompleted = 0;
    for (const item of requests) {
      if (item.status === "entregue") {
        const completedKey = toSaoPauloDateKey(item.delivered_at ?? item.updated_at);
        if (completedKey < todayKey) {
          olderCompleted += 1;
          continue;
        }
      }
      kept.push(item);
    }
    return { dayRequests: kept, previousDaysCompletedCount: olderCompleted };
  }, [isArchiveView, requests, todayKey]);

  const nonCancelledRequests = useMemo(
    () => (isArchiveView ? dayRequests : dayRequests.filter((item) => item.status !== "cancelado")),
    [dayRequests, isArchiveView],
  );

  const todayCount = useMemo(() => {
    if (!todayKey) return nonCancelledRequests.length;
    return nonCancelledRequests.filter(
      (item) =>
        toSaoPauloDateKey(item.requested_at) === todayKey ||
        toSaoPauloDateKey(item.delivery_at) === todayKey,
    ).length;
  }, [nonCancelledRequests, todayKey]);

  const scopedRequests = useMemo(() => {
    if (isArchiveView || dateScope === "all" || !todayKey) return nonCancelledRequests;
    return nonCancelledRequests.filter(
      (item) =>
        toSaoPauloDateKey(item.requested_at) === todayKey ||
        toSaoPauloDateKey(item.delivery_at) === todayKey,
    );
  }, [dateScope, isArchiveView, nonCancelledRequests, todayKey]);

  const filterCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: scopedRequests.length,
      active: 0,
      solicitado: 0,
      confirmado: 0,
      em_separacao: 0,
      pronto: 0,
      entregue: 0,
      cancelado: 0,
    };
    for (const item of scopedRequests) {
      counts[item.status] += 1;
      if (["solicitado", "confirmado", "em_separacao", "pronto"].includes(item.status)) {
        counts.active += 1;
      }
    }
    return counts;
  }, [scopedRequests]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return scopedRequests
      .filter((request) => {
        const matchesTerm = !term || [request.reference_number, request.customer_name, request.requester_name]
          .some((value) => value.toLocaleLowerCase().includes(term));
        const matchesFilter = filter === "all"
          || (filter === "active" && ["solicitado", "confirmado", "em_separacao", "pronto"].includes(request.status))
          || request.status === filter;
        const matchesUrgent = !urgentOnly || ["soon", "overdue"].includes(getUrgency(request.delivery_at, request.status, now));
        return matchesTerm && matchesFilter && matchesUrgent;
      })
      .sort((a, b) => {
        const urgencyA = getUrgency(a.delivery_at, a.status, now);
        const urgencyB = getUrgency(b.delivery_at, b.status, now);
        const priorityDiff = priorityOrder[urgencyA] - priorityOrder[urgencyB];
        if (priorityDiff !== 0) return priorityDiff;
        if (urgencyA === "completed") {
          return new Date(b.delivered_at ?? b.updated_at).getTime() - new Date(a.delivered_at ?? a.updated_at).getTime();
        }
        return new Date(a.delivery_at).getTime() - new Date(b.delivery_at).getTime();
      });
  }, [filter, now, scopedRequests, search, urgentOnly]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [currentPage, filtered, pageSize],
  );

  const stats = useMemo(() => {
    return {
      active: dayRequests.filter((item) => ["solicitado", "confirmado", "em_separacao", "pronto"].includes(item.status)).length,
      pendingConfirm: dayRequests.filter((item) => item.status === "solicitado").length,
      urgent: dayRequests.filter((item) => ["soon", "overdue"].includes(getUrgency(item.delivery_at, item.status, now))).length,
      overdue: dayRequests.filter((item) => getUrgency(item.delivery_at, item.status, now) === "overdue").length,
      confirmed: dayRequests.filter((item) => item.status === "confirmado").length,
      ready: dayRequests.filter((item) => item.status === "pronto").length,
      completed: dayRequests.filter((item) => item.status === "entregue").length,
    };
  }, [dayRequests, now]);

  async function handleRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  function clearFilters() {
    setSearch("");
    setFilter(initialFilter);
    setUrgentOnly(false);
  }

  const hasActiveFilters = Boolean(search.trim() || urgentOnly || filter !== initialFilter);

  async function changeStatus(request: ShippingRequest, status: ShippingRequest["status"], skipProofWarning = false) {
    if (!supabase) return;
    if (
      status === "entregue"
      && !skipProofWarning
      && requireProofForShipping
      && !request.delivery_proof_path
      && (request.delivery_type === "pedido_onibus" || request.delivery_type === "pedido_transportadora")
    ) {
      setProofWarnTarget(request);
      return;
    }

    const previousStatus = request.status;
    setActionId(`${request.id}:${status}`);
    setNotice(null);
    // Optimistic UI: update immediately (0ms feel) and roll back only if DB update fails.
    updateLocalStatus(request.id, status);
    const { error } = await supabase.from("shipping_requests").update({ status }).eq("id", request.id);
    if (error) {
      updateLocalStatus(request.id, previousStatus);
      setNotice({ kind: "error", text: t("requestError") });
    } else {
      void recordOrderEvent({
        requestId: request.id,
        action: `status_${status}`,
        profile,
        details: { fromStatus: previousStatus, toStatus: status },
      });
      setNotice({ kind: "success", text: t("actionSuccess") });
    }
    setActionId(null);
  }

  async function restoreRequest(request: ShippingRequest) {
    if (!supabase) return;
    const previousStatus = request.status;
    setActionId(`${request.id}:restore`);
    setNotice(null);
    updateLocalStatus(request.id, "solicitado");
    const { error } = await supabase.from("shipping_requests").update({ status: "solicitado" }).eq("id", request.id);
    if (error) {
      updateLocalStatus(request.id, previousStatus);
      setNotice({ kind: "error", text: t("requestError") });
    } else {
      void recordOrderEvent({
        requestId: request.id,
        action: "restored",
        profile,
      });
      setNotice({ kind: "success", text: language === "pt" ? "Solicitação restaurada." : "Request restored." });
    }
    setActionId(null);
  }

  async function confirmArchiveRequest() {
    if (!supabase || !archiveTarget) return;
    const request = archiveTarget;
    setActionId(`${request.id}:delete`);
    setNotice(null);
    const { error } = await supabase.from("shipping_requests").update({ status: "cancelado" }).eq("id", request.id);
    if (error) setNotice({ kind: "error", text: t("requestError") });
    else {
      await recordOrderEvent({
        requestId: request.id,
        action: "status_cancelado",
        profile,
      });
      updateLocalStatus(request.id, "cancelado");
      setNotice({ kind: "success", text: language === "pt" ? "Solicitação arquivada. Ela pode ser restaurada." : "Request archived. It can be restored." });
      if (selected?.id === request.id) setSelected(null);
      await refresh();
    }
    setActionId(null);
    setArchiveTarget(null);
  }

  return (
    <AdministrationPageFrame
      view={initialFilter === "cancelado" ? "archive" : "requests"}
      actions={
        <button
          className="secondary-button compact-action"
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
        >
          <RefreshCw size={15} className={refreshing ? "spin" : undefined} />
          <span>{language === "pt" ? "Atualizar" : "Refresh"}</span>
        </button>
      }
    >
      <section className="stats-grid">
        <StatCard
          icon={ClipboardList}
          label={t("active")}
          value={stats.active}
          meta={
            language === "pt"
              ? `${stats.pendingConfirm} aguardando confirmação`
              : `${stats.pendingConfirm} awaiting confirmation`
          }
          tone="blue"
          active={filter === "active" && !urgentOnly}
          onClick={() => { setUrgentOnly(false); setFilter((curr) => curr === "active" ? initialFilter : "active"); }}
        />
        <StatCard
          icon={AlarmClock}
          label={t("urgent")}
          value={stats.urgent}
          meta={
            stats.overdue > 0
              ? language === "pt"
                ? `${stats.overdue} já atrasado${stats.overdue > 1 ? "s" : ""}`
                : `${stats.overdue} already overdue`
              : language === "pt"
                ? "Prazo ≤ 30 min"
                : "Due within 30 min"
          }
          tone="red"
          active={urgentOnly}
          pulse={stats.urgent > 0}
          onClick={() => {
            setUrgentOnly((curr) => !curr);
            if (!urgentOnly && filter === "cancelado") setFilter("all");
          }}
        />
        <StatCard
          icon={BadgeCheck}
          label={language === "pt" ? "Confirmadas" : "Confirmed"}
          value={stats.confirmed}
          meta={
            language === "pt"
              ? `${stats.ready} pronto${stats.ready === 1 ? "" : "s"} para saída`
              : `${stats.ready} ready for dispatch`
          }
          tone="purple"
          active={filter === "confirmado" && !urgentOnly}
          onClick={() => { setUrgentOnly(false); setFilter((curr) => curr === "confirmado" ? initialFilter : "confirmado"); }}
        />
        <StatCard
          icon={CheckCircle2}
          label={t("completedToday")}
          value={stats.completed}
          meta={language === "pt" ? "Entregas finalizadas hoje" : "Deliveries completed today"}
          tone="green"
          active={filter === "entregue" && !urgentOnly}
          onClick={() => { setUrgentOnly(false); setFilter((curr) => curr === "entregue" ? initialFilter : "entregue"); }}
        />
      </section>

      <section className="panel admin-table-panel">
        <div className="table-toolbar">
          <div>
            <h2>
              {isArchiveView
                ? language === "pt"
                  ? "Solicitações arquivadas"
                  : "Archived requests"
                : dateScope === "today"
                  ? language === "pt"
                    ? "Solicitações de hoje"
                    : "Today's requests"
                  : t("allRequests")}
            </h2>
            <p>
              {filtered.length} {language === "pt" ? "solicitações exibidas" : "requests shown"}
              {urgentOnly && (language === "pt" ? " · apenas urgentes" : " · urgent only")}
            </p>
          </div>
          <div className="toolbar-controls">
            {!isArchiveView && (
              <div className="scope-toggle" role="group" aria-label={language === "pt" ? "Período" : "Period"}>
                <button
                  type="button"
                  className={dateScope === "today" ? "active" : ""}
                  onClick={() => setDateScope("today")}
                >
                  <span>{language === "pt" ? "Hoje" : "Today"}</span>
                  <span className="scope-toggle-count">{todayCount}</span>
                </button>
                <button
                  type="button"
                  className={dateScope === "all" ? "active" : ""}
                  onClick={() => setDateScope("all")}
                >
                  <span>{t("all")}</span>
                  <span className="scope-toggle-count">{nonCancelledRequests.length}</span>
                </button>
              </div>
            )}
            <button
              className={urgentOnly ? "urgent-toggle active" : "urgent-toggle"}
              type="button"
              onClick={() => setUrgentOnly((curr) => !curr)}
            >
              <AlarmClock size={15} />
              <span>{t("urgent")}</span>
              {stats.urgent > 0 && <span className="urgent-toggle-count">{stats.urgent}</span>}
            </button>
            <label className="search-box">
              <Search size={17} />
              <input
                ref={searchInputRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSearch("");
                    event.currentTarget.blur();
                  }
                }}
                placeholder={t("search")}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setSearch("")}
                  aria-label={language === "pt" ? "Limpar busca" : "Clear search"}
                >
                  <X size={14} />
                </button>
              )}
            </label>
          </div>
        </div>
        {!isArchiveView && (
          <div className="filter-tabs">
            {MAIN_STATUS_TABS.map((item) => (
              <button className={filter === item ? "active" : ""} onClick={() => setFilter(item)} type="button" key={item}>
                <span>
                  {item === "all" ? t("all") : item === "active" ? t("active") : labelFor(language, item)}
                </span>
                <span className="filter-count">{filterCounts[item]}</span>
              </button>
            ))}
          </div>
        )}

        {notice && (
          <div
            className={`floating-toast ${notice.kind}`}
            role={notice.kind === "error" ? "alert" : "status"}
          >
            {notice.kind === "success" ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
            <span>{notice.text}</span>
            <button
              type="button"
              className="floating-toast-close"
              onClick={() => setNotice(null)}
              aria-label={t("cancel")}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {previousDaysCompletedCount > 0 && initialFilter !== "cancelado" && (
          <div className="history-handoff-bar">
            <span>
              <CheckCircle2 size={15} />
              {language === "pt"
                ? `${previousDaysCompletedCount} ${previousDaysCompletedCount === 1 ? "pedido concluído em dias anteriores está" : "pedidos concluídos em dias anteriores estão"} no Histórico.`
                : `${previousDaysCompletedCount} completed ${previousDaysCompletedCount === 1 ? "order from previous days is" : "orders from previous days are"} stored in History.`}
            </span>
            <Link href="/administracao/historico">
              {language === "pt" ? "Ver por data" : "View by date"}
            </Link>
          </div>
        )}

        <div className="table-scroll">
          <table className="requests-table">
            <thead><tr><th>{t("reference")}</th><th>{t("customer")}</th><th>{t("requester")}</th><th>{t("deliveryType")}</th><th>{t("status")}</th><th>{t("due")}</th><th>{t("actions")}</th></tr></thead>
            <tbody>
              {paginated.map((request) => {
                const urgency = getUrgency(request.delivery_at, request.status, now);
                const rowClass = urgency === "overdue" ? "row-overdue" : urgency === "soon" ? "row-soon" : undefined;
                return (
                <tr key={request.id} className={rowClass}>
                  <td data-label={t("reference")}><strong className="table-reference">{request.reference_number}</strong><small>{formatDateTime(request.requested_at, language)}</small></td>
                  <td data-label={t("customer")}>
                    <div className="customer-cell-head">
                      <strong>{request.customer_name}</strong>
                      {request.notes && (
                        <span className="note-indicator" title={request.notes} aria-label={request.notes}>
                          <StickyNote size={13} />
                        </span>
                      )}
                    </div>
                    <div className="meta-chips">
                      <span>{labelFor(language, request.payment_method)}</span>
                    </div>
                  </td>
                  <td data-label={t("requester")}><span className="person-cell"><span className="avatar tiny">{request.requester_name.slice(0, 2).toUpperCase()}</span>{request.requester_name}</span></td>
                  <td data-label={t("deliveryType")}><span className={`type-tag type-${request.delivery_type}`}>{labelFor(language, request.delivery_type)}</span></td>
                  <td data-label={t("status")}><StatusPill status={request.status} /></td>
                  <td data-label={t("due")}><DueIndicator deliveryAt={request.delivery_at} status={request.status} now={now} /></td>
                  <td data-label={t("actions")}>
                    <div className="row-actions">
                      {request.status === "solicitado" && (
                        <button className="action-button confirm" type="button" disabled={actionId !== null} onClick={() => void changeStatus(request, "confirmado")}>
                          <BadgeCheck size={15} />{actionId === `${request.id}:confirmado` ? "..." : t("confirm")}
                        </button>
                      )}
                      {request.status === "confirmado" && (
                        <button className="action-button picking" type="button" disabled={actionId !== null} onClick={() => void changeStatus(request, "em_separacao")}>
                          <PackageOpen size={15} />{actionId === `${request.id}:em_separacao` ? "..." : (language === "pt" ? "Separar" : "Pick")}
                        </button>
                      )}
                      {request.status === "em_separacao" && (
                        <button className="action-button ready" type="button" disabled={actionId !== null} onClick={() => void changeStatus(request, "pronto")}>
                          <PackageCheck size={15} />{actionId === `${request.id}:pronto` ? "..." : (language === "pt" ? "Pronto" : "Ready")}
                        </button>
                      )}
                      {request.status === "pronto" && (
                        <button className="action-button deliver" type="button" disabled={actionId !== null} onClick={() => void changeStatus(request, "entregue")}>
                          <Truck size={15} />{actionId === `${request.id}:entregue` ? "..." : t("markDelivered")}
                        </button>
                      )}
                      {request.delivery_proof_path && (
                        <Link
                          className="proof-link-button"
                          href={`/comprovante/${request.id}`}
                          target="_blank"
                          rel="noreferrer"
                          title={
                            request.delivery_proof_uploader_name
                              ? `${language === "pt" ? "Enviado por" : "Sent by"} ${request.delivery_proof_uploader_name}${request.delivery_proof_uploader_email ? ` (${request.delivery_proof_uploader_email})` : ""}`
                              : language === "pt"
                                ? "Abrir comprovante em nova aba"
                                : "Open proof in new tab"
                          }
                        >
                          <ImageIcon size={15} />
                          <span>
                            {language === "pt" ? "Comprovante" : "Proof"}
                            {(request.delivery_proof_count ?? 1) > 1 ? ` (${request.delivery_proof_count})` : ""}
                          </span>
                        </Link>
                      )}
                      {request.status === "cancelado" ? (
                        <button className="action-button confirm" type="button" disabled={actionId !== null} onClick={() => void restoreRequest(request)}><BadgeCheck size={15} />{language === "pt" ? "Restaurar" : "Restore"}</button>
                      ) : (
                        <>
                          <Link
                            className="icon-action-button"
                            href={`/etiqueta/${request.id}`}
                            target="_blank"
                            rel="noreferrer"
                            title={language === "pt" ? "Imprimir etiqueta" : "Print label"}
                            aria-label={language === "pt" ? `Imprimir etiqueta ${request.reference_number}` : `Print label ${request.reference_number}`}
                          >
                            <Printer size={15} />
                          </Link>
                          <button className="edit-button" type="button" onClick={() => setSelected(request)}><Edit3 size={15} />{t("edit")}</button>
                          <button className="delete-icon-button" type="button" disabled={actionId !== null} onClick={() => setArchiveTarget(request)} title={language === "pt" ? "Arquivar" : "Archive"} aria-label={language === "pt" ? `Arquivar ${request.reference_number}` : `Archive ${request.reference_number}`}><Archive size={15} /></button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && (
            <div className="empty-state">
              <ClipboardList size={30} />
              <p>{t("emptyRequests")}</p>
              {hasActiveFilters && (
                <button className="secondary-button compact-action" type="button" onClick={clearFilters}>
                  {language === "pt" ? "Limpar filtros" : "Clear filters"}
                </button>
              )}
            </div>
          )}
          {loading && (
            <div className="skeleton-table-panel" aria-busy="true" aria-label={t("loading")}>
              {[0, 1, 2, 3, 4].map((i) => (
                <div className="skeleton-table-row" key={i}>
                  <div className="skeleton-line" style={{ width: "20%", height: 16 }} />
                  <div className="skeleton-line" style={{ width: "26%", height: 16 }} />
                  <div className="skeleton-line" style={{ width: "16%", height: 16 }} />
                  <div className="skeleton-line" style={{ width: "18%", height: 24 }} />
                </div>
              ))}
            </div>
          )}
        </div>

        {!loading && (
          <PaginationBar
            totalItems={filtered.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        )}
      </section>

      {selected && (
        <RequestDetailsModal
          request={selected}
          onClose={() => setSelected(null)}
          onSaved={async () => { setSelected(null); await refresh(); }}
          onRequestArchive={() => setArchiveTarget(selected)}
        />
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={language === "pt" ? "Arquivar solicitação" : "Archive request"}
        description={
          archiveTarget
            ? language === "pt"
              ? `Arquivar a solicitação ${archiveTarget.reference_number} (${archiveTarget.customer_name})? Ela poderá ser restaurada na aba Arquivo.`
              : `Archive request ${archiveTarget.reference_number} (${archiveTarget.customer_name})? It can be restored later from the Archive tab.`
            : ""
        }
        confirmLabel={language === "pt" ? "Arquivar" : "Archive"}
        cancelLabel={t("cancel")}
        tone="danger"
        busy={Boolean(archiveTarget && actionId === `${archiveTarget.id}:delete`)}
        onConfirm={confirmArchiveRequest}
        onCancel={() => setArchiveTarget(null)}
      />
      <ConfirmDialog
        open={Boolean(proofWarnTarget)}
        title={language === "pt" ? "Concluir sem foto de comprovante?" : "Mark delivered without proof photo?"}
        description={
          proofWarnTarget
            ? language === "pt"
              ? `O pedido ${proofWarnTarget.reference_number} (${labelFor(language, proofWarnTarget.delivery_type)}) ainda não tem foto de comprovante anexada pelo entregador. Deseja concluir mesmo assim?`
              : `Order ${proofWarnTarget.reference_number} (${labelFor(language, proofWarnTarget.delivery_type)}) does not have a delivery proof photo yet. Mark as delivered anyway?`
            : ""
        }
        confirmLabel={language === "pt" ? "Concluir mesmo assim" : "Deliver anyway"}
        cancelLabel={t("cancel")}
        tone="primary"
        busy={Boolean(proofWarnTarget && actionId === `${proofWarnTarget.id}:entregue`)}
        onConfirm={async () => {
          if (!proofWarnTarget) return;
          const target = proofWarnTarget;
          setProofWarnTarget(null);
          await changeStatus(target, "entregue", true);
        }}
        onCancel={() => setProofWarnTarget(null)}
      />
    </AdministrationPageFrame>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  meta,
  tone,
  active = false,
  pulse = false,
  onClick,
}: {
  icon: typeof ClipboardList;
  label: string;
  value: number;
  meta: string;
  tone: "blue" | "red" | "purple" | "green";
  active?: boolean;
  pulse?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={`stat-card stat-card-interactive${active ? " is-active" : ""}${pulse ? " has-pulse" : ""}`}
      onClick={onClick}
      aria-pressed={active}
    >
      <div className="stat-card-top">
        <span className="stat-label">{label}</span>
        <span className={`stat-icon ${tone}`}><Icon size={18} /></span>
      </div>
      <strong className="stat-value">{value}</strong>
      <span className="stat-meta">{meta}</span>
    </button>
  );
}
