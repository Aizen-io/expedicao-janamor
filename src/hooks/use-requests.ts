"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
      setError(requestError.message);
      logger.error("useRequests", "Failed to load shipping_requests", requestError, {
        requestedBy: requestedBy ?? "all",
        activeOnly,
        limit,
      });
    } else {
      const rows = (data as ShippingRequest[]) ?? [];
      setRequests(rows);
      writeClientCache(cacheKey, rows, 30_000);
      setError(null);
    }
    setLoading(false);
  }, [activeOnly, cacheKey, limit, requestedBy]);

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
      .channel(`shipping-requests-${requestedBy ?? "all"}-${activeOnly ? "active" : "full"}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "shipping_requests" },
        scheduleReload,
      )
      .subscribe();

    return () => {
      window.clearTimeout(initialLoad);
      if (debounceTimer.current !== null) window.clearTimeout(debounceTimer.current);
      void supabase?.removeChannel(channel);
    };
  }, [activeOnly, load, requestedBy]);

  const updateLocalStatus = useCallback((id: string, status: ShippingRequest["status"]) => {
    setRequests((current) => {
      const next = current.map((request) => (request.id === id ? { ...request, status } : request));
      writeClientCache(cacheKey, next, 30_000);
      return next;
    });
  }, [cacheKey]);

  return { requests, loading, error, refresh: load, updateLocalStatus };
}
