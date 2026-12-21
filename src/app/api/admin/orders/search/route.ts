import { authorizeAdmin } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { checkFixedWindowRateLimit, type RateBucket } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_STATUSES = new Set([
  "solicitado",
  "confirmado",
  "em_separacao",
  "pronto",
  "entregue",
  "cancelado",
]);
const SEARCH_WINDOW_MS = 60_000;
const MAX_SEARCHES_PER_WINDOW = 60;
const searchBuckets = new Map<string, RateBucket>();

/**
 * Full-database indexed search across all historical orders (not limited by the 500-row client cache).
 * - Exact 15-digit queries use the UNIQUE B-tree index on shipping_requests(reference_number) -> O(log N).
 * - Partial text queries use pg_trgm GIN indexes on reference_number, customer_name, requester_name.
 */
export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const rateLimit = checkFixedWindowRateLimit(
    searchBuckets,
    auth.user.id,
    MAX_SEARCHES_PER_WINDOW,
    SEARCH_WINDOW_MS,
  );
  if (!rateLimit.allowed) {
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const url = new URL(request.url);
  const rawQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const status = (url.searchParams.get("status") ?? "").trim();

  if (status && !ALLOWED_STATUSES.has(status)) {
    return Response.json({ error: "Invalid status filter." }, { status: 400 });
  }

  if (rawQuery.length < 2) {
    return Response.json({ requests: [] });
  }

  // Sanitize PostgREST filter delimiters so user input can never break `.or(...)` syntax.
  const safeQuery = rawQuery.replace(/[,()%*\\]/g, "").trim();
  if (!safeQuery) {
    return Response.json({ requests: [] });
  }

  let query = auth.client
    .from("shipping_requests")
    .select("*")
    .order("requested_at", { ascending: false })
    .limit(100);

  if (status) {
    query = query.eq("status", status);
  }

  if (/^\d{15}$/.test(safeQuery)) {
    query = query.eq("reference_number", safeQuery);
  } else {
    query = query.or(
      `reference_number.ilike.%${safeQuery}%,customer_name.ilike.%${safeQuery}%,requester_name.ilike.%${safeQuery}%`,
    );
  }

  const { data, error } = await query;
  if (error) {
    logger.error("api/admin/orders/search", "Full-database order search failed", error, {
      queryLength: safeQuery.length,
    });
    return Response.json({ error: "Search failed." }, { status: 500 });
  }

  return Response.json(
    { requests: data ?? [] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
