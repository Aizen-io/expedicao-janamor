import "server-only";

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  defaultStoreScreenSettings,
  normalizeRetentionDays,
  normalizeWarningMinutes,
  type StoreScreenPublicSettings,
} from "@/lib/screen-settings";

interface ScreenSettingsRowResult {
  settings: StoreScreenPublicSettings;
  passcodeHash: string | null;
  tableReady: boolean;
}

const CACHE_TTL_MS = 60_000;
let cachedRow: { value: ScreenSettingsRowResult; expiresAt: number } | null = null;
let cacheHits = 0;
let cacheMisses = 0;

export function invalidateScreenSettingsCache() {
  cachedRow = null;
}

export function getScreenSettingsCacheStats() {
  return {
    cached: Boolean(cachedRow && Date.now() < cachedRow.expiresAt),
    ttlMs: CACHE_TTL_MS,
    hits: cacheHits,
    misses: cacheMisses,
  };
}

export function hashPasscode(passcode: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(passcode, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = scryptSync(passcode, salt, 32);
  const expected = Buffer.from(hash, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function safePlainCompare(input: string, expected: string): boolean {
  const inputBuffer = Buffer.from(input, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (inputBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(inputBuffer, expectedBuffer);
}

export async function readScreenSettingsRow(options?: { bypassCache?: boolean }): Promise<ScreenSettingsRowResult> {
  const now = Date.now();
  if (!options?.bypassCache && cachedRow && now < cachedRow.expiresAt) {
    cacheHits += 1;
    return cachedRow.value;
  }

  cacheMisses += 1;

  try {
    const client = createAdminClient();
    const { data, error } = await client
      .from("store_screen_settings")
      .select("warning_minutes, show_notes, screen_title, require_proof_for_shipping, proof_retention_days, passcode_hash")
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      logger.warn("screenSettings", "store_screen_settings query failed; falling back to defaults", {
        code: error.code,
        message: error.message,
      });
      return { settings: defaultStoreScreenSettings, passcodeHash: null, tableReady: false };
    }

    const result: ScreenSettingsRowResult = !data
      ? { settings: defaultStoreScreenSettings, passcodeHash: null, tableReady: true }
      : {
          settings: {
            warningMinutes: normalizeWarningMinutes(data.warning_minutes),
            showNotes: Boolean(data.show_notes),
            screenTitle: typeof data.screen_title === "string" ? data.screen_title : "",
            requireProofForShipping: Boolean(data.require_proof_for_shipping),
            proofRetentionDays: normalizeRetentionDays(data.proof_retention_days),
          },
          passcodeHash: typeof data.passcode_hash === "string" ? data.passcode_hash : null,
          tableReady: true,
        };

    cachedRow = { value: result, expiresAt: now + CACHE_TTL_MS };
    return result;
  } catch (err) {
    logger.error("screenSettings", "Unexpected error reading store_screen_settings", err);
    return { settings: defaultStoreScreenSettings, passcodeHash: null, tableReady: false };
  }
}
