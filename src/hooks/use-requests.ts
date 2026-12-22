"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { logger } from "@/lib/logger";
import { supabase } from "@/lib/supabase/client";
import type { ShippingRequest } from "@/lib/types";

interface RequestOptions {
  requestedBy?: string;
  activeOnly?: boolean;
  /** Upper bound on rows fetched per query to prevent unbounded O(N) scans. */
  limit?: number;
}

const DEFAULT_LIMIT = 500;
const REALTIME_DEBOUNCE_MS = 180;
const CACHE_TTL_MS = 30_000;
const FRESH_FETCH_DEDUPE_MS = 5_000;
const ACTIVE_STATUSES = new Set<ShippingRequest["status"]>([
  "solicitado",
  "confirmado",
  "em_separacao",
  "pronto",
]);

const recentFetchAt = new Map<string, number>();

function isValidShippingRequestRow(
  row: Record<string, unknown> | undefined | null,
): row is ShippingRequest & Record<string, unknown> {
  return Boolean(
    row &&
      typeof row.id === "string" &&
      row.id.length > 0 &&
      typeof row.reference_number === "string" &&
      typeof row.customer_name === "string" &&
      typeof row.status === "string" &&
      typeof row.requested_at === "string" &&
      typeof row.delivery_at === "string",
  );
}

function matchesRequestFilter(
  row: ShippingRequest,
  requestedBy: string | undefined,
  activeOnly: boolean,
): boolean {
  if (requestedBy && row.requested_by !== requestedBy) return false;
  if (activeOnly && !ACTIVE_STATUSES.has(row.status)) return false;
  return true;
}

function toTimestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortAndLimitRequests(rows: ShippingRequest[], limit: number): ShippingRequest[] {
  return [...rows]
    .sort((a, b) => toTimestamp(b.requested_at) - toTimestamp(a.requested_at))
    .slice(0, limit);
}

export function useRequests(options: RequestOptions = {}) {
  const { requestedBy, activeOnly = false, limit = DEFAULT_LIMIT } = options;
  const cacheKey = `requests:${requestedBy ?? "all"}:${activeOnly ? "active" : "full"}:${limit}`;

  const [requests, setRequests] = useState<ShippingRequest[]>(() => {
    const cached = readClientCache<ShippingRequest[]>(cacheKey);
    return cached ? cached.data : [];
  });
  const [loading, setLoading] = useState(() => {
    if (!supabase) return false;
    return !readClientCache<ShippingRequest[]>(cacheKey);
  });
  const [error, setError] = useState<string | null>(null);
  const debounceTimer = useRef<number | null>(null);
  const activeCacheKeyRef = useRef(cacheKey);
  const instanceId = useId();

  const load = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let query = supabase
      .from("shipping_requests")
      .select("*")
      .order("requested_at", { ascending: false })
      .limit(limit);

    if (requestedBy) query = query.eq("requested_by", requestedBy);
    if (activeOnly) query = query.in("status", ["solicitado", "confirmado", "em_separacao", "pronto"]);

    const { data, error: requestError } = await query;
    if (requestError) {
      if (activeCacheKeyRef.current === cacheKey) {
        setError(requestError.message);
      }
      logger.error("useRequests", "Failed to load shipping_requests", requestError, {
        requestedBy: requestedBy ?? "all",
        activeOnly,
        limit,
      });
    } else {
      const rows = (data as ShippingRequest[]) ?? [];
      recentFetchAt.set(cacheKey, Date.now());
      writeClientCache(cacheKey, rows, CACHE_TTL_MS);
      if (activeCacheKeyRef.current === cacheKey) {
        setRequests(rows);
        setError(null);
      }
    }
    if (activeCacheKeyRef.current === cacheKey) {
      setLoading(false);
    }
  }, [activeOnly, cacheKey, limit, requestedBy]);

  useEffect(() => {
    activeCacheKeyRef.current = cacheKey;
    const cached = readClientCache<ShippingRequest[]>(cacheKey);
    const isFreshMount = cached !== null
      && !cached.isStale
      && Date.now() - (recentFetchAt.get(cacheKey) ?? 0) < FRESH_FETCH_DEDUPE_MS;

    const syncTimer = window.setTimeout(() => {
      if (activeCacheKeyRef.current !== cacheKey) return;
      if (cached) {
        setRequests(cached.data);
        setLoading(false);
      } else {
        setRequests([]);
        setLoading(Boolean(supabase));
      }
      if (!isFreshMount) {
        void load();
      }
    }, 0);

    if (!supabase) return () => window.clearTimeout(syncTimer);

    const scheduleReload = () => {
      if (debounceTimer.current !== null) window.clearTimeout(debounceTimer.current);
      debounceTimer.current = window.setTimeout(() => {
        debounceTimer.current = null;
        void load();
      }, REALTIME_DEBOUNCE_MS);
    };

    const channel = supabase
      .channel(`shipping-requests-${requestedBy ?? "all"}-${activeOnly ? "active" : "full"}-${instanceId}`)
      .on<Record<string, unknown>>(
        "postgres_changes",
        { event: "*", schema: "public", table: "shipping_requests" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const newRow = payload.new;
            if (!isValidShippingRequestRow(newRow)) {
              scheduleReload();
              return;
            }
            const matches = matchesRequestFilter(newRow, requestedBy, activeOnly);
            setRequests((current) => {
              const exists = current.some((item) => item.id === newRow.id);
              if (!matches) {
                if (!exists) return current;
                const next = current.filter((item) => item.id !== newRow.id);
                writeClientCache(cacheKey, next, CACHE_TTL_MS);
                return next;
              }
              const next = exists
                ? sortAndLimitRequests(
                    current.map((item) => (item.id === newRow.id ? newRow : item)),
                    limit,
                  )
                : sortAndLimitRequests([newRow, ...current], limit);
              writeClientCache(cacheKey, next, CACHE_TTL_MS);
              return next;
            });
            return;
          }

          if (payload.eventType === "DELETE") {
            const oldId = typeof payload.old?.id === "string" ? payload.old.id : null;
            if (!oldId) {
              scheduleReload();
              return;
            }
            setRequests((current) => {
              if (!current.some((item) => item.id === oldId)) return current;
              const next = current.filter((item) => item.id !== oldId);
              writeClientCache(cacheKey, next, CACHE_TTL_MS);
              return next;
            });
            return;
          }

          scheduleReload();
        },
      )
      .subscribe();

    return () => {
      window.clearTimeout(syncTimer);
      if (debounceTimer.current !== null) window.clearTimeout(debounceTimer.current);
      void supabase?.removeChannel(channel);
    };
  }, [activeOnly, cacheKey, instanceId, limit, load, requestedBy]);

  const updateLocalStatus = useCallback((id: string, status: ShippingRequest["status"]) => {
    setRequests((current) => {
      const next = current.map((request) => (request.id === id ? { ...request, status } : request));
      writeClientCache(cacheKey, next, CACHE_TTL_MS);
      return next;
    });
  }, [cacheKey]);

  return { requests, loading, error, refresh: load, updateLocalStatus };
}
