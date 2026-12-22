import { authorizeRoles } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import {
  checkFixedWindowRateLimit,
  detectImageMimeFromBytes,
  isValidUuid,
  type RateBucket,
} from "@/lib/security";

export const runtime = "nodejs";

const ALLOWED_MIME = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_PROOFS_PER_ORDER = 4;
const UPLOAD_WINDOW_MS = 60_000;
const MAX_UPLOADS_PER_WINDOW = 20;
const uploadBuckets = new Map<string, RateBucket>();

async function syncRequestProofSummary(
  client: ReturnType<typeof import("@/lib/supabase/admin").createAdminClient>,
  requestId: string,
) {
  const { data: proofs } = await client
    .from("delivery_proofs")
    .select("id, request_id, storage_path, uploaded_by, uploader_name, uploader_email, created_at")
    .eq("request_id", requestId)
    .order("created_at", { ascending: true });

  const list = proofs ?? [];
  const latest = list[list.length - 1] ?? null;

  const { data: updatedRequest, error } = await client
    .from("shipping_requests")
    .update({
      delivery_proof_count: list.length,
      delivery_proof_path: latest ? latest.storage_path : null,
      delivery_proof_uploaded_at: latest ? latest.created_at : null,
      delivery_proof_uploaded_by: latest ? latest.uploaded_by : null,
      delivery_proof_uploader_name: latest ? latest.uploader_name : null,
      delivery_proof_uploader_email: latest ? latest.uploader_email : null,
    })
    .eq("id", requestId)
    .select(
      "id, reference_number, customer_name, delivery_type, transport_phase, payment_method, status, delivery_at, notes, delivered_at, delivery_proof_path, delivery_proof_count, delivery_proof_uploaded_at, delivery_proof_uploader_name, delivery_proof_uploader_email",
    )
    .single();

  return { updatedRequest, proofs: list, error };
}

export async function POST(request: Request) {
  const auth = await authorizeRoles(request, ["delivery", "admin"]);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const rateLimit = checkFixedWindowRateLimit(
    uploadBuckets,
    auth.user.id,
    MAX_UPLOADS_PER_WINDOW,
    UPLOAD_WINDOW_MS,
  );
  if (!rateLimit.allowed) {
    return Response.json(
      { error: "RATE_LIMITED", retryAfterSeconds: rateLimit.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return Response.json({ error: "Invalid form data." }, { status: 400 });
  }

  const requestId = String(formData.get("requestId") ?? "").trim();
  const file = formData.get("file");

  if (!isValidUuid(requestId) || !(file instanceof File)) {
    return Response.json({ error: "Request ID and proof photo are required." }, { status: 400 });
  }

  if (!ALLOWED_MIME.has(file.type)) {
    return Response.json({ error: "Unsupported image format." }, { status: 400 });
  }

  if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
    return Response.json({ error: "Image must be under 5 MB." }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detectedMime = detectImageMimeFromBytes(buffer);
  if (!detectedMime) {
    return Response.json({ error: "Invalid image file signature." }, { status: 400 });
  }

  const [
    { data: existing, error: fetchError },
    { count },
  ] = await Promise.all([
    auth.client
      .from("shipping_requests")
      .select("id, status")
      .eq("id", requestId)
      .maybeSingle(),
    auth.client
      .from("delivery_proofs")
      .select("id", { count: "exact", head: true })
      .eq("request_id", requestId),
  ]);

  if (fetchError || !existing) {
    return Response.json({ error: "Order not found." }, { status: 404 });
  }

  if (existing.status === "entregue") {
    return Response.json({ error: "ALREADY_DELIVERED" }, { status: 409 });
  }

  if (existing.status === "cancelado") {
    return Response.json({ error: "ORDER_CANCELLED" }, { status: 409 });
  }

  if (!["confirmado", "em_separacao", "pronto"].includes(existing.status)) {
    return Response.json({ error: "NOT_CONFIRMED" }, { status: 409 });
  }

  if ((count ?? 0) >= MAX_PROOFS_PER_ORDER) {
    return Response.json({ error: "MAX_PROOFS_REACHED", max: MAX_PROOFS_PER_ORDER }, { status: 409 });
  }

  const extension = detectedMime === "image/png" ? "png" : detectedMime === "image/jpeg" ? "jpg" : "webp";
  const storagePath = `proofs/${requestId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${extension}`;

  const { error: uploadError } = await auth.client.storage
    .from("delivery-proofs")
    .upload(storagePath, buffer, {
      contentType: detectedMime,
      cacheControl: "31536000",
      upsert: false,
    });

  if (uploadError) {
    logger.error("api/delivery/proof", "Failed to upload proof photo to Supabase Storage", uploadError, {
      requestId,
      userId: auth.user.id,
    });
    return Response.json({ error: "Unable to upload proof image." }, { status: 500 });
  }

  const uploaderEmail = auth.profile.email ?? auth.user.email ?? null;
  const { error: insertProofError } = await auth.client.from("delivery_proofs").insert({
    request_id: requestId,
    storage_path: storagePath,
    uploaded_by: auth.user.id,
    uploader_name: auth.profile.full_name,
    uploader_email: uploaderEmail,
  });

  if (insertProofError) {
    await auth.client.storage.from("delivery-proofs").remove([storagePath]);
    logger.error("api/delivery/proof", "Failed to insert delivery_proofs record", insertProofError, {
      requestId,
      storagePath,
    });
    return Response.json({ error: "Unable to save delivery proof record." }, { status: 500 });
  }

  // Sync summary fields on shipping_requests WITHOUT marking status as 'entregue' (Admin decides delivery completion).
  const { updatedRequest, proofs, error: syncError } = await syncRequestProofSummary(auth.client, requestId);
  if (syncError) {
    logger.error("api/delivery/proof", "Failed to sync proof summary on shipping_requests", syncError, {
      requestId,
    });
    return Response.json({ error: "Unable to sync delivery proof metadata." }, { status: 500 });
  }

  await auth.client.from("order_events").insert({
    request_id: requestId,
    action: "proof_uploaded",
    actor_id: auth.user.id,
    actor_name: auth.profile.full_name,
    actor_email: uploaderEmail,
    details: { storagePath, totalProofs: proofs.length, bytes: file.size },
  });

  return Response.json({ request: updatedRequest, proofs });
}

export async function DELETE(request: Request) {
  const auth = await authorizeRoles(request, ["delivery", "admin"]);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const proofId = new URL(request.url).searchParams.get("proofId")?.trim();
  if (!isValidUuid(proofId)) {
    return Response.json({ error: "Proof ID is required." }, { status: 400 });
  }

  const { data: proof, error: proofError } = await auth.client
    .from("delivery_proofs")
    .select("id, request_id, storage_path, uploaded_by")
    .eq("id", proofId)
    .maybeSingle();

  if (proofError || !proof) {
    return Response.json({ error: "Proof not found." }, { status: 404 });
  }

  // Non-admins can only delete proofs they uploaded themselves.
  if (auth.profile.role !== "admin" && proof.uploaded_by !== auth.user.id) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: order } = await auth.client
    .from("shipping_requests")
    .select("id, status")
    .eq("id", proof.request_id)
    .maybeSingle();

  if (!order) {
    return Response.json({ error: "Order not found." }, { status: 404 });
  }

  if (auth.profile.role !== "admin" && (order.status === "entregue" || order.status === "cancelado")) {
    return Response.json({ error: "ORDER_LOCKED" }, { status: 409 });
  }

  await auth.client.storage.from("delivery-proofs").remove([proof.storage_path]);
  await auth.client.from("delivery_proofs").delete().eq("id", proof.id);

  const { updatedRequest, proofs } = await syncRequestProofSummary(auth.client, proof.request_id);

  await auth.client.from("order_events").insert({
    request_id: proof.request_id,
    action: "proof_removed",
    actor_id: auth.user.id,
    actor_name: auth.profile.full_name,
    actor_email: auth.profile.email ?? auth.user.email ?? null,
    details: { removedPath: proof.storage_path, remainingProofs: proofs.length },
  });

  return Response.json({ request: updatedRequest, proofs });
}
