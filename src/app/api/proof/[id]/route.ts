import { authorizeAdmin, authorizeRoles } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { isValidUuid } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DELIVERABLE_STATUSES = new Set(["confirmado", "em_separacao", "pronto"]);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authorizeRoles(request, ["admin", "employee", "delivery"]);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  if (!isValidUuid(id)) return Response.json({ error: "Invalid ID" }, { status: 400 });

  // Single relational query: fetches order + all delivery_proofs in 1 DB round-trip (zero N+1).
  const { data: order, error } = await auth.client
    .from("shipping_requests")
    .select(
      "id, reference_number, customer_name, delivery_type, transport_phase, payment_method, status, requested_by, requester_name, requested_at, delivery_at, delivered_at, delivery_proof_path, delivery_proof_count, delivery_proof_uploaded_at, delivery_proof_uploaded_by, delivery_proof_uploader_name, delivery_proof_uploader_email, notes, delivery_proofs(id, request_id, storage_path, uploaded_by, uploader_name, uploader_email, created_at)",
    )
    .eq("id", id)
    .maybeSingle();

  if (error) {
    logger.error("api/proof/[id]", "Failed to fetch order for proof viewer", error, { id });
    return Response.json({ error: "Unable to load proof." }, { status: 500 });
  }

  if (!order) {
    return Response.json({ error: "PROOF_NOT_FOUND" }, { status: 404 });
  }

  const { delivery_proofs: rawProofs, ...orderFields } = order;
  const rows = [...(rawProofs ?? [])].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  // Enforce object-level authorization (BOLA / IDOR protection) since auth.client uses service_role.
  if (auth.profile.role === "employee" && order.requested_by !== auth.user.id) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (auth.profile.role === "delivery") {
    const uploadedByDriver = rows.some((row) => row.uploaded_by === auth.user.id);
    if (!uploadedByDriver && !DELIVERABLE_STATUSES.has(order.status)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  if (rows.length === 0) {
    return Response.json({ error: "PROOF_NOT_FOUND" }, { status: 404 });
  }

  const proofsWithUrls = await Promise.all(
    rows.map(async (row) => {
      const { data: signed } = await auth.client.storage
        .from("delivery-proofs")
        .createSignedUrl(row.storage_path, 600);
      return {
        ...row,
        signedUrl: signed?.signedUrl ?? null,
      };
    }),
  );

  const validProofs = proofsWithUrls.filter((item) => Boolean(item.signedUrl));
  if (validProofs.length === 0) {
    return Response.json({ error: "Unable to load proof images." }, { status: 500 });
  }

  return Response.json(
    {
      request: orderFields,
      proofs: validProofs,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  if (!isValidUuid(id)) return Response.json({ error: "Invalid ID" }, { status: 400 });

  const proofId = new URL(request.url).searchParams.get("proofId")?.trim();
  if (proofId && !isValidUuid(proofId)) {
    return Response.json({ error: "Invalid proof ID" }, { status: 400 });
  }

  let toDeleteQuery = auth.client
    .from("delivery_proofs")
    .select("id, storage_path")
    .eq("request_id", id);

  if (proofId) {
    toDeleteQuery = toDeleteQuery.eq("id", proofId);
  }

  const { data: toDelete } = await toDeleteQuery;
  const items = toDelete ?? [];

  if (items.length > 0) {
    const paths = items.map((item) => item.storage_path);
    await auth.client.storage.from("delivery-proofs").remove(paths);
    await auth.client
      .from("delivery_proofs")
      .delete()
      .in("id", items.map((item) => item.id));
  }

  const { data: remaining } = await auth.client
    .from("delivery_proofs")
    .select("id, storage_path, uploaded_by, uploader_name, uploader_email, created_at")
    .eq("request_id", id)
    .order("created_at", { ascending: true });

  const rest = remaining ?? [];
  const latest = rest[rest.length - 1] ?? null;

  const { error: clearError } = await auth.client
    .from("shipping_requests")
    .update({
      delivery_proof_count: rest.length,
      delivery_proof_path: latest ? latest.storage_path : null,
      delivery_proof_uploaded_at: latest ? latest.created_at : null,
      delivery_proof_uploaded_by: latest ? latest.uploaded_by : null,
      delivery_proof_uploader_name: latest ? latest.uploader_name : null,
      delivery_proof_uploader_email: latest ? latest.uploader_email : null,
    })
    .eq("id", id);

  if (clearError) {
    logger.error("api/proof/[id]", "Failed to sync proof fields on shipping_requests", clearError, { id });
    return Response.json({ error: "Unable to remove delivery proof." }, { status: 500 });
  }

  await auth.client.from("order_events").insert({
    request_id: id,
    action: "proof_removed",
    actor_id: auth.user.id,
    actor_name: auth.profile.full_name,
    actor_email: auth.profile.email ?? auth.user.email ?? null,
    details: { removedCount: items.length, remainingCount: rest.length },
  });

  return Response.json({ removed: true, remainingCount: rest.length });
}
