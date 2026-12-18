"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock3,
  Download,
  Edit3,
  Image as ImageIcon,
  Search,
  StickyNote,
  Timer,
  TriangleAlert,
  X,
} from "lucide-react";
import { InfiniteScrollTrigger } from "@/components/ui/infinite-scroll-trigger";
import { PaginationBar } from "@/components/ui/pagination-bar";

const RequestDetailsModal = dynamic(
  () => import("@/components/admin/request-details-modal").then((mod) => mod.RequestDetailsModal),
  { ssr: false },
);
import { useRequests } from "@/hooks/use-requests";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { supabase } from "@/lib/supabase/client";
import { deliveryTypes, type DeliveryType, type ShippingRequest } from "@/lib/types";
import { useLanguage } from "@/providers/language-provider";

type DatePreset = "today" | "yesterday" | "week" | "month" | "all" | "custom";

function toLocalDateKey(iso: string): string {
  const date = new Date(iso);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getRelativeDateKey(offsetDays: number): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offsetDays);
  return toLocalDateKey(date.toISOString());
}

function completionTimestamp(request: ShippingRequest): string {
  return request.delivered_at ?? request.updated_at;
}

function wasDeliveredOnTime(request: ShippingRequest): boolean {
  return new Date(completionTimestamp(request)).getTime() <= new Date(request.delivery_at).getTime();
}

function formatDayHeading(dateKey: string, language: "pt" | "en"): string {
  const todayKey = getRelativeDateKey(0);
  const yesterdayKey = getRelativeDateKey(-1);
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const shortDate = new Intl.DateTimeFormat(language === "pt" ? "pt-BR" : "en-US", {
    day: "2-digit",
    month: "short",
    year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  }).format(date);

  if (dateKey === todayKey) {
    return `${language === "pt" ? "Hoje" : "Today"} · ${shortDate}`;
  }
  if (dateKey === yesterdayKey) {
    return `${language === "pt" ? "Ontem" : "Yesterday"} · ${shortDate}`;
  }

  const weekday = new Intl.DateTimeFormat(language === "pt" ? "pt-BR" : "en-US", {
    weekday: "long",
  }).format(date);
  return `${weekday.charAt(0).toUpperCase() + weekday.slice(1)} · ${shortDate}`;
}

function formatTimeOnly(iso: string, language: "pt" | "en"): string {
  return new Intl.DateTimeFormat(language === "pt" ? "pt-BR" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function HistoryPanel() {
  const { language, t } = useLanguage();
  const { requests, loading, refresh } = useRequests();
  const [preset, setPreset] = useState<DatePreset>("week");
  const [customDate, setCustomDate] = useState(() => getRelativeDateKey(-1));
  const [deliveryFilter, setDeliveryFilter] = useState<"all" | DeliveryType>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [remoteMatches, setRemoteMatches] = useState<ShippingRequest[] | null>(null);
  const [olderOrders, setOlderOrders] = useState<ShippingRequest[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [selected, setSelected] = useState<ShippingRequest | null>(null);

  // Full-database trigram search when searching >= 3 chars so orders older than the 500-row cache are found!
  useEffect(() => {
    const term = search.trim();
    if (term.length < 3 || !supabase) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await supabase!.auth.getSession();
        const token = data.session?.access_token;
        if (!token || !active) return;
        const response = await fetch(
          `/api/admin/orders/search?q=${encodeURIComponent(term)}&status=entregue`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (!response.ok || !active) return;
        const result = (await response.json()) as { requests?: ShippingRequest[] };
        if (active) setRemoteMatches(result.requests ?? []);
      } catch {
        // Keep local cache filtering on network error.
      }
    }, 260);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  const completedRequests = useMemo(() => {
    const base = search.trim().length >= 3 && remoteMatches
      ? remoteMatches
      : [...requests, ...olderOrders];
    const deduped = new Map<string, ShippingRequest>();
    for (const item of base) {
      if (item.status === "entregue") deduped.set(item.id, item);
    }
    return [...deduped.values()].sort(
      (a, b) =>
        new Date(completionTimestamp(b)).getTime() -
        new Date(completionTimestamp(a)).getTime(),
    );
  }, [olderOrders, remoteMatches, requests, search]);

  async function loadOlderHistory() {
    if (!supabase || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;

      const oldestLoaded = completedRequests[completedRequests.length - 1];
      const cursor = olderCursor ?? (oldestLoaded ? completionTimestamp(oldestLoaded) : null);
      const url = cursor
        ? `/api/admin/orders/history?cursor=${encodeURIComponent(cursor)}&limit=200`
        : "/api/admin/orders/history?limit=200";

      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return;
      const result = (await response.json()) as {
        requests?: ShippingRequest[];
        hasMore?: boolean;
        nextCursor?: string | null;
      };
      if (result.requests && result.requests.length > 0) {
        setOlderOrders((curr) => [...curr, ...result.requests!]);
      }
      setOlderCursor(result.nextCursor ?? null);
      setHasMoreOlder(Boolean(result.hasMore));
    } finally {
      setLoadingOlder(false);
    }
  }

  const filtered = useMemo(() => {
    const todayKey = getRelativeDateKey(0);
    const yesterdayKey = getRelativeDateKey(-1);
    const weekAgoKey = getRelativeDateKey(-6);
    const monthPrefix = todayKey.slice(0, 7);
    const term = search.trim().toLocaleLowerCase();

    return completedRequests.filter((request) => {
      const dateKey = toLocalDateKey(completionTimestamp(request));
      const matchesDate =
        preset === "all" ||
        (preset === "today" && dateKey === todayKey) ||
        (preset === "yesterday" && dateKey === yesterdayKey) ||
        (preset === "week" && dateKey >= weekAgoKey && dateKey <= todayKey) ||
        (preset === "month" && dateKey.startsWith(monthPrefix)) ||
        (preset === "custom" && Boolean(customDate) && dateKey === customDate);

      const matchesDelivery =
        deliveryFilter === "all" || request.delivery_type === deliveryFilter;

      const matchesSearch =
        !term ||
        [request.reference_number, request.customer_name, request.requester_name].some((value) =>
          value.toLocaleLowerCase().includes(term),
        );

      return matchesDate && matchesDelivery && matchesSearch;
    });
  }, [completedRequests, customDate, deliveryFilter, preset, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [currentPage, filtered, pageSize],
  );

  const groupedByDay = useMemo(() => {
    const map = new Map<string, ShippingRequest[]>();
    for (const request of paginated) {
      const key = toLocalDateKey(completionTimestamp(request));
      const existing = map.get(key);
      if (existing) existing.push(request);
      else map.set(key, [request]);
    }
    return [...map.entries()];
  }, [paginated]);

  const totalDaysInRange = useMemo(() => {
    const days = new Set<string>();
    for (const request of filtered) days.add(toLocalDateKey(completionTimestamp(request)));
    return days.size;
  }, [filtered]);

  const summary = useMemo(() => {
    const total = filtered.length;
    const onTime = filtered.filter(wasDeliveredOnTime).length;
    const late = total - onTime;
    const onTimeRate = total > 0 ? Math.round((onTime / total) * 100) : 0;

    let totalDurationMinutes = 0;
    const byType: Record<DeliveryType, number> = {
      pedido_loja: 0,
      pedido_onibus: 0,
      pedido_transportadora: 0,
      pendencia: 0,
    };

    for (const item of filtered) {
      byType[item.delivery_type] += 1;
      const startMs = new Date(item.requested_at).getTime();
      const endMs = new Date(completionTimestamp(item)).getTime();
      if (endMs >= startMs) {
        totalDurationMinutes += Math.round((endMs - startMs) / 60000);
      }
    }

    const avgMinutes = total > 0 ? Math.round(totalDurationMinutes / total) : 0;
    return { total, onTime, late, onTimeRate, avgMinutes, byType, days: totalDaysInRange };
  }, [filtered, totalDaysInRange]);

  function formatAvgDuration(minutes: number): string {
    if (minutes <= 0) return "--";
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
  }

  function exportCsv() {
    if (filtered.length === 0) return;
    const headers = [
      "Referencia",
      "Cliente",
      "Solicitante",
      "Tipo de Entrega",
      "Fase",
      "Pagamento",
      "Solicitado em",
      "Prazo",
      "Concluido em",
      "Resultado",
      "Comprovante",
    ];

    const escapeCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = filtered.map((item) => {
      const completedAt = completionTimestamp(item);
      const outcome = wasDeliveredOnTime(item)
        ? language === "pt" ? "No prazo" : "On time"
        : language === "pt" ? "Com atraso" : "Late";
      return [
        item.reference_number,
        item.customer_name,
        item.requester_name,
        labelFor(language, item.delivery_type),
        item.transport_phase,
        labelFor(language, item.payment_method),
        formatDateTime(item.requested_at, language),
        formatDateTime(item.delivery_at, language),
        formatDateTime(completedAt, language),
        outcome,
        item.delivery_proof_path ? "Sim" : "Nao",
      ].map(escapeCell).join(",");
    });

    const csv = `\uFEFF${headers.map(escapeCell).join(",")}\n${rows.join("\n")}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `expedicao-concluidos-${preset === "custom" ? customDate : preset}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const presets: { id: Exclude<DatePreset, "custom">; label: string }[] = [
    { id: "today", label: language === "pt" ? "Hoje" : "Today" },
    { id: "yesterday", label: language === "pt" ? "Ontem" : "Yesterday" },
    { id: "week", label: language === "pt" ? "Últimos 7 dias" : "Last 7 days" },
    { id: "month", label: language === "pt" ? "Este mês" : "This month" },
    { id: "all", label: language === "pt" ? "Todas as datas" : "All dates" },
  ];

  return (
    <div className="history-module">
      <section className="stats-grid">
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-label">
              {language === "pt" ? "Concluídos no período" : "Completed in range"}
            </span>
            <span className="stat-icon blue"><CalendarCheck2 size={18} /></span>
          </div>
          <strong className="stat-value">{summary.total}</strong>
          <span className="stat-meta">
            {summary.days} {language === "pt" ? (summary.days === 1 ? "dia registrado" : "dias registrados") : (summary.days === 1 ? "day recorded" : "days recorded")}
          </span>
        </article>

        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-label">{language === "pt" ? "Entregues no prazo" : "Delivered on time"}</span>
            <span className="stat-icon green"><CheckCircle2 size={18} /></span>
          </div>
          <strong className="stat-value">{summary.onTime}</strong>
          <span className="stat-meta">
            {summary.total > 0
              ? `${summary.onTimeRate}% ${language === "pt" ? "dentro do prazo" : "on-time rate"}`
              : language === "pt"
                ? "Sem entregas no período"
                : "No deliveries in range"}
          </span>
        </article>

        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-label">{language === "pt" ? "Entregues com atraso" : "Delivered late"}</span>
            <span className="stat-icon red"><TriangleAlert size={18} /></span>
          </div>
          <strong className="stat-value">{summary.late}</strong>
          <span className="stat-meta">
            {language === "pt" ? "Após o horário limite" : "After delivery deadline"}
          </span>
        </article>

        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-label">{language === "pt" ? "Tempo médio de entrega" : "Avg. fulfillment time"}</span>
            <span className="stat-icon purple"><Timer size={18} /></span>
          </div>
          <strong className="stat-value">{formatAvgDuration(summary.avgMinutes)}</strong>
          <span className="stat-meta">
            {completedRequests.length} {language === "pt" ? "finalizados no total" : "completed all-time"}
          </span>
        </article>
      </section>

      {summary.total > 0 && (
        <section className="panel analytics-strip">
          <div className="analytics-strip-head">
            <BarChart3 size={16} />
            <strong>{language === "pt" ? "Distribuição por tipo de entrega" : "Delivery type breakdown"}</strong>
          </div>
          <div className="analytics-bars">
            {deliveryTypes.map((type) => {
              const count = summary.byType[type];
              const pct = summary.total > 0 ? Math.round((count / summary.total) * 100) : 0;
              return (
                <div className="analytics-bar-item" key={type}>
                  <div className="analytics-bar-label">
                    <span>{labelFor(language, type)}</span>
                    <strong>{count} ({pct}%)</strong>
                  </div>
                  <div className="analytics-bar-track">
                    <div className={`analytics-bar-fill fill-${type}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="panel admin-table-panel">
        <div className="table-toolbar history-toolbar">
          <div className="history-date-controls">
            <div className="history-preset-pills" role="group" aria-label={language === "pt" ? "Período" : "Date range"}>
              {presets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={preset === item.id ? "active" : ""}
                  onClick={() => setPreset(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <label className={`history-date-picker${preset === "custom" ? " active" : ""}`}>
              <Calendar size={15} />
              <input
                type="date"
                value={customDate}
                max={getRelativeDateKey(0)}
                onChange={(event) => {
                  setCustomDate(event.target.value);
                  setPreset("custom");
                }}
                aria-label={language === "pt" ? "Escolher data específica" : "Pick exact date"}
              />
            </label>
          </div>

          <div className="toolbar-controls">
            <button
              className="secondary-button compact-action"
              type="button"
              onClick={exportCsv}
              disabled={filtered.length === 0}
            >
              <Download size={15} />
              <span>{language === "pt" ? "Exportar CSV" : "Export CSV"}</span>
            </button>
            <select
              className="history-type-select"
              value={deliveryFilter}
              onChange={(event) => setDeliveryFilter(event.target.value as "all" | DeliveryType)}
              aria-label={t("deliveryType")}
            >
              <option value="all">{language === "pt" ? "Todos os tipos" : "All delivery types"}</option>
              {deliveryTypes.map((item) => (
                <option key={item} value={item}>{labelFor(language, item)}</option>
              ))}
            </select>

            <label className="search-box">
              <Search size={17} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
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

        {loading ? (
          <div className="skeleton-table-panel" aria-busy="true" aria-label={t("loading")}>
            {[0, 1, 2, 3].map((i) => (
              <div className="skeleton-table-row" key={i}>
                <div className="skeleton-line" style={{ width: "20%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "28%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "18%", height: 16 }} />
                <div className="skeleton-line" style={{ width: "16%", height: 24 }} />
              </div>
            ))}
          </div>
        ) : groupedByDay.length === 0 ? (
          <div className="empty-state">
            <CalendarCheck2 size={30} />
            <p>
              {language === "pt"
                ? "Nenhum pedido concluído encontrado para esta data ou filtro."
                : "No completed orders found for this date or filter."}
            </p>
            {(preset !== "all" || search || deliveryFilter !== "all") && (
              <button
                className="secondary-button compact-action"
                type="button"
                onClick={() => {
                  setPreset("all");
                  setSearch("");
                  setDeliveryFilter("all");
                }}
              >
                {language === "pt" ? "Ver todas as datas" : "Show all dates"}
              </button>
            )}
          </div>
        ) : (
          <div className="history-groups">
            {groupedByDay.map(([dateKey, items]) => {
              const onTimeCount = items.filter(wasDeliveredOnTime).length;
              const lateCount = items.length - onTimeCount;
              return (
                <section className="history-day-group" key={dateKey}>
                  <header className="history-day-header">
                    <div className="history-day-title">
                      <Calendar size={16} />
                      <h3>{formatDayHeading(dateKey, language)}</h3>
                    </div>
                    <div className="history-day-badges">
                      <span className="day-badge total">
                        {items.length} {language === "pt" ? (items.length === 1 ? "concluído" : "concluídos") : "done"}
                      </span>
                      <span className="day-badge on-time">
                        <CheckCircle2 size={13} />
                        {onTimeCount} {language === "pt" ? "no prazo" : "on time"}
                      </span>
                      {lateCount > 0 && (
                        <span className="day-badge late">
                          <TriangleAlert size={13} />
                          {lateCount} {language === "pt" ? "atrasado" : "late"}
                        </span>
                      )}
                    </div>
                  </header>

                  <div className="table-scroll">
                    <table className="requests-table history-table">
                      <thead>
                        <tr>
                          <th>{t("reference")}</th>
                          <th>{t("customer")}</th>
                          <th>{t("requester")}</th>
                          <th>{t("deliveryType")}</th>
                          <th>{language === "pt" ? "Prazo" : "Deadline"}</th>
                          <th>{language === "pt" ? "Concluído em" : "Completed at"}</th>
                          <th>{language === "pt" ? "Resultado" : "Outcome"}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((request) => {
                          const onTime = wasDeliveredOnTime(request);
                          const completedAt = completionTimestamp(request);
                          return (
                            <tr key={request.id}>
                              <td data-label={t("reference")}>
                                <strong className="table-reference">{request.reference_number}</strong>
                                <small>{formatDateTime(request.requested_at, language)}</small>
                              </td>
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
                                  <span>{request.transport_phase}</span>
                                </div>
                              </td>
                              <td data-label={t("requester")}>
                                <span className="person-cell">
                                  <span className="avatar tiny">{request.requester_name.slice(0, 2).toUpperCase()}</span>
                                  {request.requester_name}
                                </span>
                              </td>
                              <td data-label={t("deliveryType")}>
                                <span className={`type-tag type-${request.delivery_type}`}>
                                  {labelFor(language, request.delivery_type)}
                                </span>
                              </td>
                              <td data-label={language === "pt" ? "Prazo" : "Deadline"}>
                                <span className="history-time-cell">
                                  <Clock3 size={14} />
                                  {formatTimeOnly(request.delivery_at, language)}
                                </span>
                              </td>
                              <td data-label={language === "pt" ? "Concluído em" : "Completed at"}>
                                <strong className="history-completed-time">
                                  {formatTimeOnly(completedAt, language)}
                                </strong>
                                <small>{formatDateTime(completedAt, language)}</small>
                              </td>
                              <td data-label={language === "pt" ? "Resultado" : "Outcome"}>
                                <div className="history-outcome-cell">
                                  <span className={onTime ? "status-pill status-entregue" : "status-pill status-late"}>
                                    {onTime ? <CheckCircle2 size={14} /> : <TriangleAlert size={14} />}
                                    {onTime
                                      ? language === "pt" ? "No prazo" : "On time"
                                      : language === "pt" ? "Com atraso" : "Late"}
                                  </span>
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
                                      <ImageIcon size={14} />
                                      <span>
                                        {request.delivery_proof_uploader_name
                                          ? `${language === "pt" ? "Comprovante" : "Proof"}${(request.delivery_proof_count ?? 1) > 1 ? ` (${request.delivery_proof_count})` : ""} · ${request.delivery_proof_uploader_name}`
                                          : `${language === "pt" ? "Comprovante" : "Proof"}${(request.delivery_proof_count ?? 1) > 1 ? ` (${request.delivery_proof_count})` : ""}`}
                                      </span>
                                    </Link>
                                  )}
                                  <button
                                    className="edit-button"
                                    type="button"
                                    onClick={() => setSelected(request)}
                                  >
                                    <Edit3 size={14} />
                                    <span>{language === "pt" ? "Detalhes" : "Details"}</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        )}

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

        {!loading && requests.length >= 500 && hasMoreOlder && search.trim().length < 3 && (
          <InfiniteScrollTrigger
            hasMore={hasMoreOlder}
            loading={loadingOlder}
            onLoadMore={loadOlderHistory}
            label={language === "pt" ? "Carregar pedidos mais antigos do banco" : "Load older orders from database"}
            loadingLabel={language === "pt" ? "Carregando mais antigos..." : "Loading older orders..."}
          />
        )}
      </section>

      {selected && (
        <RequestDetailsModal
          request={selected}
          onClose={() => setSelected(null)}
          onSaved={async () => {
            setSelected(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
