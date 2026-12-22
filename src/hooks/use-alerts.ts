"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { logger } from "@/lib/logger";
import { supabase } from "@/lib/supabase/client";
import type { AlertAudience, BroadcastAlert } from "@/lib/types";

type AlertScope = AlertAudience | "admin";
const REALTIME_DEBOUNCE_MS = 180;
const CACHE_TTL_MS = 30_000;
const FRESH_FETCH_DEDUPE_MS = 5_000;
const ALERT_LIMIT = 100;

const recentFetchAt = new Map<string, number>();

function isValidBroadcastAlertRow(
  row: Record<string, unknown> | undefined | null,
): row is BroadcastAlert & Record<string, unknown> {
  return Boolean(
    row &&
      typeof row.id === "string" &&
      row.id.length > 0 &&
      typeof row.message === "string" &&
      typeof row.audience === "string" &&
      typeof row.severity === "string" &&
      typeof row.active === "boolean" &&
      typeof row.created_at === "string",
  );
}

function matchesAlertFilter(row: BroadcastAlert, scope: AlertScope): boolean {
  if (scope === "admin") return true;
  if (!row.active) return false;
  if (row.audience !== scope && row.audience !== "all") return false;
  if (row.expires_at !== null && row.expires_at !== undefined) {
    const expiresMs = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) return false;
  }
  return true;
}

function toTimestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortAndLimitAlerts(rows: BroadcastAlert[]): BroadcastAlert[] {
  return [...rows]
    .sort((a, b) => toTimestamp(b.created_at) - toTimestamp(a.created_at))
    .slice(0, ALERT_LIMIT);
}

export function useAlerts(scope: AlertScope) {
  const cacheKey = `alerts:${scope}`;
  const [alerts, setAlerts] = useState<BroadcastAlert[]>(() => {
    const cached = readClientCache<BroadcastAlert[]>(cacheKey);
    return cached ? cached.data : [];
  });
  const [loading, setLoading] = useState(() => {
    if (!supabase) return false;
    return !readClientCache<BroadcastAlert[]>(cacheKey);
  });
  const debounceTimer = useRef<number | null>(null);
  const activeCacheKeyRef = useRef(cacheKey);
  const instanceId = useId();

  const load = useCallback(async () => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let query = supabase
      .from("broadcast_alerts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(ALERT_LIMIT);

    if (scope !== "admin") {
      query = query
        .eq("active", true)
        .in("audience", [scope, "all"])
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
    }

    const { data, error } = await query;
    if (error) {
      logger.error("useAlerts", "Failed to load broadcast_alerts", error, { scope });
    } else {
      const rows = (data as BroadcastAlert[] | null) ?? [];
      recentFetchAt.set(cacheKey, Date.now());
      writeClientCache(cacheKey, rows, CACHE_TTL_MS);
      if (activeCacheKeyRef.current === cacheKey) {
        setAlerts(rows);
      }
    }
    if (activeCacheKeyRef.current === cacheKey) {
      setLoading(false);
    }
  }, [cacheKey, scope]);

  useEffect(() => {
    activeCacheKeyRef.current = cacheKey;
    const cached = readClientCache<BroadcastAlert[]>(cacheKey);
    const isFreshMount = cached !== null
      && !cached.isStale
      && Date.now() - (recentFetchAt.get(cacheKey) ?? 0) < FRESH_FETCH_DEDUPE_MS;

    const syncTimer = window.setTimeout(() => {
      if (activeCacheKeyRef.current !== cacheKey) return;
      if (cached) {
        setAlerts(cached.data);
        setLoading(false);
      } else {
        setAlerts([]);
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
      .channel(`broadcast-alerts-${scope}-${instanceId}`)
      .on<Record<string, unknown>>(
        "postgres_changes",
        { event: "*", schema: "public", table: "broadcast_alerts" },
        (payload) => {
          if (payload.eventType === "INSERT" || payload.eventType === "UPDATE") {
            const newRow = payload.new;
            if (!isValidBroadcastAlertRow(newRow)) {
              scheduleReload();
              return;
            }
            const matches = matchesAlertFilter(newRow, scope);
            setAlerts((current) => {
              const exists = current.some((item) => item.id === newRow.id);
              if (!matches) {
                if (!exists) return current;
                const next = current.filter((item) => item.id !== newRow.id);
                writeClientCache(cacheKey, next, CACHE_TTL_MS);
                return next;
              }
              const next = exists
                ? sortAndLimitAlerts(
                    current.map((item) => (item.id === newRow.id ? newRow : item)),
                  )
                : sortAndLimitAlerts([newRow, ...current]);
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
            setAlerts((current) => {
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
  }, [cacheKey, instanceId, load, scope]);

  return { alerts, loading, refresh: load };
}
