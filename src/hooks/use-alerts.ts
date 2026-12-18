"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readClientCache, writeClientCache } from "@/lib/client-cache";
import { logger } from "@/lib/logger";
import { supabase } from "@/lib/supabase/client";
import type { AlertAudience, BroadcastAlert } from "@/lib/types";

type AlertScope = AlertAudience | "admin";
const REALTIME_DEBOUNCE_MS = 180;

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

  const load = useCallback(async () => {
    if (!supabase) return;
    let query = supabase
      .from("broadcast_alerts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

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
      setAlerts(rows);
      writeClientCache(cacheKey, rows, 30_000);
    }
    setLoading(false);
  }, [cacheKey, scope]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    if (!supabase) return () => window.clearTimeout(initialLoad);

    const scheduleReload = () => {
      if (debounceTimer.current !== null) window.clearTimeout(debounceTimer.current);
      debounceTimer.current = window.setTimeout(() => {
        debounceTimer.current = null;
        void load();
      }, REALTIME_DEBOUNCE_MS);
    };

    const channel = supabase
      .channel(`broadcast-alerts-${scope}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "broadcast_alerts" }, scheduleReload)
      .subscribe();

    return () => {
      window.clearTimeout(initialLoad);
      if (debounceTimer.current !== null) window.clearTimeout(debounceTimer.current);
      void supabase?.removeChannel(channel);
    };
  }, [load, scope]);

  return { alerts, loading, refresh: load };
}
