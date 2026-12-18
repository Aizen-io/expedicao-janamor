import { authorizeAdmin } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Full-database indexed search across all historical orders (not limited by the 500-row client cache).
 * - Exact 15-digit queries use the UNIQUE B-tree index on shipping_requests(reference_number) -> O(log N).
 * - Partial text queries use pg_trgm GIN indexes on reference_number, customer_name, requester_name.
 */
export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const rawQuery = (url.searchParams.get("q") ?? "").trim();
  const status = (url.searchParams.get("status") ?? "").trim();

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
