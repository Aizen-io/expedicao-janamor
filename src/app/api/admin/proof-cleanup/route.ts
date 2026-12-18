import { authorizeAdmin } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { readScreenSettingsRow } from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { settings } = await readScreenSettingsRow({ bypassCache: true });
  const retentionDays = settings.proofRetentionDays;

  if (retentionDays <= 0) {
    return Response.json({
      cleanedCount: 0,
      message: "Retention policy is set to keep photos indefinitely.",
    });
  }

  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  const { data: expiredOrders, error: queryError } = await auth.client
    .from("shipping_requests")
    .select("id, delivery_proof_path")
    .not("delivery_proof_path", "is", null)
    .lt("delivery_proof_uploaded_at", cutoffIso)
    .limit(200);

  if (queryError) {
    logger.error("api/admin/proof-cleanup", "Failed to query expired proof photos", queryError);
    return Response.json({ error: "Unable to query expired photos." }, { status: 500 });
  }

  const rows = (expiredOrders ?? []).filter(
    (row): row is { id: string; delivery_proof_path: string } => Boolean(row.delivery_proof_path),
  );

  if (rows.length === 0) {
    return Response.json({ cleanedCount: 0, cutoffIso });
  }

  const paths = rows.map((row) => row.delivery_proof_path);
  const { error: storageError } = await auth.client.storage
    .from("delivery-proofs")
    .remove(paths);

  if (storageError) {
    logger.error("api/admin/proof-cleanup", "Failed to delete expired storage files", storageError);
    return Response.json({ error: "Unable to delete expired files from storage." }, { status: 500 });
  }

  const ids = rows.map((row) => row.id);
  const { error: updateError } = await auth.client
    .from("shipping_requests")
    .update({ delivery_proof_path: null })
    .in("id", ids);

  if (updateError) {
    logger.error("api/admin/proof-cleanup", "Failed to clear cleaned proof paths", updateError);
    return Response.json({ error: "Files deleted, but failed to update records." }, { status: 500 });
  }

  await auth.client.from("order_events").insert(
    ids.map((id) => ({
      request_id: id,
      action: "proof_retention_cleaned",
      actor_id: auth.user.id,
      actor_name: auth.profile.full_name,
      actor_email: auth.profile.email ?? auth.user.email ?? null,
      details: { retentionDays, cutoffIso },
    })),
  );

  return Response.json({ cleanedCount: rows.length, cutoffIso });
}
