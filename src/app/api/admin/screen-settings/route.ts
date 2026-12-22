import { authorizeAdmin } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { normalizeRetentionDays, normalizeWarningMinutes } from "@/lib/screen-settings";
import {
  hashPasscodeAsync,
  invalidateScreenSettingsCache,
  readScreenSettingsRow,
} from "@/lib/supabase/screen-settings-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { settings, passcodeHash, tableReady } = await readScreenSettingsRow();
  return Response.json({
    ...settings,
    hasCustomPasscode: Boolean(passcodeHash),
    hasEnvPasscode: Boolean(process.env.STORE_SCREEN_PASSCODE?.trim()),
    tableReady,
  });
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdmin(request);
  if (!auth) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    warningMinutes?: unknown;
    showNotes?: unknown;
    screenTitle?: unknown;
    requireProofForShipping?: unknown;
    proofRetentionDays?: unknown;
    passcode?: unknown;
    clearPasscode?: unknown;
  } | null;

  if (!body) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const updatePayload: Record<string, unknown> = {
    id: 1,
    updated_at: new Date().toISOString(),
    updated_by: auth.user.id,
  };

  if (body.warningMinutes !== undefined) {
    updatePayload.warning_minutes = normalizeWarningMinutes(body.warningMinutes);
  }
  if (body.showNotes !== undefined) {
    updatePayload.show_notes = Boolean(body.showNotes);
  }
  if (body.screenTitle !== undefined) {
    const title = typeof body.screenTitle === "string" ? body.screenTitle.trim().slice(0, 60) : "";
    updatePayload.screen_title = title;
  }
  if (body.requireProofForShipping !== undefined) {
    updatePayload.require_proof_for_shipping = Boolean(body.requireProofForShipping);
  }
  if (body.proofRetentionDays !== undefined) {
    updatePayload.proof_retention_days = normalizeRetentionDays(body.proofRetentionDays);
  }
  if (body.clearPasscode === true) {
    updatePayload.passcode_hash = null;
  } else if (typeof body.passcode === "string" && body.passcode.trim().length > 0) {
    const cleanPasscode = body.passcode.trim();
    if (cleanPasscode.length < 4 || cleanPasscode.length > 32) {
      return Response.json(
        { error: "Passcode must be between 4 and 32 characters." },
        { status: 400 },
      );
    }
    updatePayload.passcode_hash = await hashPasscodeAsync(cleanPasscode);
  }

  const { error } = await auth.client
    .from("store_screen_settings")
    .upsert(updatePayload, { onConflict: "id" });

  if (error) {
    logger.error("api/admin/screen-settings", "Failed to upsert store_screen_settings", error, {
      adminId: auth.user.id,
    });
    return Response.json(
      { error: "Unable to save store screen settings. Ensure migration 007 is applied." },
      { status: 500 },
    );
  }

  invalidateScreenSettingsCache();
  const { settings, passcodeHash, tableReady } = await readScreenSettingsRow({ bypassCache: true });
  return Response.json({
    ...settings,
    hasCustomPasscode: Boolean(passcodeHash),
    hasEnvPasscode: Boolean(process.env.STORE_SCREEN_PASSCODE?.trim()),
    tableReady,
  });
}
