import { authorizeAdmin } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { isValidIsoDate } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Keyset/cursor pagination for Completed History (status = 'entregue').
 * Uses `delivered_at < cursor` against the partial B-tree index
 * `shipping_requests_completed_history_idx` for O(log N) performance with zero OFFSET scans.
 */
export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor")?.trim() || null;
  if (cursor && !isValidIsoDate(cursor)) {
    return Response.json({ error: "Invalid cursor format." }, { status: 400 });
  }
  const rawLimit = Number(url.searchParams.get("limit") ?? "200");
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(10, rawLimit), 200) : 200;

  let query = auth.client
    .from("shipping_requests")
    .select("*")
    .eq("status", "entregue")
    .order("delivered_at", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false })
    .limit(limit + 1);

  if (cursor) {
    query = query.lt("delivered_at", cursor);
  }

  const { data, error } = await query;
  if (error) {
    logger.error("api/admin/orders/history", "Keyset history query failed", error, { cursor, limit });
    return Response.json({ error: "Unable to load older history." }, { status: 500 });
  }

  const rows = data ?? [];
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];
  const nextCursor = hasMore && lastItem ? (lastItem.delivered_at ?? lastItem.updated_at) : null;

  return Response.json(
    { requests: items, hasMore, nextCursor },
    { headers: { "Cache-Control": "no-store" } },
  );
}
