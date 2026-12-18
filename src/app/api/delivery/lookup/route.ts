import { authorizeRoles } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DELIVERABLE_STATUSES = new Set(["confirmado", "em_separacao", "pronto"]);
const WINDOW_MS = 60_000;
const MAX_LOOKUPS_PER_WINDOW = 20;
const lookupBuckets = new Map<string, { count: number; resetAt: number }>();

function checkLookupRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const current = lookupBuckets.get(key);
  if (!current || now >= current.resetAt) {
    lookupBuckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (current.count >= MAX_LOOKUPS_PER_WINDOW) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function GET(request: Request) {
  const auth = await authorizeRoles(request, ["delivery", "admin"]);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const rateLimit = checkLookupRateLimit(auth.user.id);
  if (!rateLimit.allowed) {
    logger.warn("api/delivery/lookup", "Delivery lookup rate limit exceeded", {
      userId: auth.user.id,
    });
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const ref = new URL(request.url).searchParams.get("ref")?.replace(/\D/g, "") ?? "";
  if (!/^\d{15}$/.test(ref)) {
    return Response.json({ error: "INVALID_REFERENCE" }, { status: 400 });
  }

  // Single relational query: fetches order + delivery_proofs in 1 DB round-trip (zero N+1).
  const { data, error } = await auth.client
    .from("shipping_requests")
    .select(
      "id, reference_number, customer_name, delivery_type, transport_phase, payment_method, status, delivery_at, notes, delivered_at, delivery_proof_path, delivery_proof_count, delivery_proof_uploaded_at, delivery_proofs(id, request_id, storage_path, uploaded_by, uploader_name, uploader_email, created_at)",
    )
    .eq("reference_number", ref)
    .maybeSingle();

  if (error) {
    logger.error("api/delivery/lookup", "Failed to look up reference number", error, {
      userId: auth.user.id,
    });
    return Response.json({ error: "LOOKUP_FAILED" }, { status: 500 });
  }

  if (!data) {
    return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  // Once Admin marks the order as delivered (entregue), lock it for drivers!
  if (data.status === "entregue") {
    return Response.json(
      { error: "ALREADY_DELIVERED", deliveredAt: data.delivered_at },
      { status: 409 },
    );
  }

  if (data.status === "cancelado") {
    return Response.json({ error: "ORDER_CANCELLED" }, { status: 409 });
  }

  if (!DELIVERABLE_STATUSES.has(data.status)) {
    return Response.json({ error: "NOT_CONFIRMED" }, { status: 409 });
  }

  const { delivery_proofs: rawProofs, ...orderFields } = data;
  const proofs = [...(rawProofs ?? [])].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  return Response.json({ request: orderFields, proofs });
}
